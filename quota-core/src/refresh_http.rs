//! All quota providers already store and return a user-visible error string.
//! Use the same absolute Retry-After timestamp in that string even on a later
//! local read. Only the numeric deadline is needed by the desktop scheduler.
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use reqwest::{
    header::{HeaderValue, RETRY_AFTER},
    Response, StatusCode,
};

// Bound each HTTP call so a stalled response cannot lock a card indefinitely.
pub const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(30);

const PREFIX: &str = "Rate limited. Retry after ";

pub fn is_rate_limit(message: &str) -> bool {
    message.starts_with(PREFIX)
}

pub fn retry_at_ms(message: Option<&str>) -> Option<i64> {
    let timestamp = message?.strip_prefix(PREFIX)?.strip_suffix('.')?;
    Some(
        DateTime::parse_from_rfc3339(timestamp)
            .ok()?
            .timestamp_millis(),
    )
}

pub fn check_rate_limit(response: &Response) -> Result<(), String> {
    check_status(
        response.status(),
        response.headers().get(RETRY_AFTER),
        Utc::now(),
    )
}

fn check_status(
    status: StatusCode,
    header: Option<&HeaderValue>,
    now: DateTime<Utc>,
) -> Result<(), String> {
    match status {
        StatusCode::TOO_MANY_REQUESTS => {}
        StatusCode::FORBIDDEN | StatusCode::SERVICE_UNAVAILABLE if header.is_some() => {}
        _ => return Ok(()),
    }
    let retry_at = deadline(header.and_then(|h| h.to_str().ok()), now);
    Err(format!(
        "{}{}.",
        PREFIX,
        retry_at.to_rfc3339_opts(SecondsFormat::Millis, true)
    ))
}

fn deadline(header: Option<&str>, now: DateTime<Utc>) -> DateTime<Utc> {
    let value = header.unwrap_or_default().trim();
    let seconds = value
        .parse::<i64>()
        .ok()
        .and_then(Duration::try_seconds)
        .and_then(|delay| now.checked_add_signed(delay));
    seconds
        .or_else(|| DateTime::parse_from_rfc2822(value).ok().map(|t| t.to_utc()))
        .filter(|t| *t > now)
        .unwrap_or(now + Duration::minutes(1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_the_saved_deadline_without_restarting_it_on_read() {
        let message = "Rate limited. Retry after 2026-12-26T14:00:00.500Z.";
        assert_eq!(retry_at_ms(Some(message)), Some(1_798_293_600_500));
        assert_eq!(retry_at_ms(Some("connection failed")), None);
        assert_eq!(retry_at_ms(None), None);
    }

    #[test]
    fn only_rate_limit_responses_set_a_cooldown() {
        let now = Utc::now();
        let retry = HeaderValue::from_static("90");
        for status in [
            StatusCode::FORBIDDEN,
            StatusCode::SERVICE_UNAVAILABLE,
            StatusCode::TOO_MANY_REQUESTS,
        ] {
            let error = check_status(status, Some(&retry), now).unwrap_err();
            assert!(is_rate_limit(&error));
            assert_eq!(
                retry_at_ms(Some(&error)),
                Some(now.timestamp_millis() + 90_000)
            );
        }
        let error = check_status(StatusCode::TOO_MANY_REQUESTS, None, now).unwrap_err();
        assert_eq!(
            retry_at_ms(Some(&error)),
            Some(now.timestamp_millis() + 60_000)
        );
        assert!(check_status(StatusCode::FORBIDDEN, None, now).is_ok());
        assert!(check_status(StatusCode::SERVICE_UNAVAILABLE, None, now).is_ok());
        assert!(check_status(StatusCode::OK, Some(&retry), now).is_ok());
    }

    #[test]
    fn interprets_both_retry_after_formats_and_rejects_bad_values() {
        let now = DateTime::parse_from_rfc3339("2026-12-26T14:00:00Z")
            .unwrap()
            .to_utc();
        for header in ["120", "Sat, 26 Dec 2026 14:02:00 GMT"] {
            assert_eq!(deadline(Some(header), now), now + Duration::seconds(120));
        }
        for header in [None, Some("bad"), Some("-1"), Some("9223372036854775807")] {
            assert_eq!(deadline(header, now), now + Duration::minutes(1));
        }
    }
}
