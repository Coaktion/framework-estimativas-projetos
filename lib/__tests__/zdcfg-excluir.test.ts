/**
 * ZD Auto Config — excluir demo por código: regra de identificação, plano,
 * execução passo a passo e paridade com o apagar_codigo.py, tudo contra um
 * Zendesk simulado (fixtures/zendesk-fake.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type ItemExclusao, type PlanoExclusao, ORDEM_EXCLUSAO, casaCodigo, filaExclusao, validarCodigo,
} from '../zdcfg/excluir';
import { ErroAnalise, analisar, executarExclusao } from '../zdcfg/excluir-executor';
import { respostaLeitura, respostaPasso } from '../zdcfg/excluir-servidor';
import { ZendeskClient } from '../zdcfg/zendesk';
import { type Estado, ZendeskFake, estadoDemo71 } from './fixtures/zendesk-fake';

const cliente = () => new ZendeskClient({ auth: 'token', subdomain: 'fake', email: 'a@x.com', token: 't' }, false);
const nomes = (p: PlanoExclusao, t: (typeof ORDEM_EXCLUSAO)[number]) => p.itens[t].map((x) => x.nome);

async function comFake<T>(estado: Estado, f: (z: ZendeskFake) => Promise<T>): Promise<T> {
  const z = new ZendeskFake(estado).instalar();
  try { return await f(z); } finally { z.desinstalar(); }
}

const plano = (codigo = 71) => analisar({
  codigo, subdominio: 'fake', ler: (l, ids) => respostaLeitura(cliente(), l, codigo, ids), dormir: async () => {},
});

async function executar(fila: ItemExclusao[], extra: { cancelarApos?: number; dormir?: (ms: number) => Promise<void> } = {}) {
  const logs: string[] = [];
  let feitos = 0;
  const r = await executarExclusao({
    fila, log: (m) => logs.push(m),
    chamar: async (it) => { const x = await respostaPasso(cliente(), 71, it); return x; },
    cancelado: () => extra.cancelarApos !== undefined && feitos >= extra.cancelarApos,
    progresso: (n) => { feitos = n; },
    dormir: extra.dormir ?? (async () => {}),
  });
  return { r, logs };
}

// ------------------------------------------------------------------ regra
test('regra de identificação do código', () => {
  for (const s of ['71🌐 Demo', '71 Demo - Roteamento', '071 antigo', '  71⚡ x', '0071💻', '71']) assert.ok(casaCodigo(s, 71), s);
  for (const s of ['710 X', '7 Demo', '17 X', 'Demo 71', '', null, '7️⃣1']) assert.ok(!casaCodigo(s, 71), String(s));
  assert.ok(casaCodigo('06💻 IT', 6));
  assert.ok(casaCodigo('11⚡ Energia', 11));
  assert.ok(!casaCodigo('110 Energia', 11));
  assert.equal(validarCodigo('71'), 71);
  assert.equal(validarCodigo(' 071 '), 71);
  for (const v of ['', '0', '000', 'abc', '7a', '12345', '-1', null]) assert.equal(validarCodigo(v), null, String(v));
});

// ------------------------------------------------------------------ 1, 9: plano
test('plano: só a demo 71, com nomes parecidos de fora e relacionados', async () => {
  await comFake(estadoDemo71(), async (z) => {
    const p = await plano();
    assert.equal(p.bloqueio, undefined);
    assert.deepEqual(nomes(p, 'brand'), ['71🌐 Demo', '071 antigo']);
    assert.deepEqual(p.itens.brand.map((x) => Boolean(x.inativo)), [false, true]);
    assert.deepEqual(nomes(p, 'ticket_form'), ['71🌐 Demo']); // o padrão "71 Formulário padrão" fica de fora
    assert.deepEqual(nomes(p, 'ticket_field'), ['71🌐 Motivo do contato', '71🌐 Campo em uso', '  071 Campo antigo']); // sistema fora
    assert.deepEqual(nomes(p, 'group'), ['71🌐 N1 - Atendimento']);
    assert.deepEqual(nomes(p, 'trigger'), ['71🌐 [Roteamento] Web', '71 Gatilho inativo']); // paginado (3 por página)
    assert.equal(p.itens.trigger[1].inativo, true);
    assert.deepEqual(nomes(p, 'trigger_category'), ['71🌐 Demo - Roteamento', '71 Categoria compartilhada', '071 Categoria vazia']); // cursor
    assert.deepEqual(nomes(p, 'macro'), ['71🌐 Responder', '71 Macro inativa']);
    assert.deepEqual(nomes(p, 'view'), ['71🌐 🛵 Delivery rápido — abertas', 'Tickets por status::🆕 Novos']);
    assert.deepEqual(nomes(p, 'group_sla'), ['71🌐 SLA N1']);
    assert.deepEqual(nomes(p, 'schedule'), ['71🌐 Comercial']);
    // 9: gatilho de outro nome apontando para a marca -> relacionado; view mista também
    assert.deepEqual(p.relacionados.map((r) => [r.tipo, r.id]), [['trigger', 43], ['view', 74]]);
    assert.ok(p.avisos.some((a) => a.includes('5 ticket(s)')));
    assert.ok(p.avisos.some((a) => a.includes('App da demo')));
    assert.equal(z.escritas.length, 0, 'o plano só lê');
  });
});

// ------------------------------------------------------------------ 2
test('marca padrão com o código: operação bloqueada, nenhuma escrita', async () => {
  const e = estadoDemo71();
  e.brands[2].name = '71 Matriz';
  await comFake(e, async (z) => {
    const p = await plano();
    assert.match(p.bloqueio || '', /marca padrão/);
    assert.equal(filaExclusao(p).length, 0);
    assert.equal(z.escritas.length, 0);
    // e o servidor recusa mesmo se a tela mandar a marca padrão
    const r = await respostaPasso(cliente(), 71, { tipo: 'brand', id: 3, nome: '71 Matriz' });
    assert.ok(!r.ok && 'erro' in r && /padrão/.test(r.erro));
    assert.equal(z.escritas.length, 0);
  });
});

// ------------------------------------------------------------------ 3, 4, 5, 9
test('execução completa: ordem, categoria mantida, campo em uso, relacionado intacto', async () => {
  await comFake(estadoDemo71(), async (z) => {
    const p = await plano();
    z.falhas['DELETE /ticket_fields/24.json'] = 422;
    const { r, logs } = await executar(filaExclusao(p));
    // 3: ordem das exclusões
    const tipoDe = (path: string) => (path.startsWith('/triggers/') ? 'trigger'
      : path.startsWith('/trigger_categories/') ? 'trigger_category' : path.startsWith('/macros/') ? 'macro'
        : path.startsWith('/views/') ? 'view' : path.startsWith('/ticket_forms/') ? 'ticket_form'
          : path.startsWith('/ticket_fields/') ? 'ticket_field' : path.startsWith('/group_slas/') ? 'group_sla'
            : path.startsWith('/business_hours/') ? 'schedule' : path.startsWith('/groups/') ? 'group' : 'brand');
    const ordem = z.deletes.map(tipoDe);
    const idx = ordem.map((t) => ORDEM_EXCLUSAO.indexOf(t as any));
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `ordem: ${ordem.join(' > ')}`);
    // marca: desativa antes de excluir
    const iPut = z.reqs.findIndex((x) => x.method === 'PUT' && x.path === '/brands/1.json');
    const iDel = z.reqs.findIndex((x) => x.method === 'DELETE' && x.path === '/brands/1.json');
    assert.ok(iPut >= 0 && iPut < iDel);
    assert.ok(!z.reqs.some((x) => x.method === 'PUT' && x.path === '/brands/4.json'), 'marca já inativa não recebe PUT');
    // 4: categoria com gatilho de outro nome é mantida
    assert.ok(z.estado.trigger_categories.some((x) => x.id === 53));
    assert.ok(logs.some((l) => l.includes('mantida categoria 71 Categoria compartilhada')));
    assert.ok(!z.estado.trigger_categories.some((x) => x.id === 51 || x.id === 55));
    // 5: campo em uso falha, o resto segue
    assert.equal(r.falhas.length, 1);
    assert.match(r.falhas[0].erro, /^FALHOU campo 71🌐 Campo em uso: HTTP 422/);
    assert.ok(!z.estado.groups.some((g) => g.id === 31) && !z.estado.brands.some((b) => b.id === 1), 'seguiu depois da falha');
    // 9: relacionado não é apagado
    assert.ok(z.estado.triggers.some((t) => t.id === 43));
    assert.ok(z.estado.views.some((v) => v.id === 74) && z.estado.views.some((v) => v.id === 72));
    // nada de fora da demo foi apagado
    assert.deepEqual(z.estado.brands.map((b) => b.id), [2, 3]);
    assert.deepEqual(z.estado.ticket_fields.map((f) => f.id), [22, 23, 24]);
    assert.equal(r.apagados.length + r.mantidos.length + r.falhas.length, filaExclusao(p).length);
    assert.ok(logs.at(-1)!.startsWith(`CONCLUÍDO: ${r.apagados.length} apagado(s), 1 falha(s)`));
  });
});

// ------------------------------------------------------------------ 6
test('404 na exclusão conta como sucesso ("já não existia")', async () => {
  await comFake(estadoDemo71(), async (z) => {
    const p = await plano();
    z.estado.macros = z.estado.macros.filter((m) => m.id !== 61); // outra pessoa apagou
    const { r, logs } = await executar(p.itens.macro);
    assert.equal(r.falhas.length, 0);
    assert.deepEqual(r.jaNaoExistiam.map((x) => x.id), [61]);
    assert.ok(logs.some((l) => l.includes('já não existia')));
    assert.ok(logs.at(-1)!.startsWith('CONCLUÍDO: 2 apagado(s), 0 falha(s)'));
  });
});

// ------------------------------------------------------------------ 7
test('429 com Retry-After longo: espera e repete o MESMO item, sem duplicar', async () => {
  await comFake(estadoDemo71(), async (z) => {
    const p = await plano();
    z.limiteUmaVez['DELETE /macros/62.json'] = 30;
    const esperas: number[] = [];
    const { r } = await executar(p.itens.macro, { dormir: async (ms) => { esperas.push(ms); } });
    assert.deepEqual(esperas, [30_000]);
    assert.equal(r.falhas.length, 0);
    assert.deepEqual(r.apagados.map((x) => x.id), [61, 62]);
    const dels62 = z.reqs.filter((x) => x.method === 'DELETE' && x.path === '/macros/62.json').map((x) => x.status);
    assert.deepEqual(dels62, [429, 204]);
  });
});

// ------------------------------------------------------------------ 8
test('401 no users/me: acesso recusado, nada listado nem apagado', async () => {
  const e = estadoDemo71();
  e.me = null;
  await comFake(e, async (z) => {
    await assert.rejects(plano(), (err: Error) => err instanceof ErroAnalise && /Acesso recusado pela Zendesk/.test(err.message));
    assert.ok(z.reqs.every((x) => x.path === '/users/me.json'), 'só tentou o users/me');
    assert.equal(z.escritas.length, 0);
  });
});

test('usuário que não é admin: acesso recusado', async () => {
  const e = estadoDemo71();
  e.me = { id: 9, role: 'agent' };
  await comFake(e, async () => {
    await assert.rejects(plano(), /não é de administrador/);
  });
});

// ------------------------------------------------------------------ 10
test('interromper no meio: para entre passos e o resumo mostra o que já foi apagado', async () => {
  await comFake(estadoDemo71(), async (z) => {
    const p = await plano();
    const { r, logs } = await executar(filaExclusao(p), { cancelarApos: 3 });
    assert.equal(r.interrompido, true);
    assert.equal(r.apagados.length + r.mantidos.length, 3);
    assert.equal(z.deletes.length, 3); // 2 gatilhos + a 1ª categoria (vazia depois dos gatilhos)
    assert.ok(z.estado.brands.some((b) => b.id === 1), 'a marca não foi tocada');
    assert.ok(logs.some((l) => l.startsWith('INTERROMPIDO')));
  });
});

test('servidor revalida: item renomeado não é apagado', async () => {
  await comFake(estadoDemo71(), async (z) => {
    const p = await plano();
    z.estado.macros.find((m) => m.id === 61)!.title = 'Responder (de outra demo)';
    const { r } = await executar(p.itens.macro);
    assert.match(r.falhas[0].erro, /^RECUSADO macro/);
    assert.ok(z.estado.macros.some((m) => m.id === 61));
    // id forjado pela tela também é recusado
    const x = await respostaPasso(cliente(), 71, { tipo: 'macro', id: '../users/1', nome: 'x' });
    assert.ok(!x.ok);
  });
});

// ------------------------------------------------------------------ paridade com apagar_codigo.py
const SCRIPT = 'F:\\Profile\\New Downloads\\Claude\\zd-auto-cfg-evolved';
const temPython = () => existsSync(join(SCRIPT, 'apagar_codigo.py')) && spawnSync('py', ['-3', '--version']).status === 0;

test('paridade com apagar_codigo.py (mesmo ambiente, mesmo código)', { skip: !temPython() && 'apagar_codigo.py ou Python 3 indisponível' }, async () => {
  // estado sem falhas e sem views ligadas só por grupo (o script só olha o título)
  const base = estadoDemo71();
  base.views = base.views.filter((v) => v.id !== 73 && v.id !== 74);
  const dir = mkdtempSync(join(tmpdir(), 'paridade-'));
  const arq = join(dir, 'estado.json');
  writeFileSync(arq, JSON.stringify(base), 'utf8');
  const py = spawnSync('py', ['-3', join(__dirname, 'fixtures', 'paridade_apagar.py'), SCRIPT, arq, '71'],
    { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  assert.equal(py.status, 0, py.stderr);
  const doScript: string[] = JSON.parse(py.stdout.trim().split('\n').at(-1)!).deletes.map((p: string) => p.replace(/\?.*$/, ''));

  const nosso = await comFake(JSON.parse(JSON.stringify(base)), async (z) => {
    const p = await plano();
    await executar(filaExclusao(p));
    return z.deletes;
  });
  // o script não apaga programações de horário (a demo inteira inclui): fora da comparação
  assert.deepEqual(nosso.filter((p) => !p.startsWith('/business_hours/')), doScript);
  assert.ok(nosso.includes('/business_hours/schedules/91.json'));
});
