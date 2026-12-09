/**
 * Changelog: datas por item, importação dos rascunhos do código (publicados ou
 * não) e a integridade das publicações escritas em lib/changelog-drafts.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntryData, normalizeItemDate, planCodeDraftImport, type CodeChangelogDraft } from '../changelog';
import { CODE_CHANGELOG_DRAFTS, CODE_CHANGELOG_SUPERSEDED } from '../changelog-drafts';
import { FEATURE_KEYS } from '../tool-features';

const txt = (s: string) => ({ pt: s, en: s, es: s });
const rascunho = (key: string, publishedAt?: string): CodeChangelogDraft => ({
  key, publishedAt, release: '', title: txt(key), summary: txt(''), items: [{ kind: 'new', feature: 'website', text: txt('x'), date: '2026-12-01' }],
});

test('normalizeItemDate: só AAAA-MM-DD de verdade', () => {
  assert.equal(normalizeItemDate('2026-12-09'), '2026-12-09');
  assert.equal(normalizeItemDate(' 2026-11-18 '), '2026-11-18');
  assert.equal(normalizeItemDate('2026-02-30'), undefined);
  assert.equal(normalizeItemDate('09/12/2026'), undefined);
  assert.equal(normalizeItemDate(''), undefined);
  assert.equal(normalizeItemDate(undefined), undefined);
});

test('normalizeEntryData guarda a data válida do item e descarta a inválida', () => {
  const d = normalizeEntryData({ items: [
    { kind: 'new', feature: 'estimates', text: txt('a'), date: '2026-12-01' },
    { kind: 'new', feature: 'estimates', text: txt('b'), date: 'ontem' },
  ] });
  assert.equal(d.items[0].date, '2026-12-01');
  assert.equal('date' in d.items[1], false);
});

test('planCodeDraftImport: rascunho só para SE/admin; publicado para todos, com a data', () => {
  const drafts = [rascunho('a'), rascunho('b', '2026-12-09')];
  const leitor = planCodeDraftImport(drafts, [], false);
  assert.deepEqual(leitor.create.map((c) => [c.key, c.status]), [['b', 'published']]);
  assert.equal(leitor.create[0].publishedAt?.toISOString(), '2026-12-09T12:00:00.000Z');
  const editor = planCodeDraftImport(drafts, [], true);
  assert.deepEqual(editor.create.map((c) => [c.key, c.status]), [['a', 'draft'], ['b', 'published']]);
  assert.equal(editor.create[0].publishedAt, null);
});

test('planCodeDraftImport: o que já está no banco não entra de novo', () => {
  const plan = planCodeDraftImport([rascunho('a'), rascunho('b', '2026-12-09')], ['a', 'b', null], true);
  assert.equal(plan.create.length, 0);
});

test('planCodeDraftImport: substituídos vão para descarte, nunca uma chave ativa', () => {
  const plan = planCodeDraftImport([rascunho('novo', '2026-12-09')], ['velho'], true, ['velho', 'novo']);
  assert.deepEqual(plan.supersede, ['velho']);
});

test('changelog-drafts: chaves únicas, substituídos fora da lista ativa', () => {
  const keys = CODE_CHANGELOG_DRAFTS.map((d) => d.key);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of CODE_CHANGELOG_SUPERSEDED) assert.ok(!keys.includes(k), k);
});

test('changelog-drafts: master de 18/11 a 09/12 publicado, com datas, três idiomas e ferramentas válidas', () => {
  const master = CODE_CHANGELOG_DRAFTS.find((d) => d.key === '2026-12-09-master-desde-18-11');
  assert.ok(master);
  assert.equal(normalizeItemDate(master.publishedAt), '2026-12-09');
  for (const lang of ['pt', 'en', 'es'] as const) {
    assert.ok(master.title[lang].trim(), `título ${lang}`);
    assert.ok(master.summary[lang].trim(), `resumo ${lang}`);
  }
  const norm = normalizeEntryData(master);
  assert.equal(norm.items.length, master.items.length, 'nenhum item cai na normalização');
  let anterior = '9999-12-31';
  for (const it of master.items) {
    const dia = normalizeItemDate(it.date);
    assert.ok(dia, `data do item: ${it.text.pt.slice(0, 40)}`);
    assert.ok(dia! >= '2026-11-18' && dia! <= '2026-12-09', `data fora do período: ${dia}`);
    assert.ok(dia! <= anterior, 'itens do mais recente para o mais antigo');
    anterior = dia!;
    assert.ok(FEATURE_KEYS.includes(it.feature), `ferramenta: ${it.feature}`);
    for (const lang of ['pt', 'en', 'es'] as const) assert.ok(it.text[lang].trim(), `${lang}: ${it.text.pt.slice(0, 40)}`);
  }
});
