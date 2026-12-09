/**
 * Excluir demo por código — leituras do plano e exclusão de UM item. SÓ SERVIDOR.
 *
 * Mesmo padrão do provisionamento: cada chamada é curta; leituras primeiro e no
 * máximo uma escrita por passo (a marca é a exceção: PUT active:false, que é
 * idempotente, e depois DELETE; se o passo for repetido, a marca já inativa só
 * recebe o DELETE). Antes de apagar, o servidor relê o item pelo id e confere que
 * o nome ainda casa com o código e que ele não é padrão/sistema.
 */
import {
  type IdsDemo, type ItemExclusao, type Leitura, type Relacionado, type RespostaLeitura, type TipoExclusao,
  NOME_TIPO, ORDEM_EXCLUSAO, casaCodigo, classificarView, gatilhoRelacionado,
} from './excluir';
import type { RespostaPassoExclusao, RespostaPlano } from './excluir-executor';
import { TenteDepois, type ZendeskClient, ZendeskError } from './zendesk';

/** Credencial recusada ou usuário sem papel de admin: nunca vira "nada encontrado". */
export class ErroAcesso extends Error {}
/** Item recusado na revalidação ou exclusão que a Zendesk recusou. */
export class ErroExclusao extends Error {}

const curto = (s: string, n = 160) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Lista clássica (next_page), 100 por página. */
async function paginar(c: ZendeskClient, path: string, chave: string): Promise<any[]> {
  const out: any[] = [];
  let url: string | null = path + (path.includes('?') ? '&' : '?') + 'per_page=100';
  for (let i = 0; url && i < 100; i++) {
    const d: any = await c.get(url);
    out.push(...(d?.[chave] || []));
    url = d?.next_page || null;
  }
  return out;
}

/** Categorias de gatilho usam paginação por cursor (links.next + meta.has_more). */
async function categorias(c: ZendeskClient): Promise<any[]> {
  const out: any[] = [];
  let url: string | null = '/trigger_categories?page[size]=100';
  for (let i = 0; url && i < 100; i++) {
    const d: any = await c.get(url);
    out.push(...(d?.trigger_categories || []));
    url = d?.meta?.has_more ? d?.links?.next || null : null;
  }
  return out;
}

const inativo = (x: any) => x?.active === false;
const item = (tipo: TipoExclusao, id: any, nome: any, x: any, detalhe?: string): ItemExclusao => ({
  tipo, id, nome: String(nome ?? ''), ...(inativo(x) ? { inativo: true } : {}), ...(detalhe ? { detalhe } : {}),
});

/** Uma leitura do plano. `ids` traz o que as leituras anteriores acharam (marca, formulários, grupos). */
export async function lerPlano(c: ZendeskClient, leitura: Leitura, codigo: number, ids: IdsDemo): Promise<RespostaLeitura> {
  const cod = (nome: unknown) => casaCodigo(nome, codigo);
  switch (leitura) {
    case 'acesso': {
      let eu: any;
      try {
        eu = (await c.get('/users/me.json'))?.user || {};
      } catch (e) {
        if (e instanceof ZendeskError && e.status < 500) {
          throw new ErroAcesso(`Acesso recusado pela Zendesk (HTTP ${e.status}): token ou OAuth inválido para ${c.subdomain}. `
            + 'Confira a credencial do ambiente (o OAuth precisa do escopo "read write").');
        }
        throw e;
      }
      if (!eu.id || eu.role !== 'admin') {
        throw new ErroAcesso(`Acesso recusado pela Zendesk: a credencial não é de administrador em ${c.subdomain} `
          + `(papel: ${eu.role || 'anônimo'}). Use um token ou OAuth de um admin.`);
      }
      return { itens: [], brutos: [], conectado: `${eu.name || ''} <${eu.email || eu.id}>`.trim() };
    }

    case 'brand': {
      const brutos = (await paginar(c, '/brands.json', 'brands')).filter((b) => cod(b.name));
      const padrao = brutos.find((b) => b.default);
      if (padrao) {
        return {
          itens: [], brutos,
          bloqueio: `A marca padrão do ambiente ("${padrao.name}") começa com o código ${codigo}. `
            + 'Por segurança nada será excluído. Torne outra marca padrão no Zendesk e analise de novo.',
        };
      }
      return { itens: brutos.map((b) => item('brand', b.id, b.name, b, b.subdomain ? `${b.subdomain}` : undefined)), brutos };
    }

    case 'ticket_form': {
      const brutos = (await paginar(c, '/ticket_forms.json', 'ticket_forms')).filter((f) => cod(f.name) && !f.default);
      return { itens: brutos.map((f) => item('ticket_form', f.id, f.name, f)), brutos };
    }

    case 'ticket_field': {
      const brutos = (await paginar(c, '/ticket_fields.json', 'ticket_fields'))
        .filter((f) => cod(f.title) && f.removable !== false);
      return { itens: brutos.map((f) => item('ticket_field', f.id, f.title, f)), brutos };
    }

    case 'group': {
      const brutos = (await paginar(c, '/groups.json', 'groups')).filter((g) => cod(g.name) && !g.default);
      const avisos: string[] = [];
      // tickets que ficam sem grupo (uma busca de contagem por grupo, em paralelo)
      const contagens = await Promise.all(brutos.map(async (g) => {
        try {
          const d = await c.get(`/search/count.json?query=${encodeURIComponent(`type:ticket group:${g.id}`)}`);
          return Number(d?.count ?? 0);
        } catch (e) {
          if (e instanceof ZendeskError) return -1;
          throw e;
        }
      }));
      brutos.forEach((g, i) => {
        if (contagens[i] > 0) avisos.push(`O grupo "${g.name}" tem ${contagens[i]} ticket(s); eles vão ficar sem grupo.`);
        if (contagens[i] < 0) avisos.push(`Não consegui contar os tickets do grupo "${g.name}"; confira no Zendesk antes de excluir.`);
      });
      return {
        itens: brutos.map((g, i) => item('group', g.id, g.name, g, contagens[i] > 0 ? `${contagens[i]} ticket(s)` : undefined)),
        brutos, avisos,
      };
    }

    case 'trigger': {
      const todos = await paginar(c, '/triggers.json', 'triggers');
      const brutos = todos.filter((t) => cod(t.title));
      const relacionados: Relacionado[] = [];
      for (const t of todos) {
        if (cod(t.title)) continue;
        const motivo = gatilhoRelacionado(t, ids);
        if (motivo) relacionados.push({ tipo: 'trigger', id: t.id, nome: String(t.title ?? ''), motivo });
      }
      return { itens: brutos.map((t) => item('trigger', t.id, t.title, t)), brutos, relacionados };
    }

    case 'trigger_category': {
      const brutos = (await categorias(c)).filter((x) => cod(x.name));
      return { itens: brutos.map((x) => item('trigger_category', x.id, x.name, x)), brutos };
    }

    case 'macro': {
      const brutos = (await paginar(c, '/macros.json', 'macros')).filter((m) => cod(m.title));
      return { itens: brutos.map((m) => item('macro', m.id, m.title, m)), brutos };
    }

    case 'view': {
      const brutos: any[] = [];
      const relacionados: Relacionado[] = [];
      for (const v of await paginar(c, '/views.json', 'views')) {
        const cl = classificarView(v, codigo, ids);
        if (cl === 'demo') brutos.push(v);
        else if (cl === 'relacionada') {
          relacionados.push({ tipo: 'view', id: v.id, nome: String(v.title ?? ''), motivo: 'cita a demo e também outros grupos/marcas' });
        }
      }
      return { itens: brutos.map((v) => item('view', v.id, v.title, v)), brutos, relacionados };
    }

    case 'group_sla': {
      const brutos = (await paginar(c, '/group_slas/policies.json', 'group_sla_policies')).filter((s) => cod(s.title));
      return { itens: brutos.map((s) => item('group_sla', s.id, s.title, s)), brutos };
    }

    case 'schedule': {
      const brutos = ((await c.get('/business_hours/schedules.json'))?.schedules || []).filter((s: any) => cod(s.name));
      return { itens: brutos.map((s: any) => item('schedule', s.id, s.name, s)), brutos };
    }

    case 'apps': {
      const avisos: string[] = [];
      try {
        const inst: any[] = (await c.get('/apps/installations.json'))?.installations || [];
        for (const a of inst) {
          const gr: unknown[] = a?.group_restrictions || a?.settings?.group_restrictions || [];
          if (Array.isArray(gr) && gr.some((g) => ids.groups.includes(String(g)))) {
            avisos.push(`O app "${a.settings?.name || a.settings?.title || a.app_id}" (instalação ${a.id}) está restrito a grupos da demo; `
              + 'ele não será apagado, revise depois da exclusão.');
          }
        }
      } catch (e) {
        if (!(e instanceof ZendeskError)) throw e;
        avisos.push(`Não consegui listar os apps instalados (HTTP ${e.status}); revise os apps manualmente.`);
      }
      return { itens: [], brutos: [], avisos };
    }
  }
  throw new Error(`leitura desconhecida: ${String(leitura)}`);
}

// ---------------------------------------------------------------- exclusão de um item

type Def = { get: string; chave: string; nome: string; del: string };
const DEF: Record<TipoExclusao, Def> = {
  trigger: { get: '/triggers/{id}.json', chave: 'trigger', nome: 'title', del: '/triggers/{id}.json' },
  trigger_category: { get: '/trigger_categories/{id}', chave: 'trigger_category', nome: 'name', del: '/trigger_categories/{id}' },
  macro: { get: '/macros/{id}.json', chave: 'macro', nome: 'title', del: '/macros/{id}.json' },
  view: { get: '/views/{id}.json', chave: 'view', nome: 'title', del: '/views/{id}.json' },
  ticket_form: { get: '/ticket_forms/{id}.json', chave: 'ticket_form', nome: 'name', del: '/ticket_forms/{id}.json' },
  ticket_field: { get: '/ticket_fields/{id}.json', chave: 'ticket_field', nome: 'title', del: '/ticket_fields/{id}.json' },
  group_sla: { get: '/group_slas/policies/{id}.json', chave: 'group_sla_policy', nome: 'title', del: '/group_slas/policies/{id}.json' },
  schedule: { get: '/business_hours/schedules/{id}.json', chave: 'schedule', nome: 'name', del: '/business_hours/schedules/{id}.json' },
  group: { get: '/groups/{id}.json', chave: 'group', nome: 'name', del: '/groups/{id}.json' },
  brand: { get: '/brands/{id}.json', chave: 'brand', nome: 'name', del: '/brands/{id}.json' },
};

export type ResultadoExclusao = { logs: string[]; resultado: 'apagado' | 'ja_nao_existia' | 'mantido' };

const e404 = (e: unknown) => e instanceof ZendeskError && e.status === 404;

/** Para uma view sem o código no título: confere, relendo marca/formulário/grupo pelo id, que ela é só da demo. */
async function idsReferenciados(c: ZendeskClient, v: any, codigo: number): Promise<IdsDemo> {
  const ids: IdsDemo = { brands: [], forms: [], groups: [] };
  const conds: any[] = [...(v?.conditions?.all || []), ...(v?.conditions?.any || [])];
  const alvos: [keyof IdsDemo, string, string, string][] = [];
  for (const x of conds) {
    const val = String(x?.value ?? '');
    if (!/^\d+$/.test(val)) continue;
    if (x?.field === 'brand_id') alvos.push(['brands', val, `/brands/${val}.json`, 'brand']);
    if (x?.field === 'ticket_form_id') alvos.push(['forms', val, `/ticket_forms/${val}.json`, 'ticket_form']);
    if (x?.field === 'group_id') alvos.push(['groups', val, `/groups/${val}.json`, 'group']);
  }
  const r = v?.restriction;
  if (r?.type === 'Group') {
    for (const g of (r.ids && r.ids.length ? r.ids : [r.id])) {
      if (/^\d+$/.test(String(g))) alvos.push(['groups', String(g), `/groups/${g}.json`, 'group']);
    }
  }
  for (const [k, id, path, chave] of alvos.slice(0, 10)) {
    try {
      const o = (await c.get(path))?.[chave] || {};
      if (casaCodigo(o.name, codigo) && !o.default) ids[k].push(id);
    } catch (e) {
      if (!(e instanceof ZendeskError)) throw e;
    }
  }
  return ids;
}

/** Apaga UM item, relendo-o antes. Falha vira ErroExclusao (a tela registra e segue). */
export async function excluirItem(
  c: ZendeskClient, codigo: number, it: { tipo: TipoExclusao; id: number | string; nome?: string },
): Promise<ResultadoExclusao> {
  if (!(ORDEM_EXCLUSAO as readonly string[]).includes(it.tipo)) throw new ErroExclusao(`tipo inválido: ${String(it.tipo)}`);
  if (!/^\d{1,20}$/.test(String(it.id))) throw new ErroExclusao(`id inválido: ${String(it.id)}`);
  const d = DEF[it.tipo];
  const rotulo = NOME_TIPO[it.tipo];
  const logs: string[] = [];
  const path = (p: string) => p.replace('{id}', String(it.id));

  // ---- revalidação (leituras)
  let o: any;
  try {
    o = (await c.get(path(d.get)))?.[d.chave];
  } catch (e) {
    if (e404(e)) {
      logs.push(`- ${rotulo} ${it.nome || it.id}: já não existia`);
      return { logs, resultado: 'ja_nao_existia' };
    }
    if (e instanceof ZendeskError) throw new ErroExclusao(`FALHOU ${rotulo} ${it.nome || it.id}: HTTP ${e.status} ${curto(e.body)}`);
    throw e;
  }
  if (!o) throw new ErroExclusao(`FALHOU ${rotulo} ${it.nome || it.id}: resposta sem o objeto`);
  const nome = String(o[d.nome] ?? '');
  let daDemo = casaCodigo(nome, codigo);
  if (!daDemo && it.tipo === 'view') {
    daDemo = classificarView(o, codigo, await idsReferenciados(c, o, codigo)) === 'demo';
  }
  if (!daDemo) throw new ErroExclusao(`RECUSADO ${rotulo} "${nome}": o nome não começa mais com o código ${codigo}`);
  if ((it.tipo === 'brand' || it.tipo === 'ticket_form' || it.tipo === 'group') && o.default) {
    throw new ErroExclusao(`RECUSADO ${rotulo} "${nome}": é o item padrão do ambiente`);
  }
  if (it.tipo === 'ticket_field' && o.removable === false) {
    throw new ErroExclusao(`RECUSADO campo "${nome}": campo de sistema`);
  }
  if (it.tipo === 'trigger_category') {
    const restantes = await paginar(c, `/triggers.json?category_id=${it.id}`, 'triggers');
    const daCategoria = restantes.filter((t) => String(t.category_id ?? it.id) === String(it.id));
    if (daCategoria.length) {
      logs.push(`(mantida categoria ${nome}: ainda tem ${daCategoria.length} gatilho(s) de outro nome: `
        + `${daCategoria.slice(0, 5).map((t) => t.title).join(', ')})`);
      return { logs, resultado: 'mantido' };
    }
  }

  // ---- escrita
  try {
    if (it.tipo === 'brand' && o.active !== false) {
      await c.put(path('/brands/{id}.json'), { brand: { active: false } });
      logs.push(`marca ${nome}: desativada`);
    }
    await c.delete(path(d.del));
  } catch (e) {
    if (e404(e)) {
      logs.push(`- ${rotulo} ${nome}: já não existia`);
      return { logs, resultado: 'ja_nao_existia' };
    }
    if (e instanceof ZendeskError) throw new ErroExclusao(`FALHOU ${rotulo} ${nome}: HTTP ${e.status} ${curto(e.body)}`);
    throw e;
  }
  logs.push(`- apagado ${rotulo} ${nome}`);
  return { logs, resultado: 'apagado' };
}

// ---------------------------------------------------------------- respostas das rotas
// (ficam aqui, e não nas rotas, para os testes exercitarem exatamente o que a tela recebe)

/** Resposta de uma leitura do plano, no formato que a tela espera. */
export async function respostaLeitura(c: ZendeskClient, leitura: Leitura, codigo: number, ids: IdsDemo): Promise<RespostaPlano> {
  try {
    return { ok: true, ...(await lerPlano(c, leitura, codigo, ids)) };
  } catch (e) {
    if (e instanceof TenteDepois) return { ok: false, tenteEm: e.segundos };
    if (e instanceof ErroAcesso) return { ok: false, erro: e.message };
    if (e instanceof ZendeskError) {
      return {
        ok: false,
        erro: e.status === 401 || e.status === 403
          ? `Acesso recusado pela Zendesk (HTTP ${e.status}): token ou OAuth inválido para ${c.subdomain}. Confira a credencial do ambiente.`
          : `Falha ao ler ${leitura} no Zendesk (HTTP ${e.status}). Tente analisar de novo.`,
      };
    }
    throw e;
  }
}

/** Resposta da exclusão de um item, no formato que a tela espera. */
export async function respostaPasso(
  c: ZendeskClient, codigo: number, it: { tipo: TipoExclusao; id: number | string; nome?: string },
): Promise<RespostaPassoExclusao> {
  try {
    return { ok: true, ...(await excluirItem(c, codigo, it)) };
  } catch (e) {
    if (e instanceof TenteDepois) return { ok: false, tenteEm: e.segundos };
    if (e instanceof ErroExclusao) return { ok: false, erro: e.message };
    if (e instanceof ZendeskError) return { ok: false, erro: `FALHOU ${NOME_TIPO[it.tipo] ?? it.tipo} ${it.nome || it.id}: HTTP ${e.status} ${curto(e.body)}` };
    throw e;
  }
}
