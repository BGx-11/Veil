import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SecureDatabase } from './src/lib/secureDb.ts';

const entry = { id: 'a', domain: 'example.com', username: 'user', password: 'secret value' };

test('vault encrypts, locks, reopens, and rejects the wrong password', async () => {
  const db = new SecureDatabase(`test-${crypto.randomUUID()}`);
  try {
    await assert.rejects(db.unlock('short'), /12 characters/);
    await db.unlock('a strong master password');
    await db.savePassword(entry);
    const stored = await db.passwords.get(entry.id);
    assert.ok(stored);
    assert.equal(new TextDecoder().decode(stored.payload).includes(entry.password), false);
    db.lock();
    await assert.rejects(db.listPasswords(), /Unlock/);
    await assert.rejects(db.unlock('wrong password'), /Incorrect/);
    await db.unlock('a strong master password');
    assert.deepEqual(await db.listPasswords(), [entry]);
    await db.deletePassword(entry.id);
    assert.deepEqual(await db.listPasswords(), []);
  } finally { await db.delete(); }
});

test('migration rejects conflicting records without removing vault data', async () => {
  const db = new SecureDatabase(`test-${crypto.randomUUID()}`);
  try {
    await db.unlock('a strong master password');
    await db.migratePasswords([entry]);
    await db.migratePasswords([entry]);
    await assert.rejects(db.migratePasswords([{ ...entry, password: 'different' }]), /conflicts/);
    assert.deepEqual(await db.listPasswords(), [entry]);
  } finally { await db.delete(); }
});
