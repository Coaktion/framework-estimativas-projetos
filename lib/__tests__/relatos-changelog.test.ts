/**
 * Relatos e Changelog: o link da notificação de relato resolvido e o status
 * e a data ao salvar ou publicar uma publicação do changelog.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkDoRelato, notificarRelatoResolvido } from '../notificacoes';
import { changelogSaveStatus, changelogStatusChange } from '../changelog';

const SITE = 'aktienowtc.netlify.app';

test('linkDoRelato: endereço completo do mesmo site vira o caminho', () => {
  assert.equal(linkDoRelato(`https://${SITE}/sc/12?v=3#itens`, SITE), '/sc/12?v=3#itens');
  assert.equal(linkDoRelato(`https://${SITE}`, SITE), '/');
  assert.equal(linkDoRelato(`https://AktieNowTC.netlify.app/admin`, SITE), '/admin');
  assert.equal(linkDoRelato('http://localhost:3000/reports', 'localhost:3000'), '/reports');
});

test('linkDoRelato: outro site, sem host ou endereço estranho ficam sem link', () => {
  assert.equal(linkDoRelato('https://outro.com/sc/12', SITE), null);
  assert.equal(linkDoRelato(`https://${SITE}.outro.com/sc`, SITE), null);
  assert.equal(linkDoRelato(`https://${SITE}/sc`, null), null);
  assert.equal(linkDoRelato('javascript:alert(1)', SITE), null);
  assert.equal(linkDoRelato('não é url', SITE), null);
  assert.equal(linkDoRelato('', SITE), null);
  assert.equal(linkDoRelato(null, SITE), null);
});

test('linkDoRelato: caminho relativo vale como está; "//host" não', () => {
  assert.equal(linkDoRelato('/estudos/4', null), '/estudos/4');
  assert.equal(linkDoRelato('//outro.com/x', SITE), null);
  assert.equal(linkDoRelato('/\\outro.com/x', SITE), null);
});

function dbFalso() {
  const criadas: any[] = [];
  const db: any = { notificacao: { create: async ({ data }: any) => { criadas.push(data); return data; } } };
  return { db, criadas };
}

test('notificarRelatoResolvido: relato com endereço completo leva o link da página', async () => {
  const { db, criadas } = dbFalso();
  const ok = await notificarRelatoResolvido(
    db,
    { id: 7, userId: 3, kind: 'bug', body: 'Botão não salva', pageUrl: `https://${SITE}/sc/12?v=3` },
    9,
    'Corrigido',
    SITE,
  );
  assert.equal(ok, true);
  assert.equal(criadas.length, 1);
  assert.equal(criadas[0].link, '/sc/12?v=3');
  assert.equal(criadas[0].tipo, 'RELATO_RESOLVIDO');
  assert.match(criadas[0].corpo, /Atualização: Corrigido/);
});

test('notificarRelatoResolvido: endereço de outro site não vira link', async () => {
  const { db, criadas } = dbFalso();
  await notificarRelatoResolvido(db, { id: 8, userId: 3, kind: 'suggestion', body: 'x', pageUrl: 'https://outro.com/a' }, 9, null, SITE);
  assert.equal(criadas[0].link, null);
});

test('notificarRelatoResolvido: quem resolveu o próprio relato não é avisado', async () => {
  const { db, criadas } = dbFalso();
  const ok = await notificarRelatoResolvido(db, { id: 9, userId: 3, kind: 'bug', body: 'x', pageUrl: null }, 3, null, SITE);
  assert.equal(ok, false);
  assert.equal(criadas.length, 0);
});

const AGORA = new Date('2026-12-09T12:00:00Z');

test('changelogSaveStatus: publicação nova vira rascunho ou é publicada agora', () => {
  assert.deepEqual(changelogSaveStatus(null, false, 5, AGORA), { ok: true, fields: { status: 'draft' } });
  assert.deepEqual(changelogSaveStatus(null, true, 5, AGORA), { ok: true, fields: { status: 'published', publishedAt: AGORA, publishedBy: 5 } });
});

test('changelogSaveStatus: rascunho continua rascunho ou é publicado agora', () => {
  assert.deepEqual(changelogSaveStatus({ status: 'draft' }, false, 5, AGORA), { ok: true, fields: {} });
  assert.deepEqual(changelogSaveStatus({ status: 'draft' }, true, 5, AGORA), { ok: true, fields: { status: 'published', publishedAt: AGORA, publishedBy: 5 } });
});

test('changelogSaveStatus: publicada não aceita "Salvar rascunho" e mantém a data ao salvar', () => {
  assert.deepEqual(changelogSaveStatus({ status: 'published' }, false, 5, AGORA), { ok: false, error: 'published_no_draft' });
  // Salvar como publicada: só o texto muda (nada de status, publishedAt ou publishedBy).
  assert.deepEqual(changelogSaveStatus({ status: 'published' }, true, 5, AGORA), { ok: true, fields: {} });
});

test('changelogStatusChange: publicar de novo não muda a data; os outros trocam', () => {
  assert.equal(changelogStatusChange('published', 'published', 5, AGORA), null);
  assert.deepEqual(changelogStatusChange('draft', 'published', 5, AGORA), { status: 'published', publishedAt: AGORA, publishedBy: 5 });
  assert.deepEqual(changelogStatusChange('published', 'draft', 5, AGORA), { status: 'draft', publishedAt: null, publishedBy: null });
  assert.deepEqual(changelogStatusChange('draft', 'discarded', 5, AGORA), { status: 'discarded', publishedAt: null, publishedBy: null });
});
