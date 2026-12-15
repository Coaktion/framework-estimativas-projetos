/**
 * Gravações de reuniões: link do Google Drive, validação do formulário e o
 * padrão de acesso da área (SC e AE = Só leitura; ADMIN = Total).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanRecordingInput, driveFileIdFrom, drivePreviewUrl } from '../recordings';
import { defaultAccessLevels, getAccessLevel, legacyMatrixFor, defaultSegmentPermissions, normalizeAccessLevels } from '../segments';

const ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz_-123';

test('link do Drive: formatos aceitos', () => {
  assert.equal(driveFileIdFrom(`https://drive.google.com/file/d/${ID}/view?usp=sharing`), ID);
  assert.equal(driveFileIdFrom(`https://drive.google.com/file/d/${ID}/preview`), ID);
  assert.equal(driveFileIdFrom(`https://drive.google.com/open?id=${ID}`), ID);
  assert.equal(driveFileIdFrom(`https://drive.google.com/uc?id=${ID}&export=download`), ID);
  assert.equal(drivePreviewUrl(ID), `https://drive.google.com/file/d/${ID}/preview`);
});

test('link do Drive: recusa outros hosts, http e ids estranhos', () => {
  assert.equal(driveFileIdFrom(`https://evil.com/file/d/${ID}/view`), null);
  assert.equal(driveFileIdFrom(`https://drive.google.com.evil.com/file/d/${ID}/view`), null);
  assert.equal(driveFileIdFrom(`http://drive.google.com/file/d/${ID}/view`), null);
  assert.equal(driveFileIdFrom('https://drive.google.com/file/d/abc/view'), null);
  assert.equal(driveFileIdFrom('javascript:alert(1)'), null);
  assert.equal(driveFileIdFrom(''), null);
});

test('formulário: cliente, produtos e link obrigatórios; descrição opcional', () => {
  const ok = cleanRecordingInput({ clientName: '  Acme  ', products: ['Voice', 'Support', 'Inexistente'], driveUrl: `https://drive.google.com/file/d/${ID}/view` });
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.equal(ok.value.clientName, 'Acme');
    assert.deepEqual(ok.value.products, ['Support', 'Voice']); // ordem da lista oficial, desconhecido sai
    assert.equal(ok.value.description, null);
    assert.equal(ok.value.driveFileId, ID);
  }
  assert.deepEqual(cleanRecordingInput({ clientName: 'A', products: ['Support'], driveUrl: `https://drive.google.com/file/d/${ID}/view` }), { ok: false, error: 'client_required' });
  assert.deepEqual(cleanRecordingInput({ clientName: 'Acme', products: [], driveUrl: `https://drive.google.com/file/d/${ID}/view` }), { ok: false, error: 'products_required' });
  assert.deepEqual(cleanRecordingInput({ clientName: 'Acme', products: ['QA'], driveUrl: 'https://youtube.com/watch?v=x' }), { ok: false, error: 'drive_url_invalid' });
});

test('acesso padrão: SC e AE só leitura, DEV nenhum, ADMIN total', () => {
  const levels = defaultAccessLevels();
  assert.equal(levels.recordings.SC, 'READ');
  assert.equal(levels.recordings.AE, 'READ');
  assert.equal(levels.recordings.DEV, 'NONE');
  assert.equal(getAccessLevel({ role: 'SC' }, 'recordings'), 'READ');
  assert.equal(getAccessLevel({ role: 'PM' }, 'recordings'), 'NONE');
  assert.equal(getAccessLevel({ role: 'ADMIN' }, 'recordings'), 'FULL');
  // matriz salva antes desta área existir (v1 sem `recordings`): cai no padrão
  assert.equal(normalizeAccessLevels({ v: 1, matrix: { scopes: ['SC'] } }).recordings.AE, 'READ');
  // Admin dá Total ao SC: grava e relê como Total
  levels.recordings.SC = 'FULL';
  const saved = { v: 2, levels, matrix: legacyMatrixFor(defaultSegmentPermissions(), levels) };
  assert.equal(normalizeAccessLevels(saved).recordings.SC, 'FULL');
  assert.equal(normalizeAccessLevels(saved).recordings.AE, 'READ');
});
