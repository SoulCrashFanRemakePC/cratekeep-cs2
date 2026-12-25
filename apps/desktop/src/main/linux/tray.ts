import { Menu, Tray, nativeImage, type NativeImage } from 'electron';
import { PRODUCT_NAME } from '../release/identity.js';

export type TrayActions = { show: () => void; runRules: () => void; refresh: () => void; quit: () => void };

/**
 * The tray icon: a StatusNotifierItem on Plasma and most bars, an AppIndicator on GNOME with its
 * extension, the notification area on Windows. Several of those never deliver a plain click, so everything is in the menu as well.
 */
export class TrayIcon {
  private tray: Tray | null = null;
  private line = 'Nothing running';

  constructor(private readonly icon: string, private readonly actions: TrayActions) {}

  show(): void {
    if (this.tray) return;
    this.tray = new Tray(trayImage(this.icon));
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

/** Windows draws a tray icon 16 pixels wide at 100% scale and blurs any other size, so it gets one drawn for each scale. */
function trayImage(path: string): NativeImage {
  const source = nativeImage.createFromPath(path);
  const at = (width: number): NativeImage => source.resize({ width, height: width, quality: 'best' });
  if (process.platform !== 'win32') return at(32);
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 1.25, 1.5, 2, 3]) {
    const width = Math.round(16 * scaleFactor);
    image.addRepresentation({ scaleFactor, width, height: width, buffer: at(width).toPNG() });
  }
  return image;
}
