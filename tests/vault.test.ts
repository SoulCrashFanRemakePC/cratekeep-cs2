import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { autostartEntry, moveOldAutostart, writeAutostart } from '../apps/desktop/src/main/linux/autostart.js';
import { setWindowsLogin } from '../apps/desktop/src/main/windows/login-item.js';
import { FileKeyStorage, LayeredStorage, isFileKeyed } from '../apps/desktop/src/main/linux/file-key.js';

const folder = (): string => mkdtempSync(join(tmpdir(), 'cratekeep-test-'));

test('a sign-in saved with the key file opens again, and its key is this user\'s alone', () => {
  const path = join(folder(), 'vault.key');
  const sealed = new FileKeyStorage(path).encryptString('token');
  assert.ok(isFileKeyed(sealed));
  assert.ok(!sealed.includes('token'));
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(new FileKeyStorage(path).decryptString(sealed), 'token');
});

test('a changed byte or another key is refused', () => {
  const path = join(folder(), 'vault.key');
  const sealed = new FileKeyStorage(path).encryptString('token');
  const bent = Buffer.from(sealed); bent[bent.length - 1]! ^= 1;
  assert.throws(() => new FileKeyStorage(path).decryptString(bent));
  assert.throws(() => new FileKeyStorage(join(folder(), 'vault.key')).decryptString(sealed));
});

test('a damaged key file is an error and is not replaced', () => {
  const path = join(folder(), 'vault.key');
  writeFileSync(path, 'nonsense');
  assert.throws(() => new FileKeyStorage(path).encryptString('token'), /damaged/);
  assert.equal(readFileSync(path, 'utf8'), 'nonsense');
});

test('a sign-in saved before the keyring was there still opens once it is', () => {
  const keyring = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(`KR${text}`), decryptString: (buffer: Buffer) => buffer.toString().slice(2) };
  let running = false;
  const layered = new LayeredStorage(keyring, new FileKeyStorage(join(folder(), 'vault.key')), () => running);
  const early = layered.encryptString('one');
  running = true;
  assert.equal(layered.decryptString(early), 'one');
  assert.equal(layered.encryptString('two').toString(), 'KRtwo');
  running = false;
  assert.throws(() => layered.decryptString(Buffer.from('KRtwo')), /keyring that is not running/);
});

test('an odd install path survives the autostart entry', () => {
  assert.match(autostartEntry('/home/a b/100%/Crate"keep.AppImage'), /^Exec="\/home\/a b\/100%%\/Crate\\"keep\.AppImage" --hidden$/m);
});

test('a login entry from an older version moves to the new name, once, and can then be switched off', () => {
  const dir = folder();
  const file = join(dir, 'new.desktop');
  assert.equal(moveOldAutostart(file, '/opt/Cratekeep/cratekeep'), false);
  assert.equal(existsSync(file), false);
  writeFileSync(join(dir, 'io.github.cratekeep.Cratekeep.desktop'), 'old');
  assert.equal(moveOldAutostart(file, '/opt/Cratekeep/cratekeep'), true);
  assert.deepEqual(readdirSync(dir), ['new.desktop']);
  writeAutostart(false, '/opt/Cratekeep/cratekeep', file);
  assert.deepEqual(readdirSync(dir), []);
});

test('starting with Windows uses the name the uninstaller removes, and opens in the tray', () => {
  const asked: unknown[] = [];
  setWindowsLogin({ setLoginItemSettings: (settings) => { asked.push(settings); } }, true, 'C:\\Cratekeep.exe');
  assert.deepEqual(asked, [{ openAtLogin: true, name: 'Cratekeep', path: 'C:\\Cratekeep.exe', args: ['--hidden'] }]);
  assert.match(readFileSync('apps/desktop/installer/installer.nsh', 'utf8'), /DeleteRegValue HKCU ".*\\Run" "Cratekeep"/);
});
