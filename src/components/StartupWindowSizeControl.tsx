import { RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  getStartupWindowSize,
  listenForWindowLimits,
  setStartupWindowSize,
  type SizeChange,
  type StartupWindowSize,
} from '../data/startupWindow';

interface DimensionInputProps {
  label: string;
  value: number;
  min: number;
  max: number;
  onCommit: (value: number) => Promise<void>;
}

function DimensionInput({ label, value, min, max, onCommit }: DimensionInputProps) {
  const [draft, setDraft] = useState<{ text: string; saving: boolean } | null>(null);

  return (
    <input
      aria-label={label}
      type="number"
      min={min}
      max={max}
      step={1}
      value={draft?.text ?? String(value)}
      onChange={(event) => setDraft({ text: event.currentTarget.value, saving: false })}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setDraft(null);
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      onBlur={async () => {
        if (!draft || draft.saving) return;
        const next = Number(draft.text);
        if (draft.text === '' || !Number.isFinite(next)) {
          setDraft(null);
          return;
        }
        // Keep the edit visible until Rust confirms or rejects it. A newer
        // edit may already be in progress when this write finishes.
        const saving = { text: draft.text, saving: true };
        setDraft(saving);
        await onCommit(next);
        setDraft((latest) => latest === saving ? null : latest);
      }}
    />
  );
}

// A blur can be followed immediately by another edit, a reset, or leaving
// Settings. Reopening the page must also wait for any outstanding write.
let pendingSave = Promise.resolve();

export function StartupWindowSizeControl() {
  const [settings, setSettings] = useState<StartupWindowSize | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    async function load() {
      try {
        await pendingSave;
        if (!active) return;
        const stop = await listenForWindowLimits((limits) => {
          setSettings((previous) => previous && { ...previous, limits });
        });
        if (!active) return stop();
        unsubscribe = stop;
        const initial = await getStartupWindowSize();
        if (active) setSettings(initial);
      } catch {
        if (active) setError('Could not load the startup window size.');
      }
    }
    void load();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  function save(change: SizeChange) {
    pendingSave = pendingSave.then(async () => {
      try {
        const size = await setStartupWindowSize(change);
        setSettings((previous) => previous && { ...previous, size });
        setError(null);
      } catch {
        setError('Could not save the startup window size. Please try again.');
      }
    });
    return pendingSave;
  }

  if (!settings) return <div role="status">{error ?? 'Loading…'}</div>;

  const { size, defaultSize, limits: { minimum, maximum, canUseCurrentSize } } = settings;
  const width = Math.max(minimum.width, Math.min(maximum.width, size.width));
  const height = Math.max(minimum.height, Math.min(maximum.height, size.height));
  const limited = width !== size.width || height !== size.height;

  return (
    <div className="startup-window" role="group" aria-label="Startup window size" aria-describedby="startup-window-hint">
      <div className="startup-window__controls">
        <div className="number-control">
          <DimensionInput
            label="Startup window width"
            value={size.width}
            min={minimum.width}
            max={maximum.width}
            onCommit={(width) => save({ width })}
          />
          <span aria-hidden="true">×</span>
          <DimensionInput
            label="Startup window height"
            value={size.height}
            min={minimum.height}
            max={maximum.height}
            onCommit={(height) => save({ height })}
          />
          <span>px</span>
        </div>
        <div className="button-row">
          <button
            type="button"
            disabled={!canUseCurrentSize}
            title={canUseCurrentSize ? undefined : 'Restore the window or exit full screen to use its size.'}
            onClick={() => save('current')}
          >
            Use current size
          </button>
          <button
            className="startup-window__reset"
            type="button"
            aria-label="Reset startup window size to default"
            title={`Reset to default (${defaultSize.width} × ${defaultSize.height})`}
            onClick={() => save('reset')}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>
      <div id="startup-window-hint" aria-live="polite">
        Applies on the next application launch.
        {limited && <div>On this display, Quota will open at {width} × {height} px.</div>}
      </div>
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
