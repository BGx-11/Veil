import React from 'react';
import { Check, Columns2, LayoutPanelTop, Moon, Shield, Sun } from 'lucide-react';
import { useBrowserStore } from '@/lib/store';

export default function Onboarding() {
  const { settings, updateSettings } = useBrowserStore();
  const option = (selected: boolean) => `setup-option ${selected ? 'setup-option-selected' : ''}`;

  return (
    <div className="setup-screen" role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="setup-wrap">
        <header className="setup-brand"><span className="veil-mark" aria-hidden="true">v</span><span>veil</span></header>
        <main className="setup-main">
          <div className="setup-intro"><h1 id="setup-title">Set up Veil</h1><p>Choose how your browser looks. You can change this later.</p></div>
          <div className="setup-grid">
            <div className="setup-fields">
              <fieldset><legend>Appearance</legend><div className="setup-options">
                <button type="button" aria-pressed={settings.darkMode} onClick={() => updateSettings({ darkMode: true })} className={option(settings.darkMode)}><Moon size={16}/><span>Dark</span>{settings.darkMode && <Check size={16}/>}</button>
                <button type="button" aria-pressed={!settings.darkMode} onClick={() => updateSettings({ darkMode: false })} className={option(!settings.darkMode)}><Sun size={16}/><span>Light</span>{!settings.darkMode && <Check size={16}/>}</button>
              </div></fieldset>
              <fieldset><legend>Tab position</legend><div className="setup-options">
                <button type="button" aria-pressed={!!settings.useVerticalTabs} onClick={() => updateSettings({ useVerticalTabs: true })} className={option(!!settings.useVerticalTabs)}><Columns2 size={16}/><span>Sidebar</span>{settings.useVerticalTabs && <Check size={16}/>}</button>
                <button type="button" aria-pressed={!settings.useVerticalTabs} onClick={() => updateSettings({ useVerticalTabs: false })} className={option(!settings.useVerticalTabs)}><LayoutPanelTop size={16}/><span>Top</span>{!settings.useVerticalTabs && <Check size={16}/>}</button>
              </div></fieldset>
            </div>
            <div className={`setup-preview ${settings.darkMode ? 'preview-dark' : 'preview-light'} ${settings.useVerticalTabs ? 'preview-vertical' : 'preview-horizontal'}`} aria-label={`Preview: ${settings.darkMode ? 'dark' : 'light'} appearance, ${settings.useVerticalTabs ? 'sidebar' : 'top'} tabs`}>
              <div className="preview-bar"><i/><i/><i/></div><div className="preview-content"><div className="preview-sidebar"><b/><b/><b/></div><div className="preview-page"><div className="preview-tabs"><b/><b/></div><div className="preview-address"/><div className="preview-line"/><div className="preview-line short"/></div></div>
            </div>
          </div>
          <div className="setup-notice"><Shield size={17}/><p>Tracker filters and experimental Tor routing are available in Settings. Some traffic may connect directly; anonymity is not guaranteed.</p></div>
          <div className="setup-footer"><button type="button" onClick={() => updateSettings({ hasCompletedSetup: true })}>Start browsing <span aria-hidden="true">→</span></button></div>
        </main>
      </div>
    </div>
  );
}
