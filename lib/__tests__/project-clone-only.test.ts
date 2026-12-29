/**
 * Estimativas: projeto público "outros só clonam" (lib/project-access.ts).
 * Dono e admin editam; os demais leem (e clonam), mas não salvam versões.
 * Projetos antigos (sem a coluna / othersCanEdit = true) seguem colaborativos.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { canEditProject, canManageProject, canReadProject, projectVisibility } from '../project-access';

const owner = { id: '1' };
const other = { id: '2' };
const admin = { id: '3', isAdmin: true };

const privado = { ownerId: 1, isPrivate: true, othersCanEdit: true };
const colaborativo = { ownerId: 1, isPrivate: false, othersCanEdit: true };
const soClonar = { ownerId: 1, isPrivate: false, othersCanEdit: false };
const antigo = { ownerId: 1, isPrivate: false }; // sem o campo: padrão da coluna

test('público "só clonar": outros leem mas não editam; dono e admin editam', () => {
  assert.equal(canReadProject(soClonar, other), true);
  assert.equal(canEditProject(soClonar, other), false);
  assert.equal(canEditProject(soClonar, owner), true);
  assert.equal(canEditProject(soClonar, admin), true);
  assert.equal(canManageProject(soClonar, other), false);
});

test('público colaborativo e projeto antigo continuam editáveis por todos', () => {
  assert.equal(canEditProject(colaborativo, other), true);
  assert.equal(canEditProject(antigo, other), true);
});

test('privado: só dono e admin, mesmo com othersCanEdit = true', () => {
  assert.equal(canReadProject(privado, other), false);
  assert.equal(canEditProject(privado, other), false);
  assert.equal(canEditProject(privado, owner), true);
  assert.equal(canEditProject(privado, admin), true);
});

test('visibilidade em uma palavra', () => {
  assert.equal(projectVisibility(privado), 'private');
  assert.equal(projectVisibility(colaborativo), 'public');
  assert.equal(projectVisibility(antigo), 'public');
  assert.equal(projectVisibility(soClonar), 'public_clone_only');
  assert.equal(projectVisibility({ isPrivate: true, othersCanEdit: false }), 'private');
});
