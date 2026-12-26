//! Wake the scheduler even if a hidden WebView throttles JavaScript timers.
//! Keep just the next deadline here. Account settings and request guards live
//! in the same scheduler used for foreground and manual refresh.
use std::sync::Mutex;
use std::time::Duration;
use tauri::{async_runtime, AppHandle, Emitter, State};

#[derive(Default)]
pub struct RefreshAlarm(Mutex<Option<async_runtime::JoinHandle<()>>>);

#[tauri::command]
pub fn set_refresh_alarm(
    app: AppHandle,
    alarm: State<'_, RefreshAlarm>,
    deadline_ms: Option<i64>,
) -> Result<(), String> {
    let mut pending = alarm.0.lock().map_err(|_| "Refresh alarm unavailable")?;
    if let Some(task) = pending.take() {
        task.abort();
    }
    if let Some(deadline) = deadline_ms {
        *pending = Some(async_runtime::spawn(async move {
            loop {
                let remaining = deadline.saturating_sub(chrono::Utc::now().timestamp_millis());
                if remaining <= 0 {
                    let _ = app.emit("refresh-due", ());
                    return;
                }
                // A monotonic sleep can stop while the computer is suspended.
                tokio::time::sleep(Duration::from_millis(remaining.min(10_000) as u64)).await;
            }
        }));
    }
    Ok(())
}
