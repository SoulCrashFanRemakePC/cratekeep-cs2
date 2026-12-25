import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { SafeStorage } from '../credential-vault.js';

/**
 * Encryption for a computer with no keyring: a random key in the profile, readable by this user alone.
 *
 * It keeps a sign-in out of a backup, a synced folder or a stray copy of the vault file, and it does not
 * keep it from a program running as the same person, which a keyring can. The app says which of the two
 * it has in Settings and when a sign-in is saved, because the difference is the person's to weigh.
 */
export class FileKeyStorage implements SafeStorage {
  private key: Buffer | null = null;

  constructor(private readonly path: string) {}

  isEncryptionAvailable(): boolean {
    return true;
  }

  encryptString(value: string): Buffer {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.load(), iv);
    const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return Buffer.concat([MAGIC, iv, cipher.getAuthTag(), body]);
  }

  decryptString(buffer: Buffer): string {
    if (!isFileKeyed(buffer)) throw new Error('This sign-in was saved with a keyring that is not running. Start it and reopen the app, or sign in again.');
    const at = MAGIC.length;
    const decipher = createDecipheriv('aes-256-gcm', this.load(), buffer.subarray(at, at + 12));
    decipher.setAuthTag(buffer.subarray(at + 12, at + 28));
    return Buffer.concat([decipher.update(buffer.subarray(at + 28)), decipher.final()]).toString('utf8');
  }

  private load(): Buffer {
    if (this.key) return this.key;
    if (!existsSync(this.path)) writeFileSync(this.path, randomBytes(32).toString('base64'), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    chmodSync(this.path, 0o600);
    const key = Buffer.from(readFileSync(this.path, 'utf8').trim(), 'base64');
    if (key.length !== 32) throw new Error('The sign-in key file is damaged. Remove vault.key from the profile folder and sign in again.');
    this.key = key;
    return key;
  }
}

const MAGIC = Buffer.from('CKF1');

export function isFileKeyed(buffer: Buffer): boolean {
  return buffer.length > MAGIC.length + 28 && buffer.subarray(0, MAGIC.length).equals(MAGIC);
}

/**
 * The keyring when there is one, the file key when there is not, chosen per entry on the way out: a
 * sign-in saved while the keyring was missing still opens after it is installed, and is saved with the
 * keyring the next time it is written.
 */
export class LayeredStorage implements SafeStorage {
  constructor(private readonly keyring: SafeStorage, private readonly file: FileKeyStorage, private readonly useKeyring: () => boolean) {}

  isEncryptionAvailable(): boolean {
    return true;
  }

  encryptString(value: string): Buffer {
    return this.useKeyring() ? this.keyring.encryptString(value) : this.file.encryptString(value);
  }

  decryptString(buffer: Buffer): string {
    if (isFileKeyed(buffer)) return this.file.decryptString(buffer);
    if (!this.useKeyring()) return this.file.decryptString(buffer);
    return this.keyring.decryptString(buffer);
  }
}
