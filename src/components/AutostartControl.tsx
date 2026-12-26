import { useEffect, useState } from 'react';
import { AUTOSTART_MODES, getAutostartMode, setAutostartMode, type AutostartMode } from '../data/autostart';
import { SegmentedControl } from './SegmentedControl';

const labels = { off: 'Off', trayOnly: 'Tray only', trayAndWindow: 'Tray and window' };

// Reopening Settings while a save is in flight must read the resulting entry.
let pendingSave = Promise.resolve();

export function AutostartControl() {
  const [mode, setMode] = useState<AutostartMode | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      await pendingSave;
      if (!active) return;
      try {
        const current = await getAutostartMode();
        if (active) setMode(current);
      } catch {
        if (active) setError('Could not read the login setting.');
      }
    }
    void load();
    return () => { active = false; };
  }, [retry]);

  function save(next: AutostartMode) {
    if (saving || mode === next) return;
    setSaving(true);
    setError(null);
    pendingSave = setAutostartMode(next)
      .then(() => setMode(next))
      .catch(() => setError('Could not save the login setting. Please try again.'))
      .finally(() => setSaving(false));
  }

  if (!mode && !error) return <div role="status">Loading…</div>;

  return (
    <div className="autostart">
      {mode && (
        <SegmentedControl
          label="Start at login"
          options={AUTOSTART_MODES}
          format={(option) => labels[option]}
          value={mode}
          onChange={save}
          disabled={saving}
        />
      )}
      {error && <div role="alert">{error}</div>}
      {!mode && (
        <button type="button" onClick={() => { setError(null); setRetry(retry + 1); }}>
          Retry
        </button>
      )}
    </div>
  );
}
