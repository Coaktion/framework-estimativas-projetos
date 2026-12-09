/**
 * ZD Auto Config: gatilhos de roteamento (marca da demo, sem grupo vazio, e-mail)
 * e views de caso de uso (aba 3b_Views_Caso_Uso), rodando o plano inteiro em
 * dry-run e capturando os payloads que iriam para o Zendesk.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { planilhaParaBlueprint, type Aba } from '../zdcfg/planilha';
import { aplicarSelecao, secoesStatus } from '../zdcfg/selecao';
import { executar } from '../zdcfg/executor';
import { executarPasso } from '../zdcfg/passos';
import { baseDe } from '../zdcfg/plano';
import { ZendeskClient } from '../zdcfg/zendesk';
import type { Blueprint } from '../zdcfg/blueprint';

const ROTULO = 'Ticket criado nesse canal e na marca da demo (SEM condicao de grupo vazio)';
const CAB_VCU = ['Criar?', 'Nome da View', 'Campo (Chave_ref)', 'Quando valor for', 'Status',
  'Colunas (Chave_ref ou padrao)', 'Agrupar por', 'Ordenar por'];

function abas(opts: { semVcu?: boolean; tresGatilhos?: boolean } = {}): Aba[] {
  const gat: (string | null)[][] = [
    ['Criar?', 'Nome do Gatilho', 'Canal', 'Grupo destino', 'Condicao', 'Copilot?'],
    ['S', '[Roteamento] Formulario Web -> 1o grupo', 'web', '1o grupo', ROTULO, 'N'],
    ['S', '[Roteamento] E-mail -> 1o grupo', 'email', '1o grupo', ROTULO, 'N'],
    ['S', '[Roteamento] Mensageria -> 1o grupo', 'messaging', '1o grupo', ROTULO, 'S'],
    ['S', '[Roteamento] WhatsApp -> 1o grupo', 'whatsapp', '1o grupo', ROTULO, 'N'],
  ];
  if (opts.tresGatilhos) gat.splice(2, 1);
  const out: Aba[] = [
    { sheet: '_Controle', data: [['Configuracao', 'Valor'], ['Identificador da demo', '70🛒'],
      ['Prefixo_TAG (global desta demo)', 'mercato'], ['Idioma da demo', 'pt-br']] },
    { sheet: '0_Marca', data: [['Marca', 'Subdominio', 'Tipo (simple/full)'], ['Mercato', 'zddemo70647', 'full']] },
    { sheet: '1_Grupos', data: [['Ordem', 'Grupo'], [1, 'N1 - Atendimento'], [2, 'Delivery Rápido']] },
    { sheet: '2_Campos_Ticket', data: [
      ['Criar?', 'Nome do Campo', 'Tipo', 'Opcoes (se lista, por virgula)', 'Visivel portal?', 'Chave_ref'],
      ['S', 'Motivo do contato', 'dropdown', 'Entrega e rastreio,Troca ou devolução,Delivery rápido', 'S', 'motivo_contato'],
      ['S', 'Sub-motivo — Delivery rápido', 'dropdown', 'Item faltante,Pedido atrasado', 'S', 'submotivo_delivery'],
      ['S', 'Valor dos itens (delivery)', 'decimal', '', 'S', 'valor_itens_delivery'],
    ] },
    { sheet: '3_Views', data: [['Criar?', 'Grupo (categoria visual)', 'Nome da View', 'Definicao / criterio'],
      ['S', 'Tickets por status', 'Novos', '']] },
    { sheet: '4_Gatilhos_Padrao', data: gat },
  ];
  if (!opts.semVcu) {
    out.push({ sheet: '3b_Views_Caso_Uso', data: [
      CAB_VCU,
      ['S', '🛵 Delivery rápido — ocorrências abertas', 'motivo_contato', 'Delivery rápido', 'menor que resolvido',
        'id,assunto,solicitante,submotivo_delivery,valor_itens_delivery,atualizado', 'submotivo_delivery', 'atualizado'],
      ['S', '🔁 Trocas e devoluções em andamento', 'motivo_contato', 'Troca e devolução', 'menor que resolvido',
        'id,assunto', '', 'atualizado'],
      ['S', '🚚 Entregas e rastreio pendentes', 'motivo_contato', 'Entrega e rastreio', 'menor que resolvido',
        'id,assunto,transportadora', 'submotivo_entrega', 'atualizado'],
    ] });
  }
  return out;
}

/** Cliente dry-run que guarda os POSTs. */
class Gravador extends ZendeskClient {
  posts: { path: string; body: any }[] = [];
  post(path: string, body: unknown) { this.posts.push({ path, body }); return super.post(path, body); }
  /** Sem rede nos testes: o ambiente simulado está vazio. */
  lerSempre() { return Promise.resolve({}); }
}

async function rodar(bp: Blueprint) {
  const posts: { path: string; body: any }[] = [];
  const logs: string[] = [];
  const base = baseDe(bp);
  const r = await executar({
    bp, aplicar: false, forcar: false, temaArquivo: null,
    log: (m) => logs.push(m),
    cancelado: () => false,
    aguardarHelpCenter: async () => {},
    chamarRollback: async () => ({ logs: [], resultados: [] }),
    chamar: async (passo, ctx) => {
      const c = new Gravador({ auth: 'token', subdomain: 'x', email: 'e', token: 't' }, true, ctx.fakeId);
      const res = await executarPasso(passo, base, ctx, c, 'http://localhost');
      posts.push(...c.posts);
      return { ok: true, ...res };
    },
  });
  return { status: r.status, posts, logs };
}

test('planilha nova: 4 gatilhos e 3 views de caso de uso', () => {
  const bp = planilhaParaBlueprint(abas());
  assert.deepEqual(bp.gatilhos_padrao.map((g) => g.canal), ['web', 'email', 'messaging', 'whatsapp']);
  assert.equal(bp.views_caso_uso.length, 3);
  const v = bp.views_caso_uso[0];
  assert.equal(v.campo_ref, 'motivo_contato');
  assert.equal(v.valor, 'Delivery rápido');
  assert.equal(v.agrupar_por, 'submotivo_delivery');
  assert.equal(bp.views_caso_uso[1].agrupar_por, null);
  // painel de seleção: linha de e-mail aparece nos gatilhos; views de caso de uso têm seção própria
  const s = secoesStatus(bp);
  assert.ok(s.find((x) => x.key === 'gatilhos')!.itens!.some((i) => i.detalhe === 'email'));
  const vcu = s.find((x) => x.key === 'views_caso_uso')!;
  assert.equal(vcu.default, true);
  assert.equal(vcu.itens!.length, 3);
});

test('planilha antiga: sem aba 3b e com 3 gatilhos funciona', () => {
  const bp = planilhaParaBlueprint(abas({ semVcu: true, tresGatilhos: true }));
  assert.deepEqual(bp.views_caso_uso, []);
  assert.equal(bp.gatilhos_padrao.length, 3);
  assert.equal(secoesStatus(bp).find((x) => x.key === 'views_caso_uso')!.presente, false);
});

test('gatilhos: marca da demo, sem grupo vazio, e-mail via_id 4', async () => {
  const bp = planilhaParaBlueprint(abas());
  const { posts, logs } = await rodar(aplicarSelecao(bp, {}));
  const brandId = posts.findIndex((p) => p.path === '/brands.json') + 1001; // ids falsos sequenciais
  const trig = posts.filter((p) => p.path === '/triggers.json').map((p) => p.body.trigger);
  assert.equal(trig.length, 4);
  for (const t of trig) {
    const conds = [...t.conditions.all, ...t.conditions.any];
    assert.ok(!conds.some((c: any) => c.field === 'group_id'), `${t.title} tem condição de grupo`);
    assert.deepEqual(t.conditions.all.find((c: any) => c.field === 'brand_id'), { field: 'brand_id', operator: 'is', value: String(brandId) });
    assert.ok(t.conditions.all.some((c: any) => c.field === 'update_type' && c.value === 'Create'));
    assert.ok(t.actions.some((a: any) => a.field === 'group_id'));
  }
  const email = trig.find((t) => t.title.includes('E-mail'))!;
  assert.ok(email.conditions.all.some((c: any) => c.field === 'via_id' && c.value === '4'));
  assert.equal(email.title, '70🛒 [Roteamento] E-mail -> N1 - Atendimento');
  // o dry-run mostra as condições
  assert.ok(logs.some((l) => l.includes('E-mail') && l.includes(`marca ${brandId}`)));
});

test('gatilhos sem marca da demo são pulados (não roteiam outras marcas)', async () => {
  const bp = planilhaParaBlueprint(abas());
  const { posts, logs } = await rodar(aplicarSelecao(bp, { marca: false }));
  assert.equal(posts.filter((p) => p.path === '/triggers.json').length, 0);
  assert.ok(logs.some((l) => l.startsWith('gatilho PULADO')));
});

test('views de caso de uso: condições, colunas, agrupamento e validação', async () => {
  const bp = planilhaParaBlueprint(abas());
  const { posts, logs } = await rodar(aplicarSelecao(bp, {}));
  const fieldIds: Record<string, number> = {};
  let fake = 1000;
  for (const p of posts) {
    fake += 1;
    if (p.path === '/ticket_fields.json') fieldIds[p.body.ticket_field.title] = fake;
  }
  const motivo = fieldIds['70🛒 Motivo do contato'];
  const sub = fieldIds['70🛒 Sub-motivo — Delivery rápido'];
  const valor = fieldIds['70🛒 Valor dos itens (delivery)'];
  const views = posts.filter((p) => p.path === '/views.json').map((p) => p.body.view);
  // views padrão desligadas por padrão: só a view de caso de uso válida
  assert.equal(views.length, 1);
  const v = views[0];
  assert.equal(v.title, '70🛒 🛵 Delivery rápido — ocorrências abertas');
  assert.deepEqual(v.conditions.all[0], { field: 'status', operator: 'less_than', value: 'solved' });
  assert.equal(v.conditions.all[1].field, 'brand_id');
  assert.deepEqual(v.conditions.all[2], { field: `custom_fields_${motivo}`, operator: 'is', value: 'mercato_motivo_contato_delivery_rapido' });
  assert.deepEqual(v.execution.columns, ['nice_id', 'subject', 'requester', sub, valor, 'updated']);
  assert.equal(v.execution.group_by, sub);
  assert.equal(v.execution.sort_by, 'updated');
  assert.equal(v.execution.sort_order, 'desc');
  // valor inexistente e chave_ref inexistente: aviso + linha pulada, sem abortar
  assert.ok(logs.some((l) => l.includes('PULADA') && l.includes("'Troca e devolução' não existe")));
  assert.ok(logs.some((l) => l.includes('PULADA') && l.includes('transportadora')));
  assert.ok(logs.includes('views de caso de uso: 1 criadas, 0 rejeitadas, 2 puladas'));
});

test('toggle das views padrão e das views de caso de uso são independentes', async () => {
  const bp = planilhaParaBlueprint(abas());
  const so17 = await rodar(aplicarSelecao(bp, { views: true, views_caso_uso: false }));
  assert.deepEqual(so17.posts.filter((p) => p.path === '/views.json').map((p) => p.body.view.title), ['Tickets por status::Novos']);
  const soCaso = await rodar(aplicarSelecao(bp, { views: false }));
  assert.equal(soCaso.posts.filter((p) => p.path === '/views.json').length, 1);
  // checkbox por view
  const nenhuma = await rodar(aplicarSelecao(bp, {}, { views_caso_uso: [false, true, true] }));
  assert.equal(nenhuma.posts.filter((p) => p.path === '/views.json').length, 0);
});
