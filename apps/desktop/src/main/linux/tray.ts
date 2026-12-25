import { Menu, Tray, nativeImage } from 'electron';
import { PRODUCT_NAME } from '../release/identity.js';

export type TrayActions = { show: () => void; runRules: () => void; refresh: () => void; quit: () => void };

/**
 * The tray icon: a StatusNotifierItem on Plasma and most bars, an AppIndicator on GNOME with its
 * extension. Several of those never deliver a plain click, so everything is in the menu as well.
 */
export class TrayIcon {
  private tray: Tray | null = null;
  private line = 'Nothing running';

  constructor(private readonly icon: string, private readonly actions: TrayActions) {}

  show(): void {
    if (this.tray) return;
    const image = nativeImage.createFromPath(this.icon).resize({ width: 32, height: 32, quality: 'best' });
    this.tray = new Tray(image);
    this.tray.setToolTip(PRODUCT_NAME);
    this.tray.on('click', this.actions.show);
    this.paint();
  }

  hide(): void {
    this.tray?.destroy();
    this.tray = null;
  }

  /** One line of what the app is doing, at the top of the menu. */
  status(line: string): void {
    if (line === this.line) return;
    this.line = line;
    this.paint();
  }

  private paint(): void {
    this.tray?.setContextMenu(Menu.buildFromTemplate([
      { label: this.line, enabled: false },
      { type: 'separator' },
      { label: `Open ${PRODUCT_NAME}`, click: this.actions.show },
      { label: 'Run storage rules now', click: this.actions.runRules },
      { label: 'Refresh prices', click: this.actions.refresh },
      { type: 'separator' },
      { label: 'Quit', click: this.actions.quit }
    ]));
  }
}
