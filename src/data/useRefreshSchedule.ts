import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useReducer, useRef } from 'react';

interface ScheduledProvider {
  runDue: (now: number, startup: boolean) => number;
}

function setNativeAlarm(deadlineMs: number | null) {
  if (!isTauri()) return;
  void invoke('set_refresh_alarm', { deadlineMs }).catch((error) => {
    console.error('Could not set the background refresh alarm:', error);
  });
}

// Use absolute deadlines so navigation, a delayed WebView timer or a long sleep
// never resets an interval or creates a queue of missed requests.
export function useRefreshSchedule(loading: boolean, providers: ScheduledProvider[]) {
  const started = useRef(false);
  const deadline = useRef<number | null>(null);
  const [tick, wake] = useReducer((value: number) => value + 1, 0);

  useEffect(() => {
    if (loading) return;
    const now = Date.now();
    const next = Math.min(...providers.map((provider) => provider.runDue(now, !started.current)));
    started.current = true;
    const alarm = Number.isFinite(next) ? next : null;
    if (alarm !== deadline.current) {
      deadline.current = alarm;
      setNativeAlarm(alarm);
    }
    // Keep a foreground timer as a fallback if the native alarm isn't available.
    if (alarm === null) return;
    const timer = setTimeout(wake, Math.min(2_147_483_647, alarm - now));
    return () => clearTimeout(timer);
  }, [loading, providers, tick]);

  useEffect(() => {
    const listener = listen('refresh-due', wake).catch((error) => {
      console.error('Could not listen for the background refresh alarm:', error);
    });
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => {
      void listener.then((stop) => stop?.());
      if (deadline.current !== null) setNativeAlarm(null);
      window.removeEventListener('focus', wake);
      document.removeEventListener('visibilitychange', wake);
    };
  }, []);
}
