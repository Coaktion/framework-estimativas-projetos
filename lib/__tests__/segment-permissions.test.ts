/**
 * Permissões por segmento (lib/segments.ts): padrões iguais às listas fixas de
 * antes, matriz do Admin vindo na sessão, e ADMIN sempre com tudo.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONFIGURABLE_SEGMENTS, DEFAULT_SEGMENT_PERMISSIONS, SEGMENT_PERMISSION_KEYS, canAccessAE, canAccessFolders,
  canAccessScopes, canUseSeTools, canViewExecutiveReport, defaultSegmentPermissions, hasPermission,
  normalizeSegmentPermissions, permissionsForSegment, usesSimplifiedAETable,
} from '../segments';
import { aeReach, canViewAEEstimate } from '../ae-access';

test('padrões: os mesmos acessos das listas fixas de antes', () => {
  assert.equal(canAccessScopes({ role: 'AE' }), false);
  assert.equal(canAccessScopes({ role: 'DEV' }), true);
  assert.equal(canAccessAE({ role: 'IMPL' }), false);
  assert.equal(canAccessAE({ role: 'AE' }), true);
  assert.equal(canAccessFolders({ role: 'AE' }), true);
  assert.equal(canUseSeTools({ role: 'SC' }), true);
  assert.equal(canUseSeTools({ role: 'PM' }), false);
  assert.equal(canViewExecutiveReport({ role: 'SC' }), false);
  assert.equal(usesSimplifiedAETable({ role: 'AE' }), true);
  assert.equal(usesSimplifiedAETable({ role: 'SC' }), false);
  assert.equal(usesSimplifiedAETable(null), false);
  assert.equal(aeReach({ id: 1, role: 'SC' }), 'ae');
  assert.equal(aeReach({ id: 1, role: 'PM' }), 'own');
  assert.equal(canAccessScopes(null), false);
});

test('ADMIN tem sempre todas as permissões, mesmo com a matriz vazia', () => {
  const empty = normalizeSegmentPermissions(Object.fromEntries(SEGMENT_PERMISSION_KEYS.map((k) => [k, []])));
  assert.deepEqual(permissionsForSegment(empty, 'ADMIN'), [...SEGMENT_PERMISSION_KEYS]);
  for (const key of SEGMENT_PERMISSION_KEYS) {
    assert.equal(hasPermission({ role: 'ADMIN', permissions: [] }, key), true);
    assert.equal(hasPermission({ role: 'SC', isAdmin: true, permissions: [] }, key), true);
  }
  assert.equal(usesSimplifiedAETable({ role: 'ADMIN', permissions: [] }), false);
  assert.equal(aeReach({ id: 1, role: 'ADMIN' }), 'all');
});

test('a matriz salva some com ADMIN e ignora o que não conhece', () => {
  const matrix = normalizeSegmentPermissions({ v: 1, matrix: { scopes: ['ADMIN', 'ae', 'XYZ'], unknown: ['SC'] } });
  assert.deepEqual(matrix.scopes, ['AE']);
  assert.ok(!('unknown' in matrix));
  // O que falta fica com o padrão.
  assert.deepEqual(matrix.ae, [...DEFAULT_SEGMENT_PERMISSIONS.ae]);
  assert.deepEqual(normalizeSegmentPermissions(null), defaultSegmentPermissions());
  for (const list of Object.values(normalizeSegmentPermissions(null))) {
    assert.ok(list.every((s) => CONFIGURABLE_SEGMENTS.includes(s as any)));
  }
});

test('permissões da sessão mandam no lugar do padrão do segmento', () => {
  const matrix = normalizeSegmentPermissions({ scopes: ['AE'], seTools: [], executiveReport: ['SC'] });
  const ae = { role: 'AE', permissions: permissionsForSegment(matrix, 'AE') };
  const sc = { role: 'SC', permissions: permissionsForSegment(matrix, 'SC') };
  assert.equal(canAccessScopes(ae), true);
  assert.equal(canUseSeTools(sc), false);
  assert.equal(canViewExecutiveReport(sc), true);
});

test('alcance na Calculadora: "todas" não abre as excluídas para quem não é ADMIN', () => {
  const matrix = normalizeSegmentPermissions({ aeViewAll: ['PM'] });
  const pm = { id: 7, role: 'PM', permissions: permissionsForSegment(matrix, 'PM') };
  assert.equal(aeReach(pm), 'all');
  assert.equal(canViewAEEstimate(pm, { createdBy: 1 }), true);
  assert.equal(canViewAEEstimate(pm, { createdBy: 1, deletedAt: new Date() }), false);
  assert.equal(canViewAEEstimate({ id: 9, role: 'ADMIN' }, { createdBy: 1, deletedAt: new Date() }), true);
  // SC vê as dos AEs, não as dos demais.
  const sc = { id: 3, role: 'SC' };
  assert.equal(canViewAEEstimate(sc, { createdBy: 1 }, 'AE'), true);
  assert.equal(canViewAEEstimate(sc, { createdBy: 1 }, 'PM'), false);
});
