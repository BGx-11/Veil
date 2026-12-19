import Dexie, { type Table } from 'dexie';
import type { PasswordEntry } from './store';

type EncryptedRecord = { id: string; payload: ArrayBuffer; iv: Uint8Array };
type VaultMetadata = EncryptedRecord & { salt: Uint8Array; iterations: number };
const VERIFIER = 'veil-vault-verifier-v2';
const ITERATIONS = 310_000;

// The key remains in memory only. A verifier prevents a wrong password from
// appearing to open an empty vault, and each installation receives its own salt.
export class SecureDatabase extends Dexie {
  passwords!: Table<EncryptedRecord, string>;
  notes!: Table<EncryptedRecord, string>;
  vaultMeta!: Table<VaultMetadata, string>;
  private encryptionKey: CryptoKey | null = null;

  constructor(name = 'VeilSecureVault') {
    super(name);
    this.version(1).stores({ passwords: 'id', notes: 'id' });
    this.version(2).stores({ passwords: 'id', notes: 'id', vaultMeta: 'id' });
  }

  async isInitialized(): Promise<boolean> { return Boolean(await this.vaultMeta.get('master')); }
  get isUnlocked(): boolean { return this.encryptionKey !== null; }
  lock(): void { this.encryptionKey = null; }

  private async derive(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
      material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  }

  private async encryptWith(key: CryptoKey, data: unknown): Promise<{ payload: ArrayBuffer; iv: Uint8Array }> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const payload = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, new TextEncoder().encode(JSON.stringify(data)));
    return { payload, iv };
  }

  private async decryptWith<T>(key: CryptoKey, record: EncryptedRecord): Promise<T> {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv as BufferSource }, key, record.payload);
    return JSON.parse(new TextDecoder().decode(plain)) as T;
  }

  async unlock(password: string): Promise<void> {
    this.lock();
    if (!password) throw new Error('Enter your master password.');
    let meta = await this.vaultMeta.get('master');
    if (!meta) {
      if (password.length < 12) throw new Error('Choose a master password with at least 12 characters.');
      if (await this.passwords.count() || await this.notes.count()) throw new Error('An older encrypted vault exists. It has not been changed.');
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const key = await this.derive(password, salt, ITERATIONS);
      const verifier = await this.encryptWith(key, VERIFIER);
      try { await this.vaultMeta.add({ id: 'master', salt, iterations: ITERATIONS, ...verifier }); }
      catch (error) {
        // Another window may have initialized the vault while this one derived its key.
        meta = await this.vaultMeta.get('master');
        if (!meta) throw error;
      }
      if (!meta) { this.encryptionKey = key; return; }
    }
    const key = await this.derive(password, meta.salt, meta.iterations);
    try {
      if (await this.decryptWith<string>(key, meta) !== VERIFIER) throw new Error('Invalid verifier');
    } catch { throw new Error('Incorrect master password or damaged vault.'); }
    this.encryptionKey = key;
  }

  private key(): CryptoKey { if (!this.encryptionKey) throw new Error('Unlock the vault first.'); return this.encryptionKey; }

  async listPasswords(): Promise<PasswordEntry[]> {
    const key = this.key();
    const records = await this.passwords.toArray();
    return Promise.all(records.map(record => this.decryptWith<PasswordEntry>(key, record)));
  }

  async savePassword(entry: PasswordEntry): Promise<void> {
    const encrypted = await this.encryptWith(this.key(), entry);
    await this.passwords.put({ id: entry.id, ...encrypted });
  }

  async deletePassword(id: string): Promise<void> { this.key(); await this.passwords.delete(id); }

  async migratePasswords(entries: PasswordEntry[]): Promise<void> {
    if (!entries.length) return;
    const existing = await this.listPasswords();
    const byId = new Map(existing.map(entry => [entry.id, entry]));
    const additions: EncryptedRecord[] = [];
    for (const entry of entries) {
      const match = byId.get(entry.id);
      if (match) {
        if (match.domain !== entry.domain || match.username !== entry.username || match.password !== entry.password) throw new Error('A saved password conflicts with an entry in the vault; no old entries were removed.');
        continue;
      }
      additions.push({ id: entry.id, ...await this.encryptWith(this.key(), entry) });
      byId.set(entry.id, entry);
    }
    await this.transaction('rw', this.passwords, async () => { await this.passwords.bulkAdd(additions); });
  }
}

export const secureDb = new SecureDatabase();
