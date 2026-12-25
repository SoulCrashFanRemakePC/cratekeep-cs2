import React, { useEffect, useState } from 'react';
import type { AppInfo } from '../../../shared/app-info.js';
import { engine } from '../../lib/engine.js';
import { CopyButton, KeyValue, Notice, Panel, PanelHeader } from '../../components/ui.js';

/**
 * Settings, General, About: which build this is, where its files are, what protects sign-ins, and whose
 * work it stands on. Everything shown is main's answer to `app.info`; none of it leaves the computer.
 */
export function AboutPanel(): React.JSX.Element {
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => { void engine.appInfo().then(setInfo).catch(() => undefined); }, []);
  return (
    <Panel>
      <PanelHeader title="About" icon="info" />
      <div className="panel-body stack" data-testid="about-panel">
        {info?.vault.kind === 'file' && !info.demo ? (
          <Notice tone="warn" title="No keyring is running">
            Saved sign-ins are encrypted with a key kept in your profile folder. That keeps them out of backups and synced copies, but not from other programs you run.
            Start KWallet or GNOME Keyring and reopen Cratekeep, then sign in again to use it instead.
          </Notice>
        ) : null}
        <KeyValue rows={[
          { label: 'Version', value: info ? `Cratekeep ${info.version}${info.demo ? ' (demo)' : ''}` : '…' },
          { label: 'Runs on', value: info ? `Electron ${info.electron}, Chromium ${info.chromium}, ${info.platform}` : '…' },
          ...(info?.demo ? [] : [{ label: 'Sign-ins protected by', value: info === null ? '…' : info.vault.kind === 'keyring' ? info.vault.name : 'a key file in your profile' }]),
          { label: 'Source code', value: <span className="inline"><span>github.com/SoulCrashFanRemakePC/cratekeep-cs2</span><CopyButton value="https://github.com/SoulCrashFanRemakePC/cratekeep-cs2" label="Copy the address" /></span> },
          { label: 'Your files', value: info ? <span className="inline"><span className="mono">{info.profile}</span><CopyButton value={info.profile} label="Copy the profile folder" /></span> : '…' }
        ]} />
        <p className="field-hint">
          Free software under the GNU AGPL 3.0, built on CSlytics by Liam Cunneen. Item data from CSGO-API by ByMykel. Exchange rates by ExchangeRate-API.
          Not affiliated with Valve, Steam or any marketplace.
        </p>
      </div>
    </Panel>
  );
}
