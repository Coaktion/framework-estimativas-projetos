/**
 * ZD Auto Config: biblioteca de demos padrão (library/ + manifest.json),
 * sufixo de idioma entre demos do mesmo segmento, tokens de status em
 * português e checagem de coexistência (abortar / criar só o que falta).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { aplicarCodigo, aplicarRenomeacao, porSegmento, tipoDemo } from '../zdcfg/biblioteca';
import { casaCodigo } from '../zdcfg/excluir';
import { optionTag } from '../zdcfg/blueprint';
import { PASTA_BIBLIOTECA, atualizarManifest, caminhoDemo, carregarBiblioteca } from '../zdcfg/biblioteca-fs';
import { planilhaParaBlueprint } from '../zdcfg/planilha';
import { lerXlsx } from '../zdcfg/xlsx';
import { executar } from '../zdcfg/executor';
import { executarPasso, tokenPrioridade, tokenStatus } from '../zdcfg/passos';
import { baseDe } from '../zdcfg/plano';
import { ZendeskClient } from '../zdcfg/zendesk';
import { aplicarSelecao } from '../zdcfg/selecao';
import type { Blueprint } from '../zdcfg/blueprint';
import { type Estado, ZendeskFake } from './fixtures/zendesk-fake';

const lerDemo = (id: string, idioma: string) => {
  const est = carregarBiblioteca();
  const d = est.demos.find((x) => x.id === id && x.idioma === idioma)!;
  const bp = planilhaParaBlueprint(lerXlsx(new Uint8Array(readFileSync(caminhoDemo(PASTA_BIBLIOTECA, d)!))));
  return { d, bp: aplicarRenomeacao(bp, d.renomear) };
};

/** Cópia temporária de parte da biblioteca, para estragar à vontade. */
function copiaParcial(arquivos: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'zdlib-'));
  const man = JSON.parse(readFileSync(join(PASTA_BIBLIOTECA, 'manifest.json'), 'utf8'));
  man.demos = man.demos.filter((e: any) => arquivos.includes(e.arquivo));
  for (const a of arquivos) copyFileSync(join(PASTA_BIBLIOTECA, a), join(dir, a));
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man));
  return { dir, man };
}

test('biblioteca do repositório: 54 planilhas válidas, 18 segmentos, emojis com U+FE0F intactos', () => {
  const logs: string[] = [];
  const est = carregarBiblioteca(PASTA_BIBLIOTECA, (m) => logs.push(m));
  assert.equal(est.versao, 'v5');
  assert.deepEqual(est.invalidas, [], logs.join('\n'));
  assert.deepEqual(est.orfaos, []);
  assert.equal(est.demos.length, 54);
  const segs = porSegmento(est.demos);
  assert.equal(segs.length, 18);
  assert.ok(segs.every((s) => s.idiomas.length === 3));
  for (const [id, cp] of [['103', 0x1f6e1], ['108', 0x2708], ['114', 0x1f3db]] as const) {
    const s = segs.find((x) => x.id === id)!;
    assert.deepEqual(Array.from(s.emoji).map((ch) => ch.codePointAt(0)), [cp, 0xfe0f], `emoji do ${id}`);
  }
  assert.ok(est.demos.every((d) => /^[0-9a-f]{64}$/.test(d.sha256)));
});

test('entradas inválidas ficam fora do seletor com o motivo; órfãos e NFD', () => {
  const arqs = ['109 - Demo Logística - pt-br.xlsx', '109 - Demo Logística - es.xlsx', '114 - Demo Setor Público - en-us.xlsx'];
  const { dir, man } = copiaParcial(arqs);
  try {
    // sha256 alterado
    man.demos.find((e: any) => e.idioma === 'es').sha256 = '0'.repeat(64);
    // identificador do manifest errado (sem o U+FE0F)
    man.demos.find((e: any) => e.id === '114').emoji = '🏛';
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man));
    // nome de arquivo decomposto (NFD), como chega do macOS
    renameSync(join(dir, arqs[0]), join(dir, arqs[0].normalize('NFD')));
    // órfão
    copyFileSync(join(PASTA_BIBLIOTECA, '101 - Demo Varejo - es.xlsx'), join(dir, 'sobrando.xlsx'));
    const logs: string[] = [];
    const est = carregarBiblioteca(dir, (m) => logs.push(m));
    assert.deepEqual(est.demos.map((d) => `${d.id} ${d.idioma}`), ['109 pt-br']);
    assert.equal(est.invalidas.length, 2);
    assert.match(est.invalidas.find((x) => x.idioma === 'es')!.motivo, /sha256 não confere/);
    assert.match(est.invalidas.find((x) => x.id === '114')!.motivo, /identificador/);
    assert.deepEqual(est.orfaos, ['sobrando.xlsx']);
    assert.ok(logs.some((l) => l.includes('órfão')));
    // arquivo ausente
    rmSync(join(dir, arqs[2]));
    assert.match(carregarBiblioteca(dir).invalidas.find((x) => x.id === '114')!.motivo, /não encontrado/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('template_version não suportado deixa tudo fora; --update-manifest recalcula o sha256', () => {
  const { dir, man } = copiaParcial(['109 - Demo Logística - es.xlsx']);
  try {
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ ...man, template_version: 'v4' }));
    const est = carregarBiblioteca(dir);
    assert.equal(est.demos.length, 0);
    assert.match(est.invalidas[0].motivo, /não suportado/);
    // planilha trocada: sha antigo não confere; o comando de atualização resolve sem mudar código
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man));
    copyFileSync(join(PASTA_BIBLIOTECA, '109 - Demo Logística - pt-br.xlsx'), join(dir, '109 - Demo Logística - es.xlsx'));
    assert.equal(carregarBiblioteca(dir).demos.length, 0);
    assert.deepEqual(atualizarManifest(dir, '2026-12-09'), ['109 - Demo Logística - es.xlsx']);
    const novo = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    assert.equal(novo.demos[0].atualizado_em, '2026-12-09');
    // agora o sha confere, mas a planilha é a pt-br: o idioma/tag_prefix não batem
    assert.match(carregarBiblioteca(dir).invalidas[0].motivo, /tag_prefix|idioma/);
    assert.ok(readdirSync(dir).length >= 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('mesmo segmento em dois idiomas: marca e grupos repetidos ganham o sufixo do idioma', () => {
  const pt = lerDemo('103', 'pt-br').bp;
  const { d, bp: es } = lerDemo('103', 'es');
  assert.equal(pt.marca!.nome, 'Demo Seguros');
  assert.equal(es.marca!.nome, 'Demo Seguros (es)');
  assert.equal(es.cliente, 'Demo Seguros (es)');
  assert.equal(es.identificador, pt.identificador);
  assert.notEqual(es.tag_prefix, pt.tag_prefix);
  // nenhum nome de grupo/campo/macro/view de caso de uso igual entre as duas versões
  for (const f of [(b: Blueprint) => b.grupos.map((g) => g.nome), (b: Blueprint) => b.campos_ticket.map((x) => x.nome),
    (b: Blueprint) => b.macros.map((m) => m.nome), (b: Blueprint) => b.views_caso_uso.map((v) => v.nome)]) {
    const a = new Set(f(pt));
    assert.deepEqual(f(es).filter((n) => a.has(n)), []);
  }
  // macros apontam para os grupos já renomeados
  const grupos = new Set(es.grupos.map((g) => g.nome));
  assert.ok(es.macros.every((m) => !m.grupo_destino || grupos.has(m.grupo_destino)));
  assert.ok(Object.keys(d.renomear.grupos).length + (d.renomear.marca ? 1 : 0) >= 1);
});

test('status e prioridade em português viram valores da API em qualquer idioma', async () => {
  assert.equal(tokenStatus('em espera'), 'hold');
  assert.equal(tokenStatus('Pendente'), 'pending');
  assert.equal(tokenStatus('resolvido'), 'solved');
  assert.equal(tokenStatus('aberto'), 'open');
  assert.equal(tokenPrioridade('urgente'), 'urgent');
  assert.equal(tokenPrioridade('alta'), 'high');
  for (const [id, idi] of [['109', 'es'], ['114', 'en-us']]) {
    const { bp } = lerDemo(id, idi);
    const base = baseDe(bp);
    const c = new ZendeskClient({ auth: 'token', subdomain: 'x', email: 'e', token: 't' }, true);
    const posts: any[] = [];
    c.post = async (path: string, body: any) => { posts.push(body); return { id: 1 }; };
    const ctx = { fakeId: 1, brandId: 1, guideSub: null, groups: Object.fromEntries(bp.grupos.map((g, i) => [g.nome, i + 1])),
      fields: {}, fieldOptions: {}, formId: null, categoryIds: {}, sections: {} };
    for (const macro of bp.macros) await executarPasso({ tipo: 'macro', macro }, base, ctx, c, '');
    const acoes = posts.flatMap((p) => p.macro.actions);
    const st = new Set(acoes.filter((a: any) => a.field === 'status').map((a: any) => a.value));
    const pr = new Set(acoes.filter((a: any) => a.field === 'priority').map((a: any) => a.value));
    assert.ok(Array.from(st).every((v) => ['open', 'pending', 'hold', 'solved'].includes(v)), `${id} ${idi}: ${Array.from(st)}`);
    assert.ok(Array.from(pr).every((v) => ['low', 'normal', 'high', 'urgent'].includes(v)), `${id} ${idi}: ${Array.from(pr)}`);
    assert.ok(st.has('hold') && st.has('pending'));
  }
});

// ---------------------------------------------------------------- coexistência
function estadoVazio(): Estado {
  return {
    me: { id: 1, role: 'admin' }, brands: [], ticket_forms: [], ticket_fields: [], groups: [], triggers: [],
    trigger_categories: [], macros: [], views: [], group_sla_policies: [], schedules: [], installations: [],
    tickets_por_grupo: {}, locales: ['pt-br'],
  };
}

async function provisionar(bp: Blueprint, fake: ZendeskFake, escolha: 'abortar' | 'faltantes', aplicar = true) {
  const sel = aplicarSelecao(bp, { guide: false, guide_theme: false, memberships: false } as any);
  const base = baseDe(sel);
  const logs: string[] = [];
  const decisoes: string[] = [];
  const r = await executar({
    bp: sel, aplicar, forcar: false, temaArquivo: null,
    origem: { tipo: 'library', id: '103', idioma: sel.idioma, sha256: 'abc' },
    log: (m) => logs.push(m),
    cancelado: () => false,
    aguardarHelpCenter: async () => {},
    chamarRollback: async () => ({ logs: [], resultados: [] }),
    decidirCoexistencia: async (co) => { decisoes.push(`coexistencia:${co.linhas.join('|')}`); return escolha; },
    decidirLocale: async (l) => { decisoes.push(`locale:${l.idioma}`); return 'pular'; },
    chamar: async (passo, ctx) => {
      const c = new ZendeskClient({ auth: 'token', subdomain: 'acme', email: 'e', token: 't' }, !aplicar, ctx.fakeId, ctx.guideSub || undefined);
      try { return { ok: true, ...(await executarPasso(passo, base, ctx, c, '')) }; } catch (e) { return { ok: false, erro: String((e as Error).message) }; }
    },
  });
  return { r, logs, decisoes };
}

test('coexistência: demo já existente -> dry-run avisa; abortar não escreve nada', async () => {
  const { bp } = lerDemo('103', 'pt-br');
  const e = estadoVazio();
  e.brands.push({ id: 700, name: `${bp.identificador} ${bp.marca!.nome}`, subdomain: 'zddemo103382', active: true });
  e.groups.push({ id: 701, name: `${bp.identificador} ${bp.grupos[0].nome}` });
  const fake = new ZendeskFake(e, 100).instalar();
  try {
    const seco = await provisionar(bp, fake, 'abortar', false);
    assert.equal(seco.r.status, 'abortado');
    assert.ok(seco.logs.some((l) => l.startsWith('ATENÇÃO: esta demo (seguros_pt) já existe')));
    assert.ok(seco.logs.some((l) => l.startsWith('origem: library 103 pt-br')));
    assert.match(seco.decisoes[0], /marca: .*\(700\)\|grupos: 1 de 6/);
    const real = await provisionar(bp, fake, 'abortar');
    assert.equal(real.r.status, 'abortado');
    assert.deepEqual(fake.escritas, []);
  } finally { fake.desinstalar(); }
});

test('coexistência: "criar só o que falta" reaproveita marca, grupos e campos existentes', async () => {
  const { bp } = lerDemo('103', 'pt-br');
  const e = estadoVazio();
  const disp = (n: string) => `${bp.identificador} ${n}`;
  e.brands.push({ id: 700, name: disp(bp.marca!.nome), subdomain: 'zddemo103382', active: true });
  e.groups.push({ id: 701, name: disp(bp.grupos[0].nome) }, { id: 702, name: disp(bp.grupos[1].nome) });
  const f0 = bp.campos_ticket.find((f) => f.tipo === 'dropdown')!;
  e.ticket_fields.push({ id: 800, title: disp(f0.nome), custom_field_options: f0.opcoes.map((o, i) => ({ id: i, name: o.label, value: `x_${i}` })) });
  e.macros.push({ id: 900, title: disp(bp.macros[0].nome) });
  const fake = new ZendeskFake(e, 100).instalar();
  try {
    const { r, logs } = await provisionar(bp, fake, 'faltantes');
    assert.equal(r.status, 'ok', logs.join('\n'));
    const postsEm = (p: string) => fake.posts.filter((x) => x.path === p);
    assert.equal(postsEm('/brands.json').length, 0);
    assert.equal(postsEm('/groups.json').length, bp.grupos.length - 2);
    assert.equal(postsEm('/ticket_fields.json').length, bp.campos_ticket.length - 1);
    assert.equal(postsEm('/macros.json').length, bp.macros.length - 1);
    // campo reaproveitado: as condicionais usam o value da opção que já existe
    const form = postsEm('/ticket_forms.json')[0].body.ticket_form;
    assert.ok(form.ticket_field_ids.includes(800));
    assert.deepEqual(form.restricted_brand_ids, [700]);
    // gatilhos com a marca reaproveitada
    const trg = postsEm('/triggers.json').map((p) => p.body.trigger);
    assert.equal(trg.length, 4);
    assert.ok(trg.every((t) => t.conditions.all.some((c: any) => c.field === 'brand_id' && c.value === '700')));
    assert.ok(logs.some((l) => l.includes('já existe (700); reaproveitada')));
  } finally { fake.desinstalar(); }
});

test('idioma não ativo no Help Center: dry-run avisa e oferece pular', async () => {
  const { bp } = lerDemo('109', 'es');
  const e = estadoVazio();
  e.locales = ['pt-br', 'en-us'];
  const fake = new ZendeskFake(e, 100).instalar();
  try {
    const base = baseDe(bp);
    const logs: string[] = [];
    const decisoes: string[] = [];
    const r = await executar({
      bp, aplicar: false, forcar: false, temaArquivo: 'tema_hc_es.zip',
      log: (m) => logs.push(m), cancelado: () => false, aguardarHelpCenter: async () => {},
      chamarRollback: async () => ({ logs: [], resultados: [] }),
      decidirLocale: async (l) => { decisoes.push(l.idioma); return 'pular'; },
      chamar: async (passo, ctx) => {
        const c = new ZendeskClient({ auth: 'token', subdomain: 'acme', email: 'e', token: 't' }, true, ctx.fakeId);
        return { ok: true, ...(await executarPasso(passo, base, ctx, c, '')) };
      },
    });
    assert.equal(r.status, 'ok');
    assert.deepEqual(decisoes, ['es']);
    assert.ok(logs.some((l) => l.includes("o idioma 'es' não está ativo")));
    assert.ok(!logs.some((l) => l.startsWith('seção:')));
    assert.deepEqual(fake.escritas, []);
  } finally { fake.desinstalar(); }
});

test('código escolhido por quem executa: identificador, subdomínio e tag_prefix', () => {
  const { bp } = lerDemo('114', 'en-us');
  // código sugerido: nada muda
  assert.deepEqual(aplicarCodigo(bp, '114', 114), bp);
  const b = aplicarCodigo(bp, '114', 7);
  assert.equal(b.identificador, '7🏛️');
  assert.deepEqual(Array.from(b.identificador).map((c) => c.codePointAt(0)), [0x37, 0x1f3db, 0xfe0f]);
  assert.equal(b.marca!.subdominio, bp.marca!.subdominio.replace(/^zddemo114/, 'zddemo7'));
  assert.equal(b.tag_prefix, 'publico7_en');
  const f = b.campos_ticket.find((x) => x.opcoes.length)!;
  assert.ok(optionTag(b, f.chave_ref, f.opcoes[0]).startsWith('publico7_en_'));
  // a exclusão por código acha a demo pelo número novo, e não pelo sugerido
  assert.ok(casaCodigo(`${b.identificador} ${b.grupos[0].nome}`, 7));
  assert.ok(!casaCodigo(`${b.identificador} ${b.grupos[0].nome}`, 114));
  // o original não é alterado
  assert.equal(bp.identificador, '114🏛️');
});

// ---------------------------------------------------------------- demos internas (116 a 118)

test('biblioteca: 54 planilhas, 18 segmentos; 116 a 118 são internas, as demais externas', () => {
  const est = carregarBiblioteca();
  assert.deepEqual(est.invalidas, []);
  assert.equal(est.demos.length, 54);
  const segs = porSegmento(est.demos);
  assert.equal(segs.length, 18);
  assert.deepEqual(segs.filter((s) => s.tipo === 'interna').map((s) => s.id), ['116', '117', '118']);
  assert.equal(segs.filter((s) => s.tipo === 'externa').length, 15);
  // emojis das internas sem o U+FE0F
  for (const s of segs.filter((x) => x.tipo === 'interna')) assert.equal(Array.from(s.emoji).length, 1, s.id);
});

test('campo tipo: ausente = externa (manifest antigo); valor desconhecido fica fora do seletor', () => {
  assert.equal(tipoDemo(undefined), 'externa');
  assert.equal(tipoDemo('interna'), 'interna');
  assert.equal(tipoDemo('Interna'), null);
  const arqs = ['116 - Demo ITSM - pt-br.xlsx', '117 - Demo RH - es.xlsx'];
  const { dir, man } = copiaParcial(arqs);
  try {
    for (const e of man.demos) delete e.tipo;
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man));
    let est = carregarBiblioteca(dir);
    assert.equal(est.demos.length, 2);
    assert.ok(est.demos.every((d) => d.tipo === 'externa'));
    man.demos[1].tipo = 'colaborador';
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man));
    est = carregarBiblioteca(dir);
    assert.equal(est.demos.length, 1);
    assert.match(est.invalidas[0].motivo, /tipo "colaborador" inválido/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('117 es: marca "Demo RR. HH." com o nome exato e subdomínio válido; 116 pt-br e es sem conflito', () => {
  const rh = lerDemo('117', 'es').bp;
  assert.equal(rh.marca!.nome, 'Demo RR. HH.');
  assert.match(rh.marca!.subdominio, /^[a-z0-9-]+$/);
  const pt = lerDemo('116', 'pt-br').bp;
  const es = lerDemo('116', 'es').bp;
  assert.equal(pt.marca!.nome, 'Demo TI');
  assert.equal(es.marca!.nome, 'Demo TI (es)');
  assert.notEqual(pt.tag_prefix, es.tag_prefix);
  assert.notEqual(pt.marca!.subdominio, es.marca!.subdominio);
});

test('demo interna: artigos só para usuários conectados, com aviso no dry-run', async () => {
  const { bp } = lerDemo('116', 'pt-br');
  assert.ok(bp.guide_artigos.length >= 9);
  assert.ok(bp.guide_artigos.every((a) => a.acesso === 'logado'));
  const sel = aplicarSelecao(bp, { guide_theme: false, memberships: false } as any);
  const base = baseDe(sel);
  const rodar = async (aplicar: boolean) => {
    const logs: string[] = [];
    const r = await executar({
      bp: sel, aplicar, forcar: false, temaArquivo: null,
      origem: { tipo: 'library', id: '116', idioma: 'pt-br', sha256: 'abc' },
      log: (m) => logs.push(m), cancelado: () => false,
      aguardarHelpCenter: async () => {}, chamarRollback: async () => ({ logs: [], resultados: [] }),
      decidirCoexistencia: async () => 'abortar', decidirLocale: async () => 'pular',
      chamar: async (passo, ctx) => {
        const c = new ZendeskClient({ auth: 'token', subdomain: 'acme', email: 'e', token: 't' }, !aplicar, ctx.fakeId, ctx.guideSub || undefined);
        try { return { ok: true, ...(await executarPasso(passo, base, ctx, c, '')) }; } catch (e) { return { ok: false, erro: String((e as Error).message) }; }
      },
    });
    return { r, logs };
  };
  const fake = new ZendeskFake(estadoVazio(), 100).instalar();
  try {
    const seco = await rodar(false);
    assert.ok(seco.logs.some((l) => /artigo\(s\) desta demo são visíveis só para usuários logados.*usuário final/.test(l)), seco.logs.join('\n'));
    const real = await rodar(true);
    assert.notEqual(real.r.status, 'abortado', real.logs.join('\n'));
    const artigos = fake.posts.filter((p) => p.path.endsWith('/articles.json')).map((p) => p.body.article);
    const doCliente = artigos.filter((a) => sel.guide_artigos.some((g) => g.titulo === a.title));
    assert.equal(doCliente.length, sel.guide_artigos.length, real.logs.join('\n'));
    assert.ok(doCliente.every((a) => a.user_segment_id === 360));
  } finally { fake.desinstalar(); }
});

// ---------------------------------------------------------------- views de caso de uso só para os grupos da demo

async function rodarDemo(bp: Blueprint, aplicar: boolean, sel: Record<string, boolean> = {}) {
  const b = aplicarSelecao(bp, { guide: false, guide_theme: false, memberships: false, ...sel } as any);
  const base = baseDe(b);
  const logs: string[] = [];
  const r = await executar({
    bp: b, aplicar, forcar: false, temaArquivo: null,
    origem: { tipo: 'library', id: '116', idioma: b.idioma, sha256: 'abc' },
    log: (m) => logs.push(m), cancelado: () => false,
    aguardarHelpCenter: async () => {}, chamarRollback: async () => ({ logs: [], resultados: [] }),
    decidirCoexistencia: async () => 'abortar', decidirLocale: async () => 'pular',
    chamar: async (passo, ctx) => {
      const c = new ZendeskClient({ auth: 'token', subdomain: 'acme', email: 'e', token: 't' }, !aplicar, ctx.fakeId, ctx.guideSub || undefined);
      try { return { ok: true, ...(await executarPasso(passo, base, ctx, c, '')) }; } catch (e) { return { ok: false, erro: String((e as Error).message) }; }
    },
  });
  return { r, logs };
}

const viewsCasoUso = (fake: ZendeskFake, bp: Blueprint) => fake.posts
  .filter((p) => p.path === '/views.json' && bp.views_caso_uso.some((v) => p.body.view.title === `${bp.identificador} ${v.nome}`))
  .map((p) => p.body.view);

test('views de caso de uso: visíveis só para os grupos criados na execução; simulação lista os grupos', async () => {
  const { bp } = lerDemo('116', 'pt-br');
  const fake = new ZendeskFake(estadoVazio(), 100).instalar();
  try {
    const seco = await rodarDemo(bp, false);
    const linhas = seco.logs.filter((l) => l.startsWith('view de caso de uso: '));
    assert.equal(linhas.length, bp.views_caso_uso.length, seco.logs.join('\n'));
    const todos = bp.grupos.map((g) => `${bp.identificador} ${g.nome}`).join(', ');
    assert.ok(linhas.every((l) => l.includes(`visível para: ${todos}]`)), linhas.join('\n'));

    const real = await rodarDemo(bp, true, { views: true });
    assert.equal(real.r.status, 'ok');
    const gids = fake.posts.filter((p) => p.path === '/groups.json').map((p) => p.body.group.name)
      .map((n) => fake.estado.groups.find((g: any) => g.name === n)!.id);
    const vs = viewsCasoUso(fake, bp);
    assert.equal(vs.length, bp.views_caso_uso.length);
    assert.ok(vs.every((v) => v.restriction?.type === 'Group' && JSON.stringify(v.restriction.ids) === JSON.stringify(gids)));
    // as 17 views padrão continuam sem restrição de grupo
    const padrao = fake.posts.filter((p) => p.path === '/views.json').map((p) => p.body.view).filter((v) => !vs.includes(v));
    assert.ok(padrao.length > 0 && padrao.every((v) => v.restriction === undefined));
  } finally { fake.desinstalar(); }
});

test('views de caso de uso: grupo que falhou fica de fora com aviso; sem grupos, a view não é criada', async () => {
  const { bp } = lerDemo('116', 'pt-br');
  let fake = new ZendeskFake(estadoVazio(), 100).instalar();
  try {
    fake.falharApos['POST /groups.json'] = 2;
    const real = await rodarDemo(bp, true);
    assert.ok(real.logs.some((l) => l.startsWith(`ETAPA 'groups' FALHOU`)));
    assert.ok(real.logs.some((l) => /^ATENÇÃO: view .* restrita a 2 de 6 grupos da demo/.test(l)), real.logs.join('\n'));
    const vs = viewsCasoUso(fake, bp);
    assert.ok(vs.length > 0 && vs.every((v) => v.restriction.ids.length === 2));
  } finally { fake.desinstalar(); }

  fake = new ZendeskFake(estadoVazio(), 100).instalar();
  try {
    const sem = await rodarDemo(bp, true, { grupos: false });
    assert.equal(sem.logs.filter((l) => l === 'Views de caso de uso não criadas: nenhum grupo da demo disponível para restringir a visibilidade.').length, 1);
    assert.deepEqual(viewsCasoUso(fake, bp), []);
  } finally { fake.desinstalar(); }
});
