/**
 * Integridade da branch do módulo de Migração depois do merge com o Scoping:
 * os três idiomas continuam válidos e alinhados, as seções das duas
 * features convivem, e as migrations do Prisma não colidem nem se
 * contradizem com os nomes que o código espera.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MIGRATION_PLATFORMS, MIGRATION_SCOPE_CATEGORY, MIGRATION_SCOPE_ITEMS } from '../migration';

const ROOT = join(__dirname, '..', '..');
const LOCALES = ['pt', 'es', 'en'] as const;

type Json = { [key: string]: Json | string };

function loadLocale(lang: string): Json {
  const raw = readFileSync(join(ROOT, 'app/i18n/locales', lang, 'common.json'), 'utf8');
  assert.ok(!/^(<<<<<<<|=======|>>>>>>>)/m.test(raw), `${lang}: marcador de conflito no arquivo`);
  return JSON.parse(raw) as Json;
}

function flatten(obj: Json, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}

const locales = Object.fromEntries(LOCALES.map((l) => [l, loadLocale(l)])) as Record<
  (typeof LOCALES)[number],
  Json
>;

test('i18n: pt, es e en têm exatamente as mesmas chaves', () => {
  const keys = Object.fromEntries(LOCALES.map((l) => [l, new Set(flatten(locales[l]))]));
  for (const a of LOCALES) {
    for (const b of LOCALES) {
      const missing = Array.from(keys[a]).filter((k) => !keys[b].has(k));
      assert.deepEqual(missing, [], `${a} tem chaves que faltam em ${b}`);
    }
  }
});

test('i18n: nenhuma tradução vazia nas seções migration e scoping', () => {
  for (const lang of LOCALES) {
    for (const section of ['migration', 'scoping']) {
      const root = locales[lang][section] as Json;
      assert.ok(root && typeof root === 'object', `${lang}: seção ${section} ausente`);
      const empty = flatten(root).filter((k) => {
        const value = k.split('.').reduce<Json | string>((o, p) => (o as Json)[p], root);
        return typeof value === 'string' && value.trim() === '';
      });
      assert.deepEqual(empty, [], `${lang}.${section} com textos vazios`);
    }
  }
});

test('i18n: as chaves das duas features que dividiam o mesmo bloco convivem', () => {
  for (const lang of LOCALES) {
    const keys = new Set(flatten(locales[lang]));
    for (const k of [
      'migration.sectionTitle',
      'scoping.answer.addRow',
      'scoping.review.afterAccept',
    ]) {
      assert.ok(keys.has(k), `${lang}: falta ${k}`);
    }
    const flat = Array.from(keys).map((k) => k.split('.').pop());
    for (const leaf of ['migrationFromAE', 'migrationHoursMissing', 'aiAgentsManagedTitle']) {
      assert.ok(flat.includes(leaf), `${lang}: falta ${leaf}`);
    }
  }
});

test('migrations: prefixos numéricos únicos e ordem estável ao aplicar', () => {
  const dir = join(ROOT, 'prisma/migrations');
  const names = readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name);
  const prefixes = names.map((n) => n.split('_')[0]);
  const dupes = prefixes.filter((p, i) => prefixes.indexOf(p) !== i);
  // Prisma ordena pelo nome completo; prefixo repetido só funciona por acaso alfabético.
  assert.deepEqual(
    Array.from(new Set(dupes)),
    [],
    `prefixos repetidos: ${names.filter((n) => dupes.includes(n.split('_')[0])).join(', ')}`,
  );
});

test('migrations: o módulo de migração semeado tem os nomes que o código usa', () => {
  const sql = readFileSync(
    join(ROOT, 'prisma/migrations/19_migration_scope_module/migration.sql'),
    'utf8',
  );
  assert.ok(sql.includes(`'${MIGRATION_SCOPE_CATEGORY}'`));
  assert.ok(sql.includes(`'${MIGRATION_SCOPE_ITEMS.technical}'`));
  assert.ok(sql.includes(`'${MIGRATION_SCOPE_ITEMS.delta}'`));
});

test('i18n: toda plataforma de migração tem nome traduzido nos três idiomas', () => {
  for (const lang of LOCALES) {
    const names = (locales[lang].migration as Json).platforms as Json;
    for (const p of MIGRATION_PLATFORMS) {
      const name = names[p.key];
      assert.ok(
        typeof name === 'string' && name.trim() !== '',
        `${lang}: falta migration.platforms.${p.key}`,
      );
    }
  }
});
