/**
 * Cópia do discovery do AE gravada no `data` da versão do escopo.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { attachAeMigrationCopy, type VersionDataStore } from '../migration-copy';
import { AE_MIGRATION_DATA_KEY, normalizeMigration, readAeMigrationCopy } from '../migration';

const copy = {
  estimateId: 14,
  version: 2,
  discovery: normalizeMigration({ enabled: true, platform: 'zendesk' }),
};

function fakeStore(initial: string | null | undefined) {
  const writes: { id: number; data: string }[] = [];
  const store: VersionDataStore = {
    read: async () => initial,
    write: async (id, data) => {
      writes.push({ id, data });
    },
  };
  return { store, writes };
}

test('attachAeMigrationCopy: grava a cópia e preserva as demais chaves da versão', async () => {
  const { store, writes } = fakeStore(JSON.stringify({ plan: 'pro', modules: ['x'] }));
  await attachAeMigrationCopy(store, 7, copy);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].id, 7);
  const saved = JSON.parse(writes[0].data);
  assert.equal(saved.plan, 'pro');
  assert.deepEqual(saved.modules, ['x']);
  assert.deepEqual(readAeMigrationCopy(saved)?.discovery.platform, 'zendesk');
  assert.ok(typeof saved[AE_MIGRATION_DATA_KEY] === 'string');
});

for (const [name, initial] of [
  ['JSON inválido', '{torto'],
  ['vazio', null],
  ['array', '[]'],
  ['texto JSON', '"x"'],
] as const) {
  test(`attachAeMigrationCopy: ${name} lança e não sobrescreve os dados`, async () => {
    const { store, writes } = fakeStore(initial);
    await assert.rejects(() => attachAeMigrationCopy(store, 7, copy), /ilegíveis/);
    assert.equal(writes.length, 0);
  });
}

test('attachAeMigrationCopy: erro de gravação sobe para quem chamou', async () => {
  const store: VersionDataStore = {
    read: async () => '{}',
    write: async () => {
      throw new Error('banco fora');
    },
  };
  await assert.rejects(() => attachAeMigrationCopy(store, 7, copy), /banco fora/);
});
