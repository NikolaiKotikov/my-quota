//! Launch sign-in links and account pages in the selected Linux browser.

use std::process::{Command, Stdio};

use crate::chrome;

fn validate_url(url: &str) -> Result<(), String> {
    let parsed = validate_account_url(url)?;
    match parsed.host_str() {
        Some("auth.openai.com" | "cursor.com") => Ok(()),
        _ => Err("Refusing to open an unexpected sign-in host.".to_string()),
    }
}

fn invalid_account_url() -> String {
    "Refusing to open a URL that is not a valid https address.".to_string()
}

/// User-facing account links may point at any HTTPS host, but the original
/// string must already be an absolute `https://` URL with a non-empty authority
/// and without credentials, backslashes, or control characters. The parser is
/// not allowed to repair a fuzzy value into a different URL.
fn validate_account_url(url: &str) -> Result<tauri::Url, String> {
    if url.chars().any(char::is_control) {
        return Err("Refusing to open a URL containing control characters.".to_string());
    }

    if url.contains('\\') {
        return Err(invalid_account_url());
    }

    let Some(rest) = url.strip_prefix("https://") else {
        return Err(invalid_account_url());
    };

    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.contains('@') {
        return Err("Refusing to open a URL that contains credentials.".to_string());
    }
    if authority.is_empty() || authority.chars().any(char::is_whitespace) {
        return Err(invalid_account_url());
    }

    let parsed = tauri::Url::parse(url).map_err(|_| invalid_account_url())?;

    if parsed.cannot_be_a_base() || parsed.scheme() != "https" {
        return Err(invalid_account_url());
    }

    if parsed.host_str().map(str::is_empty).unwrap_or(true) {
        return Err(invalid_account_url());
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Refusing to open a URL that contains credentials.".to_string());
    }

    Ok(parsed)
}

/// Launcher candidates, tried in order until one reports that it handled the URL.
fn launcher_commands(url: &str) -> Vec<Command> {
    let mut commands = Vec::new();

    let mut xdg = Command::new("xdg-open");
    xdg.arg(url);
    commands.push(xdg);

    let mut gio = Command::new("gio");
    gio.arg("open").arg(url);
    commands.push(gio);

    if let Some(browser) = std::env::var_os("BROWSER") {
        if !browser.is_empty() {
            let mut custom = Command::new(browser);
            custom.arg(url);
            commands.push(custom);
        }
    }

    commands
}

/// Opens `url` in the user's default browser, optionally in a Chrome profile.
///
/// Returns an error when every launcher failed, so the UI can tell the user to
/// copy the link instead of leaving the click silently unanswered.
#[tauri::command]
pub async fn open_external_url(url: String, profile_id: Option<String>) -> Result<(), String> {
    validate_url(&url)?;
    open_validated_url(url, profile_id).await
}

/// Opens a user account URL. Unlike [`open_external_url`], any HTTPS host is
/// allowed after the original string and the URL parser both accept it.
#[tauri::command]
pub async fn open_account_url(url: String, profile_id: Option<String>) -> Result<(), String> {
    validate_account_url(&url)?;
    open_validated_url(url, profile_id).await
}

async fn open_validated_url(url: String, profile_id: Option<String>) -> Result<(), String> {
    // A cold browser can keep the launcher busy for a few seconds, so this
    // waits off the main thread. Chrome itself is spawned without waiting.
    tauri::async_runtime::spawn_blocking(move || {
        open_validated_url_blocking(&url, profile_id.as_deref())
    })
    .await
    .map_err(|error| format!("Browser launch task failed: {error}"))?
}

fn open_validated_url_blocking(url: &str, profile_id: Option<&str>) -> Result<(), String> {
    match profile_id {
        Some(profile_id) => {
            let chrome_exe = chrome::require_profile(profile_id)?;
            chrome::spawn_chrome(&chrome_exe, profile_id, url)
        }
        None => spawn_commands(launcher_commands(url)),
    }
}

fn spawn_commands(commands: Vec<Command>) -> Result<(), String> {
    let mut failures = Vec::new();

    for mut command in commands {
        let program = command.get_program().to_string_lossy().into_owned();
        command
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        match command.status() {
            Ok(status) if status.success() => return Ok(()),
            Ok(status) => failures.push(format!("{program} exited with {status}")),
            Err(error) => failures.push(format!("{program} could not run: {error}")),
        }
    }

    Err(format!(
        "Could not open the link in a browser. {}",
        failures.join("; ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_the_real_sign_in_urls() {
        for url in [
            "https://auth.openai.com/oauth/authorize?client_id=abc",
            "https://cursor.com/loginDeepControl?uuid=1",
        ] {
            assert!(validate_url(url).is_ok(), "should allow {url}");
        }
    }

    #[test]
    fn rejects_non_https_and_unknown_hosts() {
        assert!(validate_url("file:///etc/passwd").is_err());
        assert!(validate_url("/tmp/evil.desktop").is_err());
        assert!(validate_url("--load-modules=/tmp/evil.so").is_err());
        assert!(validate_url("http://auth.openai.com/oauth/authorize").is_err());
        assert!(validate_url("https://evil.example.com/login").is_err());
    }

    #[test]
    fn rejects_hosts_disguised_with_credentials() {
        assert!(validate_url("https://cursor.com@evil.example.com/login").is_err());
    }

    #[test]
    fn rejects_control_characters() {
        assert!(validate_url("https://example.com\nrm -rf /").is_err());
        assert!(validate_account_url("https://example.com\nrm -rf /").is_err());
    }

    #[test]
    fn account_urls_allow_any_https_host_and_keep_query_and_fragment() {
        let parsed =
            validate_account_url("https://example.com/account?tab=billing&x=1#section").unwrap();
        assert_eq!(parsed.query(), Some("tab=billing&x=1"));
        assert_eq!(parsed.fragment(), Some("section"));
    }

    #[test]
    fn account_urls_reject_non_https_credentials_and_relative_values() {
        assert!(validate_account_url("http://example.com/account").is_err());
        assert!(validate_account_url("file:///etc/passwd").is_err());
        assert!(validate_account_url("/tmp/evil.desktop").is_err());
        assert!(validate_account_url("--load-modules=/tmp/evil.so").is_err());
        assert!(validate_account_url("https://user:secret@example.com/account").is_err());
        assert!(validate_account_url("https://user@example.com/account").is_err());
        let error =
            validate_account_url("https://user:secret@example.com/private?token=abc").unwrap_err();
        assert!(!error.contains("secret"));
        assert!(!error.contains("token=abc"));
        assert!(!error.contains("example.com"));
    }

    #[test]
    fn account_urls_require_an_explicit_https_authority() {
        for url in [
            "HTTPS://example.com/account",
            "https:example.com/account",
            "https:/example.com/account",
            "https://",
            "https:///path",
            "https:\\\\example.com/account",
            "https://example.com\\account",
            "https://example.com\\@evil.example",
        ] {
            assert!(
                validate_account_url(url).is_err(),
                "fuzzy or repaired URL must be rejected: {url:?}"
            );
        }
        assert!(validate_account_url("https://example.com/account?tab=1#top").is_ok());
    }

    #[test]
    fn sign_in_urls_still_reject_unknown_hosts_even_when_https() {
        assert!(validate_url("https://example.com/account").is_err());
        assert!(validate_account_url("https://example.com/account").is_ok());
    }
}
