import { ArrowRight, Check, Columns2, LayoutPanelTop, Moon, Search, Shield, Sun } from 'lucide-react';
import { useBrowserStore } from '@/lib/store';
import { Nightscape } from './Nightscape';
import { Lake } from '@/app/tour/Scenery';

const preferences = [
  {
    label: 'Appearance', key: 'darkMode',
    options: [{ name: 'Light', icon: Sun, value: false }, { name: 'Dark', icon: Moon, value: true }],
  },
  {
    label: 'Tab position', key: 'useVerticalTabs',
    options: [{ name: 'Sidebar', icon: Columns2, value: true }, { name: 'Top', icon: LayoutPanelTop, value: false }],
  },
] as const;

export default function Onboarding() {
  const settings = useBrowserStore(state => state.settings);
  const updateSettings = useBrowserStore(state => state.updateSettings);
  return (
    <section className="setup-screen" aria-labelledby="setup-title">
      <div className="setup-wrap">
        <div className="setup-main">
          <header className="setup-brand"><span className="veil-mark" aria-hidden="true" />Veil</header>
          <h1 id="setup-title">Set up Veil</h1>
          <p>You can change these choices later in Settings.</p>
          {preferences.map(({ label, key, options }) => (
            <fieldset key={key}>
              <legend>{label}</legend>
              <div className="setup-options">
                {options.map(({ name, value, icon: Icon }) => {
                  const selected = Boolean(settings[key]) === value;
                  return (
                    <button key={name} type="button" aria-pressed={selected} onClick={() => updateSettings({ [key]: value })}>
                      <Icon size={18} /><span>{name}</span>{selected && <Check size={15} />}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="setup-notice">
            <Shield size={17} />
            <p>Tracker filters and Tor routing are available in Settings. Some connections can go directly to websites.</p>
          </div>
          <button className="setup-finish" onClick={() => updateSettings({ hasCompletedSetup: true })}>
            Start browsing <ArrowRight size={17} />
          </button>
        </div>
        <div className="setup-scene" aria-hidden="true">
          {settings.darkMode ? <Nightscape /> : <Lake />}
          <div className="setup-preview" data-vertical={!!settings.useVerticalTabs}>
            <div className="preview-rail"><i /><i /><i /></div>
            <div className="preview-window">
              <div className="preview-bar"><Search size={12} /> Search or enter address</div>
              <div className="preview-card">
                <span className="veil-mark" />
                <strong>{settings.darkMode ? 'Veil' : 'Good morning.'}</strong>
                <div className="preview-line" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
