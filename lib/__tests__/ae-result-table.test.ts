/**
 * Seção "Migração de dados" na lista de itens considerados da Calculadora AE:
 * a migração não soma horas na Calculadora (é cotada pelo SC), mas aparece na
 * lista para o AE ver que foi considerada.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAEResultTable, migrationResultSection } from '../ae-result-table';

const t = (key: string, params?: Record<string, any>) =>
  params ? `${key}(${JSON.stringify(params)})` : key;

test('migração ligada vira uma seção com uma linha "cotada pelo SC", sem horas', () => {
  const s = migrationResultSection({ enabled: true, platform: 'zendesk' }, t);
  assert.deepEqual(s, {
    key: 'migration',
    title: 'migration.sectionTitle',
    rows: [
      {
        label: 'aeTable.migrationRow({"platform":"migration.platforms.zendesk"})',
        qty: 1,
        unitHours: 0,
        hours: 0,
        pendingSC: true,
      },
    ],
    subtotal: 0,
    pendingSC: true,
  });
});

test('plataforma conhecida usa o nome traduzido pela chave i18n', () => {
  const s = migrationResultSection({ enabled: true, platform: 'bmc_helix' }, t);
  assert.equal(
    s?.rows[0].label,
    'aeTable.migrationRow({"platform":"migration.platforms.bmc_helix"})',
  );
});

test('plataforma "Outra" usa o nome informado pelo AE', () => {
  const s = migrationResultSection(
    { enabled: true, platform: 'other', platformOther: 'Movidesk' },
    t,
  );
  assert.equal(s?.rows[0].label, 'aeTable.migrationRow({"platform":"Movidesk"})');
});

test('sem migração, nenhuma seção', () => {
  assert.equal(migrationResultSection({ enabled: false, platform: 'zendesk' }, t), null);
  assert.equal(migrationResultSection(undefined, t), null);
});

test('sem plataforma escolhida, rótulo sem nome de plataforma', () => {
  const s = migrationResultSection({ enabled: true }, t);
  assert.equal(s?.rows[0].label, 'aeTable.migrationRowNoPlatform');
});

test('"Outra" sem nome informado usa o rótulo sem plataforma (sem "Outra" fixo em português)', () => {
  const s = migrationResultSection({ enabled: true, platform: 'other' }, t);
  assert.equal(s?.rows[0].label, 'aeTable.migrationRowNoPlatform');
});

test('buildAEResultTable: a migração entra como última seção e não muda os totais', () => {
  const estimation = {
    lineItemHours: 10,
    totalHours: 12,
    discoveryHours: 0,
    validationHours: 0,
    goLiveHours: 0,
    commTechHours: 0,
    gpHours: 0,
  } as any;
  const com = buildAEResultTable(estimation, {}, t, { enabled: true, platform: 'zendesk' });
  const last = com.sections[com.sections.length - 1];
  assert.equal(last.key, 'migration');
  assert.equal(last.pendingSC, true);
  assert.equal(com.lineItemTotal, 10);
  assert.equal(com.grandTotal, 12);
  const sem = buildAEResultTable(estimation, {}, t);
  assert.equal(
    sem.sections.some((s) => s.key === 'migration'),
    false,
  );
  assert.equal(sem.grandTotal, 12);
});
