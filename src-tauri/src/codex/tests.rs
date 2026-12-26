use super::*;
use serde_json::json;

fn unique_temp_dir(name: &str) -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "quota-{}-{}-{}",
        name,
        std::process::id(),
        chrono::Utc::now().timestamp_nanos_opt().unwrap_or_default()
    ));
    fs::create_dir_all(&dir).expect("create temp dir");
    dir
}

fn jwt_with_payload(payload: serde_json::Value) -> String {
    let body = serde_json::to_vec(&payload).expect("encode jwt payload");
    format!(
        "header.{}.signature",
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(body)
    )
}

fn codex_id_token(email: &str, plan: &str, account_id: &str, organization_id: &str) -> String {
    jwt_with_payload(json!({
        "email": email,
        "sub": "user_123",
        "https://api.openai.com/auth": {
            "chatgpt_user_id": "user_123",
            "chatgpt_plan_type": plan,
            "account_id": account_id,
            "organization_id": organization_id
        }
    }))
}

#[test]
fn imports_local_codex_oauth_auth_file_without_returning_tokens_in_summary() {
    let auth_dir = unique_temp_dir("codex-auth");
    let storage_dir = unique_temp_dir("codex-storage");
    let id_token = codex_id_token("sizzlebop@example.com", "plus", "acc_123", "org_123");

    fs::write(
        auth_dir.join("auth.json"),
        serde_json::to_string_pretty(&json!({
            "tokens": {
                "id_token": id_token,
                "access_token": "access-token",
                "refresh_token": "refresh-token"
            },
            "last_refresh": 1771718400
        }))
        .expect("encode auth"),
    )
    .expect("write auth");

    let summary = import_from_auth_dir(&auth_dir, &storage_dir).expect("import");

    assert_eq!(summary.email, "sizzlebop@example.com");
    assert_eq!(summary.plan, Some("plus".to_string()));
    assert_eq!(summary.account_id, Some("acc_123".to_string()));
    assert_eq!(summary.organization_id, Some("org_123".to_string()));
    assert_eq!(summary.auth_mode, "oauth");

    let serialized_summary = serde_json::to_string(&summary).expect("serialize summary");
    assert!(!serialized_summary.contains("access-token"));
    assert!(!serialized_summary.contains("refresh-token"));

    let index = load_index_in(&storage_dir).unwrap();
    assert_eq!(index.account_ids, vec![summary.id]);
    fs::remove_dir_all(auth_dir).unwrap();
    fs::remove_dir_all(storage_dir).unwrap();
}

#[test]
fn applies_codex_refresh_response_and_preserves_existing_refresh_token_when_omitted() {
    let auth_dir = unique_temp_dir("codex-refresh-auth");
    let storage_dir = unique_temp_dir("codex-refresh-storage");
    fs::write(
        auth_dir.join("auth.json"),
        serde_json::to_string_pretty(&json!({
            "tokens": {
                "id_token": codex_id_token("sizzlebop@example.com", "plus", "acc_123", "org_123"),
                "access_token": "old-access-token",
                "refresh_token": "old-refresh-token"
            }
        }))
        .expect("encode auth"),
    )
    .expect("write auth");
    let imported = import_from_auth_dir(&auth_dir, &storage_dir).expect("import");

    // Refreshes can run concurrently with index changes for other accounts.
    // Even when a refreshed token omits the organization claim, only the
    // existing account file should change.
    let index = storage_dir.join("codex_accounts.json");
    let original_index = fs::read_to_string(&index).unwrap() + "\n";
    fs::write(&index, &original_index).unwrap();

    let refreshed = upsert_token_response_in(
        &storage_dir,
        TokenSource::Refresh(&imported.id),
        &json!({
            "id_token": codex_id_token("sizzlebop@example.com", "pro", "acc_123", ""),
            "access_token": "new-access-token"
        }),
    )
    .expect("apply token response");

    assert_eq!(refreshed.plan, Some("pro".to_string()));

    assert_eq!(refreshed.id, imported.id);
    assert_eq!(refreshed.organization_id.as_deref(), Some("org_123"));
    assert_eq!(fs::read_to_string(index).unwrap(), original_index);

    let raw_account = fs::read_to_string(
        storage_dir
            .join("codex_accounts")
            .join(format!("{}.json", imported.id)),
    )
    .expect("read stored account");
    assert!(raw_account.contains("new-access-token"));
    assert!(raw_account.contains("old-refresh-token"));

    let serialized_summary = serde_json::to_string(&refreshed).expect("serialize summary");
    assert!(!serialized_summary.contains("new-access-token"));
    assert!(!serialized_summary.contains("old-refresh-token"));
    fs::remove_dir_all(auth_dir).unwrap();
    fs::remove_dir_all(storage_dir).unwrap();
}

#[test]
fn builds_codex_oauth_start_with_pkce_state_and_local_callback() {
    let start =
        build_oauth_start("login_123", "state_123", "verifier_123").expect("build oauth start");

    assert_eq!(start.login_id, "login_123");
    assert_eq!(start.callback_url, "http://localhost:1455/auth/callback");
    assert!(start
        .auth_url
        .starts_with("https://auth.openai.com/oauth/authorize?"));
    assert!(start
        .auth_url
        .contains("client_id=app_EMoamEEZ73f0CkXaXp7hrann"));
    assert!(start
        .auth_url
        .contains("redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback"));
    assert!(start.auth_url.contains("response_type=code"));
    assert!(start.auth_url.contains("state=state_123"));
    assert!(start.auth_url.contains("code_challenge_method=S256"));
    assert!(!start.auth_url.contains("verifier_123"));
}

#[test]
fn parses_codex_usage_windows_into_remaining_percentages() {
    let raw = json!({
        "plan_type": "plus",
        "rate_limit_reset_credits": { "available_count": 0 },
        "rate_limit": {
            "primary_window": {
                "used_percent": 35,
                "limit_window_seconds": 18000,
                "reset_at": 1771736400
            },
            "secondary_window": {
                "used_percent": 80,
                "limit_window_seconds": 604800,
                "reset_after_seconds": 3600
            }
        }
    });

    let parsed = parse_quota_from_value(&raw).expect("parse quota");

    assert_eq!(parsed.plan, Some("plus".to_string()));
    assert_eq!(parsed.quota.hourly_remaining_percent, Some(65));
    assert_eq!(parsed.quota.hourly_window_minutes, Some(300));
    assert_eq!(parsed.quota.hourly_reset_at, Some(1771736400));
    assert_eq!(parsed.quota.weekly_remaining_percent, Some(20));
    assert_eq!(parsed.quota.weekly_window_minutes, Some(10080));
    assert!(parsed.quota.weekly_reset_at.is_some());
    assert_eq!(parsed.quota.available_limit_resets, Some(0));
}

#[test]
fn round_trips_a_single_weekly_window_and_reset_count() {
    let parsed = parse_quota_from_value(&json!({
        "plan_type": "prolite",
        "rate_limit": {
            "primary_window": { "limit_window_seconds": 604800, "used_percent": 24 },
            "secondary_window": null
        },
        "rate_limit_reset_credits": { "available_count": 3, "total_earned_count": 5 }
    }))
    .unwrap();

    let stored = serde_json::to_value(&parsed.quota).unwrap();
    assert_eq!(stored["hourlyWindowMinutes"], 10080);
    assert_eq!(stored["hourlyRemainingPercent"], 76);
    assert_eq!(stored["secondaryWindowPresent"], false);
    assert_eq!(stored["availableLimitResets"], 3);
    let restored: CodexQuotaSummary = serde_json::from_value(stored).unwrap();
    assert_eq!(restored, parsed.quota);
}

#[test]
fn distinguishes_missing_usage_from_zero() {
    let quota = parse_quota_from_value(&json!({
        "rate_limit": {
            "primary_window": { "limit_window_seconds": 18000, "reset_at": 1771736400 },
            "secondary_window": { "used_percent": 0 }
        }
    }))
    .unwrap()
    .quota;
    assert_eq!(quota.hourly_remaining_percent, None);
    assert_eq!(quota.hourly_reset_at, Some(1771736400));
    assert_eq!(quota.weekly_remaining_percent, Some(100));
    assert_eq!(quota.available_limit_resets, None);
}

#[test]
fn reads_saved_quota_without_window_flags_or_reset_count() {
    let old: CodexQuotaSummary = serde_json::from_value(json!({
        "hourlyRemainingPercent": 41,
        "hourlyWindowMinutes": 10080
    }))
    .unwrap();
    assert_eq!(old.hourly_window_minutes, Some(10080));
    assert_eq!(old.hourly_remaining_percent, Some(41));
    assert_eq!(old.available_limit_resets, None);
}

#[test]
fn distinguishes_an_empty_window_from_an_absent_one() {
    let parsed = parse_quota_from_value(&json!({
        "rate_limit": { "secondary_window": {} },
        "rate_limit_reset_credits": null
    }))
    .unwrap();
    assert!(!parsed.quota.primary_window_present);
    assert!(parsed.quota.secondary_window_present);
    assert_eq!(parsed.quota.weekly_remaining_percent, None);
    assert_eq!(parsed.quota.available_limit_resets, None);
}

#[test]
fn classifies_rejected_codex_refresh_tokens_without_exposing_response_bodies() {
    let body = r#"{"error":"invalid_grant","secret":"must-not-leak"}"#;
    let rejected = classify_token_refresh_failure(401, body);
    let message = rejected.message();

    assert!(rejected.requires_reauthentication());
    assert_eq!(
        message,
        "Codex authorization expired. Reauthenticate to continue."
    );
    assert!(!message.contains("must-not-leak"));

    let temporary = classify_token_refresh_failure(503, body);
    assert!(!temporary.requires_reauthentication());
    assert_eq!(
        temporary.message(),
        format!(
            "Codex token refresh returned 503 with body length {}",
            body.len()
        )
    );
}

#[test]
fn codex_reconnect_cannot_overwrite_a_different_account_or_add_a_new_one() {
    let dir = std::env::temp_dir().join(format!("quota-codex-reconnect-{}", rand::random::<u64>()));
    let login = |org: &str, token: &str, expected: Option<&str>| {
        let payload = json!({
            "email": "dev@example.org",
            "https://api.openai.com/auth": { "account_id": "id", "organization_id": org }
        });
        let body = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(payload.to_string());
        upsert_token_response_in(
            &dir,
            TokenSource::Login(expected),
            &json!({ "id_token": format!("header.{body}.test"), "access_token": token }),
        )
    };
    let personal = login("personal", "personal-token", None).unwrap();
    let work = login("work", "work-token", None).unwrap();
    let paths = [
        index_path_in(&dir),
        account_path_in(&dir, &personal.id),
        account_path_in(&dir, &work.id),
    ];
    let snapshot = || paths.each_ref().map(|path| fs::read(path).unwrap());
    let before = snapshot();
    for org in ["work", "third"] {
        let err = login(org, "unexpected", Some(&personal.id)).unwrap_err();
        assert_eq!(err, "REAUTH_ACCOUNT_MISMATCH");
        assert_eq!(snapshot(), before);
    }
    let result = login("personal", "renewed", Some(&personal.id)).unwrap();
    assert_eq!(personal.id, result.id);
    assert!(fs::read_to_string(&paths[1]).unwrap().contains("renewed"));
    // The card was removed in another window while the browser was open.
    fs::remove_file(&paths[1]).unwrap();
    let error = login("personal", "late", Some(&personal.id)).unwrap_err();
    assert!(error.starts_with("Could not read Codex account"));
    assert!(!paths[1].exists());
    fs::remove_dir_all(dir).unwrap();
}
