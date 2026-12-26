import { ArrowDown, ArrowUp, Eye, EyeOff, Palette } from 'lucide-react';
import type { ReactNode } from 'react';
import { BrandIcon } from '../components/BrandIcon';
import { PageLayout } from '../components/PageLayout';
import { StartupWindowSizeControl } from '../components/StartupWindowSizeControl';
import { UsageDisplayControl } from '../components/UsageDisplayControl';
import { PROVIDERS } from '../data/providers';
import {
  DEFAULT_BACKGROUND_OPACITY,
  MAX_BACKGROUND_OPACITY,
  MIN_BACKGROUND_OPACITY,
  storeBackgroundOpacity,
  THEME_MODES,
  type Appearance,
  type ThemeMode,
} from '../data/useAppearance';
import type { DashboardPreferences } from '../data/useDashboardPreferences';

interface SettingsViewProps {
  onDashboard: () => void;
  loading: boolean;
  appearance: Appearance;
  dashboard: DashboardPreferences;
}

export function SettingsView({ onDashboard, loading, appearance, dashboard }: SettingsViewProps) {
  const showDashboardOrder = !loading && dashboard.connectedProviderOrder.length > 1;

  return (
    <PageLayout title="Settings" onDashboard={onDashboard}>
      <section className="settings-section" aria-labelledby="appearance-title">
        <div className="settings-section__header">
          <div className="settings-section__icon">
            <Palette size={18} />
          </div>
          <div>
            <h2 id="appearance-title">Appearance</h2>
            <p>
              {showDashboardOrder
                ? 'Customize the theme, background opacity, usage display, startup window size, and dashboard order.'
                : 'Customize the theme, background opacity, usage display, and startup window size.'}
            </p>
          </div>
        </div>

        <div className="settings-list">
          <SettingsControlRow label="Theme">
            <ThemeModeControl value={appearance.themeMode} onChange={appearance.setThemeMode} />
          </SettingsControlRow>
          <SettingsControlRow label="Background opacity" htmlFor="background-opacity">
            <div className="background-opacity">
              <input
                ref={saveOpacityOnChange}
                id="background-opacity"
                type="range"
                min={MIN_BACKGROUND_OPACITY}
                max={MAX_BACKGROUND_OPACITY}
                step={1}
                value={appearance.backgroundOpacity}
                disabled={!appearance.opacitySupported}
                aria-describedby={appearance.opacitySupported ? undefined : 'background-opacity-hint'}
                aria-valuetext={`${appearance.backgroundOpacity}%`}
                onChange={(event) => appearance.setBackgroundOpacity(event.currentTarget.valueAsNumber)}
              />
              <output htmlFor="background-opacity">{appearance.backgroundOpacity}%</output>
              <button
                type="button"
                aria-label={`Reset background opacity to ${DEFAULT_BACKGROUND_OPACITY}%`}
                disabled={!appearance.opacitySupported}
                onClick={() => {
                  appearance.setBackgroundOpacity(DEFAULT_BACKGROUND_OPACITY);
                  storeBackgroundOpacity(DEFAULT_BACKGROUND_OPACITY);
                }}
              >
                Reset
              </button>
              {appearance.opacitySupported === false && (
                <div id="background-opacity-hint">
                  On X11, background transparency requires a compositor and an RGBA visual.
                </div>
              )}
            </div>
          </SettingsControlRow>
          <SettingsControlRow label="Show usage as">
            <UsageDisplayControl value={appearance.usageDisplayMode} onChange={appearance.setUsageDisplayMode} />
          </SettingsControlRow>
          <SettingsControlRow label="Startup window size">
            <StartupWindowSizeControl />
          </SettingsControlRow>
          {showDashboardOrder && (
            <>
              <SettingsControlRow label="Dashboard order">
                <ProviderOrderControl dashboard={dashboard} />
              </SettingsControlRow>
              <div className="settings-hint">
                Accounts are pinned by default. Use View all accounts to unpin an account and pause auto refresh.
              </div>
            </>
          )}
        </div>
      </section>
    </PageLayout>
  );
}

// React's onChange previews each input. Only native change commits the edit.
function saveOpacityOnChange(input: HTMLInputElement | null) {
  if (!input) return;
  const commit = () => storeBackgroundOpacity(input.valueAsNumber);
  input.addEventListener('change', commit);
  return () => input.removeEventListener('change', commit);
}

interface SettingsControlRowProps {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}

function SettingsControlRow({ label, htmlFor, children }: SettingsControlRowProps) {
  return (
    <div className="settings-row">
      {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <span>{label}</span>}
      {children}
    </div>
  );
}

interface ThemeModeControlProps {
  value: ThemeMode;
  onChange: (mode: ThemeMode) => void;
}

function ThemeModeControl({ value, onChange }: ThemeModeControlProps) {
  return (
    <div className="segmented-control" role="group" aria-label="Theme">
      {THEME_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          className={mode === value ? 'segmented-control__item segmented-control__item--active' : 'segmented-control__item'}
          onClick={() => onChange(mode)}
          aria-pressed={mode === value}
        >
          {formatThemeMode(mode)}
        </button>
      ))}
    </div>
  );
}

function formatThemeMode(mode: ThemeMode) {
  return mode[0].toUpperCase() + mode.slice(1);
}

function ProviderOrderControl({ dashboard }: { dashboard: DashboardPreferences }) {
  const { connectedProviderOrder, hiddenProviders, moveProvider, toggleHiddenProvider } = dashboard;
  return (
    <div className="provider-order-list">
      {connectedProviderOrder.map((providerKey, index) => {
        const provider = PROVIDERS[providerKey];
        const hidden = hiddenProviders.has(providerKey);

        return (
          <div className={`provider-order-row${hidden ? ' provider-order-row--hidden' : ''}`} key={providerKey}>
            <div className="provider-order-row__label">
              <BrandIcon src={provider.iconPath} alt="" size="small" />
              <strong>{provider.name}</strong>
            </div>
            <div className="provider-order-row__actions">
              <button
                type="button"
                className={hidden ? 'provider-order-row__visibility provider-order-row__visibility--hidden' : 'provider-order-row__visibility'}
                onClick={() => toggleHiddenProvider(providerKey)}
                aria-label={hidden ? `Show ${provider.name} on dashboard` : `Hide ${provider.name} from dashboard`}
              >
                {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              <button
                type="button"
                onClick={() => moveProvider(providerKey, -1)}
                disabled={index === 0}
                aria-label={`Move ${provider.name} up`}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                onClick={() => moveProvider(providerKey, 1)}
                disabled={index === connectedProviderOrder.length - 1}
                aria-label={`Move ${provider.name} down`}
              >
                <ArrowDown size={14} />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
