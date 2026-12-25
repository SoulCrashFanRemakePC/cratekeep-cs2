import React, { useEffect, useState } from 'react';
import { DEFAULT_DESKTOP, type DesktopIntegration } from '../../../shared/api.js';
import { engine } from '../../lib/engine.js';
import { Notice, Panel, PanelHeader, Switch } from '../../components/ui.js';

/** How the app sits on the desktop: the tray, the background, the session and notifications. */
export function DesktopPanel(): React.JSX.Element {
  const [desktop, setDesktop] = useState<DesktopIntegration>(DEFAULT_DESKTOP);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { void engine.settings().then((settings) => setDesktop(settings.desktop)).catch(() => undefined); }, []);
  const change = (patch: Partial<DesktopIntegration>): void => {
    const before = desktop;
    const next = { ...desktop, ...patch };
    setDesktop(next);
    setError(null);
    void engine.setDesktop(next).then((stored) => setDesktop(stored.desktop)).catch((failure: unknown) => { setDesktop(before); setError(failure instanceof Error ? failure.message : String(failure)); });
  };
  return (
    <Panel>
      <PanelHeader title="Desktop" icon="monitor" />
      <div className="panel-body stack">
        <Switch checked={desktop.background} onChange={(background) => change({ background })} label="Keep running when the window is closed"
          hint="Storage rules and price alerts go on working from the tray. Quit from there." />
        <Switch checked={desktop.autostart} onChange={(autostart) => change({ autostart, ...(autostart ? { background: true } : {}) })} label="Open when I log in"
          hint="Starts in the tray, without a window." />
        <Switch checked={desktop.tray || desktop.background} disabled={desktop.background} onChange={(tray) => change({ tray })} label="Show in the tray" />
        <Switch checked={desktop.notifications} onChange={(notifications) => change({ notifications })} label="Desktop notifications" hint="When a price alert is met, and when a rule puts items away by itself." />
        {error ? <Notice tone="error" role="status">{error}</Notice> : null}
      </div>
    </Panel>
  );
}
