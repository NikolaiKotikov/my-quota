import { ArrowDown, ArrowUp, Boxes, ChevronRight, Eye, EyeOff, Palette, Power } from 'lucide-react';
import { useContext, type ReactNode } from 'react';
import { branchName, BuildContext } from '../data/builds';
import { AutostartControl } from '../components/AutostartControl';
import { BrandIcon } from '../components/BrandIcon';
import { PageLayout } from '../components/PageLayout';
import { SegmentedControl } from '../components/SegmentedControl';
import { StartupWindowSizeControl } from '../components/StartupWindowSizeControl';
import { PROVIDERS } from '../data/providers';
import { formatUsageDisplayMode, USAGE_DISPLAY_MODES } from '../data/usageDisplay';
import {
  DEFAULT_WINDOW_OPACITY,
  MAX_WINDOW_OPACITY,
  MIN_WINDOW_OPACITY,
  storeWindowOpacity,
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
  const current = useContext(BuildContext);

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
                ? 'Customize the theme, window opacity, usage display, and dashboard order.'
                : 'Customize the theme, window opacity, and usage display.'}
            </p>
          </div>
        </div>

        <div className="settings-list">
          <SettingsControlRow label="Theme">
            <SegmentedControl
              label="Theme"
              options={THEME_MODES}
              format={formatThemeMode}
              value={appearance.themeMode}
              onChange={appearance.setThemeMode}
            />
          </SettingsControlRow>
          <SettingsControlRow label="Window opacity" htmlFor="window-opacity">
            <div className="window-opacity">
              <input
                ref={saveOpacityOnChange}
                id="window-opacity"
                type="range"
                min={MIN_WINDOW_OPACITY}
                max={MAX_WINDOW_OPACITY}
                step={1}
                value={appearance.windowOpacity}
                disabled={!appearance.opacitySupported}
                aria-describedby={appearance.opacitySupported ? undefined : 'window-opacity-hint'}
                aria-valuetext={`${appearance.windowOpacity}%`}
                onChange={(event) => appearance.setWindowOpacity(event.currentTarget.valueAsNumber)}
              />
              <output htmlFor="window-opacity">{appearance.windowOpacity}%</output>
              <button
                type="button"
                aria-label={`Reset window opacity to ${DEFAULT_WINDOW_OPACITY}%`}
                disabled={!appearance.opacitySupported}
                onClick={() => {
                  appearance.setWindowOpacity(DEFAULT_WINDOW_OPACITY);
                  storeWindowOpacity(DEFAULT_WINDOW_OPACITY);
                }}
              >
                Reset
              </button>
              {appearance.opacitySupported === false && (
                <div id="window-opacity-hint">
                  On X11, window transparency requires a compositor and an RGBA visual.
                </div>
              )}
            </div>
          </SettingsControlRow>
          <SettingsControlRow label="Show usage as">
            <SegmentedControl
              label="Show usage as"
              options={USAGE_DISPLAY_MODES}
              format={formatUsageDisplayMode}
              value={appearance.usageDisplayMode}
              onChange={appearance.setUsageDisplayMode}
            />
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
      <section className="settings-section" aria-labelledby="startup-title">
        <div className="settings-section__header">
          <div className="settings-section__icon">
            <Power size={18} />
          </div>
          <div>
            <h2 id="startup-title">Startup</h2>
            <p>Choose how Quota starts when you log in. Opening Quota manually always shows the window.</p>
          </div>
        </div>
        <div className="settings-list">
          <SettingsControlRow label="Start at login">
            <AutostartControl />
          </SettingsControlRow>
          <SettingsControlRow label="Startup window size">
            <StartupWindowSizeControl />
          </SettingsControlRow>
        </div>
      </section>
      {current && (
        <button type="button" className="builds-link" onClick={current.open} aria-label="Builds">
          <span className="settings-section__icon"><Boxes size={18} /></span>
          <span>Builds<small>{current.build.version} · {current.build.id.slice(0, 8)} · {branchName(current.build)}</small></span>
          <ChevronRight size={18} />
        </button>
      )}
    </PageLayout>
  );
}

// React's onChange previews each input. Only native change commits the edit.
function saveOpacityOnChange(input: HTMLInputElement | null) {
  if (!input) return;
  const commit = () => storeWindowOpacity(input.valueAsNumber);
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
