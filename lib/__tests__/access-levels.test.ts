/**
 * Níveis de acesso por área (NONE | READ | FULL) — lib/segments.ts.
 * Compatibilidade com a matriz antiga (marcado = FULL, desmarcado = NONE),
 * formato antigo gravado junto (READ = sem acesso para quem lê o antigo) e o
 * helper único getAccessLevel/canReadArea/canWriteArea.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCESS_AREAS, accessLevelsForSegment, canAccessScopes, canReadArea, canWriteArea,
  defaultAccessLevels, defaultSegmentPermissions, getAccessLevel, hasPermission, legacyMatrixFor,
  normalizeAccessLevels, normalizeSegmentPermissions,
} from '../segments';

test('matriz antiga (v1): marcado vira FULL e desmarcado vira NONE', () => {
  const v1 = { v: 1, matrix: { ...defaultSegmentPermissions(), scopes: ['SC', 'DEV'] } };
  const levels = normalizeAccessLevels(v1);
  assert.equal(levels.scopes.SC, 'FULL');
  assert.equal(levels.scopes.DEV, 'FULL');
  assert.equal(levels.scopes.PM, 'NONE');
  assert.equal(levels.scopes.AE, 'NONE');
});

test('nunca salva: os padrões viram FULL/NONE', () => {
  const levels = normalizeAccessLevels(null);
  assert.deepEqual(levels, defaultAccessLevels());
  assert.equal(levels.ae.AE, 'FULL');
  assert.equal(levels.ae.IMPL, 'NONE');
});

test('v2: os níveis gravados valem; valor inválido cai no formato antigo', () => {
  const raw = { v: 2, matrix: defaultSegmentPermissions(), levels: { scopes: { SC: 'READ', PM: 'lixo', DEV: 'none' } } };
  const levels = normalizeAccessLevels(raw);
  assert.equal(levels.scopes.SC, 'READ');
  assert.equal(levels.scopes.PM, 'FULL'); // inválido → padrão (PM tem Estimativas)
  assert.equal(levels.scopes.DEV, 'NONE'); // minúsculo é aceito
});

test('formato antigo gravado junto: área marcada só onde é FULL (READ = sem acesso)', () => {
  const levels = defaultAccessLevels();
  levels.scopes.SC = 'READ';
  levels.scopes.DEV = 'FULL';
  levels.scopes.PM = 'NONE';
  const legacy = legacyMatrixFor(defaultSegmentPermissions(), levels);
  assert.equal(legacy.scopes.includes('SC'), false);
  assert.equal(legacy.scopes.includes('DEV'), true);
  assert.equal(legacy.scopes.includes('PM'), false);
  // capacidades não mudam
  assert.deepEqual(legacy.seTools, defaultSegmentPermissions().seTools);
  // e quem lê só o antigo (main) enxerga isso
  assert.equal(normalizeSegmentPermissions({ v: 2, matrix: legacy, levels }).scopes.includes('SC'), false);
});

test('getAccessLevel: ADMIN é sempre FULL; sessão com níveis manda', () => {
  for (const area of ACCESS_AREAS) {
    assert.equal(getAccessLevel({ role: 'ADMIN', accessLevels: { [area]: 'NONE' } }, area), 'FULL');
    assert.equal(getAccessLevel({ role: 'SC', isAdmin: true }, area), 'FULL');
  }
  const user = { role: 'SC', accessLevels: { scopes: 'READ' as const, ae: 'NONE' as const } };
  assert.equal(getAccessLevel(user, 'scopes'), 'READ');
  assert.equal(canReadArea(user, 'scopes'), true);
  assert.equal(canWriteArea(user, 'scopes'), false);
  assert.equal(canAccessScopes(user), true); // a área aparece
  assert.equal(hasPermission(user, 'ae'), false);
  assert.equal(getAccessLevel(null, 'scopes'), 'NONE');
});

test('getAccessLevel sem níveis: cai nas permissões da sessão ou no padrão (marcado = FULL)', () => {
  assert.equal(getAccessLevel({ role: 'PM', permissions: ['scopes'] }, 'scopes'), 'FULL');
  assert.equal(getAccessLevel({ role: 'PM', permissions: [] }, 'scopes'), 'NONE');
  assert.equal(getAccessLevel({ role: 'AE' }, 'scopes'), 'NONE');
  assert.equal(getAccessLevel({ role: 'DEV' }, 'scopes'), 'FULL');
});

test('accessLevelsForSegment: um nível por área, ADMIN tudo FULL', () => {
  const levels = defaultAccessLevels();
  levels.booking.SC = 'READ';
  const sc = accessLevelsForSegment(levels, 'SC');
  assert.equal(sc.booking, 'READ');
  assert.equal(Object.keys(sc).length, ACCESS_AREAS.length);
  const admin = accessLevelsForSegment(levels, 'ADMIN');
  assert.ok(ACCESS_AREAS.every((a) => admin[a] === 'FULL'));
});
