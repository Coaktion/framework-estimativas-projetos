/**
 * Executor dos passos (porte dos módulos de provisioner/modules/*.py). SÓ SERVIDOR.
 *
 * Cada função faz as leituras de que precisa e no máximo UMA escrita no fim,
 * para que repetir o passo (rate limit) não duplique nada. Payloads e mensagens
 * de log são os mesmos do Python.
 */
import { display, optionTag, slug } from './blueprint';
import type { Base, Ctx, Passo, TipoExistente } from './plano';
import { ZendeskClient, ZendeskError } from './zendesk';

export class FaltaRef extends Error {}

export type Criado = [string, number | string];
export type Resultado = {
  logs: string[];
  criados: Criado[];
  ctx: Ctx;
  /** Pula os passos restantes deste módulo (equivale ao "return" do Python). */
  fimModulo?: boolean;
  /** Help Center precisa ser ativado na tela antes de seguir. */
  pausa?: { url: string };
  preflightOk?: boolean;
  view?: 'ok' | 'falha' | 'pulada';
  /** theme_poll: job ainda rodando, chame de novo. */
  denovo?: boolean;
  membCriados?: number;
  /** coexistencia: o que da demo já existe no ambiente. */
  coexistencia?: Coexistencia;
};

/** Resultado da checagem de coexistência (passo 'coexistencia'). */
export type Coexistencia = {
  /** Conseguiu ler o ambiente (falha de leitura não bloqueia a execução). */
  lido: boolean;
  /** Já existem objetos desta demo (marca, grupos, campos ou tags do tag_prefix). */
  existe: boolean;
  linhas: string[];
  /** IDs e títulos a reaproveitar se a escolha for "criar só o que falta". */
  reuso: Pick<Ctx, 'groups' | 'fields' | 'fieldOptions' | 'categoryIds'>
    & Partial<Pick<Ctx, 'brandId' | 'guideSub' | 'formId' | 'scheduleId' | 'existentes'>>;
  /** Locale da demo no Help Center (null: a demo não tem Help Center). ativo null: não deu para conferir. */
  locale: { idioma: string; ativo: boolean | null; disponiveis: string[]; url: string } | null;
};

const id = (r: any, chave: string) => (r?.[chave] && typeof r[chave] === 'object' ? r[chave] : r)?.id;

function grupo(ctx: Ctx, nome: string): number {
  if (!(nome in ctx.groups)) throw new FaltaRef(`Grupo não resolvido: '${nome}'`);
  return ctx.groups[nome];
}
function campo(ctx: Ctx, ref: string): number {
  if (!(ref in ctx.fields)) throw new FaltaRef(`Campo (chave_ref) não resolvido: '${ref}'`);
  return ctx.fields[ref];
}
function relancar(e: unknown) {
  if (!(e instanceof ZendeskError)) throw e;
}

// ---------------------------------------------------------------- views (catálogo)
const COLS = ['subject', 'requester', 'created_at', 'status'];
const CAT_TR: Record<string, Record<string, string>> = {
  'en-us': { 'Tickets com prioridade': 'Priority tickets', 'Tickets por status': 'Tickets by status', 'Tickets por canais': 'Tickets by channel' },
  es: { 'Tickets com prioridade': 'Tickets prioritarios', 'Tickets por status': 'Tickets por estado', 'Tickets por canais': 'Tickets por canal' },
};
const NAME_TR: Record<string, Record<string, string>> = {
  'en-us': {
    'Tickets com sentimento negativo': 'Negative sentiment tickets', 'SLA Vencido': 'SLA breached', 'VIP tickets': 'VIP tickets',
    'Meus tickets abertos': 'My open tickets', 'Abertos no grupo': 'Open in group', Novos: 'New',
    'Aguardando aprovação': 'Awaiting approval', 'Pendentes (Clientes)': 'Pending (Customers)',
    'Em espera (Interno)': 'On hold (Internal)', Resolvidos: 'Solved', 'Abertos em outros grupos': 'Open in other groups',
    'E-mail': 'Email', 'Formulário Web': 'Web form', Whatsapp: 'WhatsApp', 'Chat / Mensageria': 'Chat / Messaging',
    'SMS ou Telefone': 'SMS or Phone', 'Mídias Sociais': 'Social media',
  },
  es: {
    'Tickets com sentimento negativo': 'Tickets con sentimiento negativo', 'SLA Vencido': 'SLA vencido', 'VIP tickets': 'Tickets VIP',
    'Meus tickets abertos': 'Mis tickets abiertos', 'Abertos no grupo': 'Abiertos en el grupo', Novos: 'Nuevos',
    'Aguardando aprovação': 'Esperando aprobación', 'Pendentes (Clientes)': 'Pendientes (Clientes)',
    'Em espera (Interno)': 'En espera (Interno)', Resolvidos: 'Resueltos', 'Abertos em outros grupos': 'Abiertos en otros grupos',
    'E-mail': 'Correo', 'Formulário Web': 'Formulario web', Whatsapp: 'WhatsApp', 'Chat / Mensageria': 'Chat / Mensajería',
    'SMS ou Telefone': 'SMS o Teléfono', 'Mídias Sociais': 'Redes sociales',
  },
};
// \w do Python é Unicode: letras, dígitos e "_" de qualquer alfabeto
// (RegExp montada em tempo de execução: o tsconfig do projeto não aceita a flag "u" literal)
const RE_INICIO = new RegExp('^[^\\p{L}\\p{N}_À-ÿ(]*', 'u');
export const viewBase = (nome: string) => nome.replace(RE_INICIO, '').trim();
export function viewTitulo(loc: string, categoria: string, nome: string, base: string) {
  const prefix = RE_INICIO.exec(nome)?.[0] ?? '';
  return `${CAT_TR[loc]?.[categoria] ?? categoria}::${prefix}${NAME_TR[loc]?.[base] ?? base}`;
}
const GRP = { field: 'group_id', operator: 'is', value: 'current_groups' };
const STYPE = { field: 'support_type', operator: 'is', value: '0' };
const NOTSELF = { field: 'requester_id', operator: 'is_not', value: 'assignee_id' };
const OPEN_LT = { field: 'status', operator: 'less_than', value: 'solved' };
const tagC = (v: string) => ({ field: 'current_tags', operator: 'includes', value: v });
const viaC = (v: string) => ({ field: 'via_id', operator: 'is', value: v });
type Cond = { all: object[]; any: object[] };

export function catalogo(sentId: number | string | null | undefined): Record<string, Cond> {
  const st = (s: string) => ({ field: 'status', operator: 'is', value: s });
  const cat: Record<string, Cond> = {
    'SLA Vencido': { all: [{ field: 'sla_next_breach_at', operator: 'greater_than', value: '0' }, GRP, STYPE], any: [] },
    'VIP tickets': { all: [NOTSELF, GRP, tagC('vip_premier'), STYPE], any: [] },
    'Meus tickets abertos': { all: [{ field: 'assignee_id', operator: 'is', value: 'current_user' }, OPEN_LT, STYPE], any: [] },
    'Abertos no grupo': { all: [st('open'), GRP, STYPE], any: [] },
    Novos: { all: [st('new'), GRP, STYPE], any: [] },
    'Aguardando aprovação': { all: [OPEN_LT, GRP, STYPE, tagC('aguardando_aprovacao')], any: [] },
    'Pendentes (Clientes)': { all: [st('pending'), GRP, STYPE], any: [] },
    'Em espera (Interno)': { all: [st('hold'), GRP, STYPE], any: [] },
    Resolvidos: { all: [{ field: 'status', operator: 'greater_than', value: 'hold' }, GRP], any: [] },
    'Abertos em outros grupos': { all: [OPEN_LT, STYPE], any: [] },
    'E-mail': { all: [NOTSELF, tagC('ocr_email email'), GRP, OPEN_LT, STYPE], any: [] },
    'Formulário Web': { all: [NOTSELF, OPEN_LT, STYPE], any: [viaC('0')] },
    Whatsapp: { all: [NOTSELF, OPEN_LT, STYPE], any: [tagC('whatsapp'), viaC('74')] },
    'Chat / Mensageria': { all: [NOTSELF, OPEN_LT, tagC('chat'), GRP, STYPE], any: [] },
    'SMS ou Telefone': { all: [NOTSELF, tagC('talk ura_callwe'), OPEN_LT, STYPE], any: [] },
    'Mídias Sociais': { all: [NOTSELF, OPEN_LT, STYPE], any: [viaC('38'), viaC('41'), viaC('30'), viaC('86')] },
  };
  if (sentId) {
    const cf = `custom_fields_${sentId}`;
    cat['Tickets com sentimento negativo'] = {
      all: [OPEN_LT, GRP, STYPE],
      any: [{ field: cf, operator: 'is', value: 'sentiment__negative' }, { field: cf, operator: 'is', value: 'sentiment__very_negative' }],
    };
  }
  return cat;
}

/** Critério livre da planilha: "tags:a,b; status:open; abertos; grupo; meus". */
export function condDoCriterio(criterio: string): Cond | null {
  if (!criterio) return null;
  const alls: object[] = [];
  for (const parte of String(criterio).split(';')) {
    const p = parte.trim().toLowerCase();
    if (!p) continue;
    if (p.startsWith('tags:')) {
      const tags = p.slice(5).split(',').map((t) => t.trim()).filter(Boolean);
      if (tags.length) alls.push({ field: 'current_tags', operator: 'includes', value: tags.join(' ') });
    } else if (p.startsWith('status:')) alls.push({ field: 'status', operator: 'is', value: p.slice(7).trim() });
    else if (['abertos', 'aberto', 'open'].includes(p)) alls.push(OPEN_LT);
    else if (['grupo', 'meus grupos', 'group'].includes(p)) alls.push(GRP);
    else if (['meus', 'meu', 'mine'].includes(p)) alls.push({ field: 'assignee_id', operator: 'is', value: 'current_user' });
  }
  if (!alls.length) return null;
  alls.push(STYPE);
  return { all: alls, any: [] };
}

// ---------------------------------------------------------------- views de caso de uso
/** Colunas padrão da planilha (slug) -> nome do sistema na API de views. */
const COL_PADRAO: Record<string, string> = {
  id: 'nice_id', assunto: 'subject', solicitante: 'requester', status: 'status', grupo: 'group',
  responsavel: 'assignee', criado: 'created', atualizado: 'updated', prioridade: 'priority', tipo: 'type',
};
const STATUS_ORDEM: Record<string, string> = {
  novo: 'new', aberto: 'open', pendente: 'pending', espera: 'hold', 'em espera': 'hold', resolvido: 'solved', fechado: 'closed',
  new: 'new', open: 'open', pending: 'pending', hold: 'hold', 'on-hold': 'hold', solved: 'solved', closed: 'closed',
  nuevo: 'new', abierto: 'open', pendiente: 'pending', resuelto: 'solved', cerrado: 'closed',
};
/** "menor que resolvido" -> less_than solved; "aberto" -> is open; vazio/desconhecido -> less_than solved. */
export function statusCond(texto: string): { field: string; operator: string; value: string } {
  const t = (texto || '').trim().toLowerCase();
  const m = /^(menor que|less than|menos que|<)\s*(.+)$/.exec(t);
  if (m && STATUS_ORDEM[m[2].trim()]) return { field: 'status', operator: 'less_than', value: STATUS_ORDEM[m[2].trim()] };
  if (STATUS_ORDEM[t]) return { field: 'status', operator: 'is', value: STATUS_ORDEM[t] };
  return OPEN_LT;
}

// ---------------------------------------------------------------- constantes
const VIA_ID: Record<string, string> = { web: '0', email: '4', messaging: '75', whatsapp: '74', voice: '34', social: '38' };
/**
 * Status e prioridade são TOKENS FIXOS em português em qualquer idioma de
 * planilha (as versões en-us e es da biblioteca também usam "pendente",
 * "em espera", "alta"...). Aceita também os nomes da API e as traduções.
 */
const STATUS: Record<string, string> = {
  novo: 'new', aberto: 'open', pendente: 'pending', espera: 'hold', 'em espera': 'hold', resolvido: 'solved', fechado: 'closed',
  new: 'new', open: 'open', pending: 'pending', hold: 'hold', 'on-hold': 'hold', 'on hold': 'hold', solved: 'solved', closed: 'closed',
  nuevo: 'new', abierto: 'open', pendiente: 'pending', 'en espera': 'hold', resuelto: 'solved', cerrado: 'closed',
};
const PRIOR: Record<string, string> = {
  baixa: 'low', normal: 'normal', alta: 'high', urgente: 'urgent',
  low: 'low', high: 'high', urgent: 'urgent', baja: 'low',
};
/** Token de status/prioridade da planilha -> valor da API (desconhecido segue como veio). */
export const tokenStatus = (v: string) => STATUS[v.trim().toLowerCase()] ?? v;
export const tokenPrioridade = (v: string) => PRIOR[v.trim().toLowerCase()] ?? v;
const SECAO_APRESENTACAO: Record<string, string> = {
  'pt-br': 'Guia de Apresentacao (interno)', 'en-us': 'Presentation Guide (internal)', es: 'Guía de presentación (interno)',
};
const CATEGORIA_PADRAO: Record<string, string> = { 'pt-br': 'Geral', 'en-us': 'General', es: 'General' };
const TERMO_ROTEAMENTO: Record<string, string> = { 'pt-br': 'Roteamento', 'en-us': 'Routing', es: 'Enrutamiento' };
const DIAS: Record<string, number> = { dom: 0, seg: 1, ter: 2, qua: 3, qui: 4, sex: 5, sab: 6 };

/** Título do gatilho de roteamento (mesma regra do passo 'trigger'). */
export function tituloGatilho(base: Base, t: { nome: string; copilot?: boolean }): string {
  const grupo0 = base.grupos[0] ?? '';
  let nomeT = t.nome;
  for (const tok of ['1o grupo', '1º grupo', '1o Grupo', 'primeiro grupo', '1st group', '1er grupo']) nomeT = nomeT.split(tok).join(grupo0);
  if (t.copilot) nomeT += ' + Copilot';
  return display(base, nomeT);
}

/** Lê todas as páginas (next_page) de verdade, mesmo no dry-run. Limite de páginas por segurança. */
async function lerTodos(c: ZendeskClient, path: string, chave: string, maxPaginas = 10): Promise<any[]> {
  const itens: any[] = [];
  let url: string | null = path + (path.includes('?') ? '&' : '?') + 'per_page=100';
  for (let i = 0; url && i < maxPaginas; i++) {
    const d: any = await c.lerSempre(url);
    itens.push(...(d[chave] || []));
    url = d.next_page || null;
  }
  return itens;
}

/** Categorias de gatilho usam paginação por cursor. */
async function lerCategorias(c: ZendeskClient): Promise<any[]> {
  const itens: any[] = [];
  let url: string | null = '/trigger_categories?page[size]=100';
  for (let i = 0; url && i < 10; i++) {
    const d: any = await c.lerSempre(url);
    itens.push(...(d.trigger_categories || []));
    url = d.meta?.has_more ? d.links?.next || null : null;
  }
  return itens;
}

const jaExiste = (ctx: Ctx, tipo: TipoExistente, titulo: string) => Boolean(ctx.reusar && ctx.existentes?.[tipo]?.includes(titulo));

function novoSub(base: string): string {
  const core = (base || 'zddemo').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 18) || 'zddemo';
  return `${core}${1000 + Math.floor(Math.random() * 9000)}`;
}

// ---------------------------------------------------------------- execução
export async function executarPasso(
  passo: Passo, base: Base, ctxIn: Ctx, c: ZendeskClient, origem: string,
): Promise<Resultado> {
  const ctx: Ctx = JSON.parse(JSON.stringify(ctxIn));
  const logs: string[] = [];
  const criados: Criado[] = [];
  const log = (m: string) => logs.push(m);
  const rec = (k: string, v: any) => { if (v !== null && v !== undefined) criados.push([k, v]); };
  const out = (extra: Partial<Resultado> = {}): Resultado => ({ logs, criados, ctx: { ...ctx, fakeId: c.fakeId }, ...extra });
  const disp = (s: string) => display(base, s);
  const catRoteamento = () => disp(`${base.cliente} - ${TERMO_ROTEAMENTO[base.idioma] ?? 'Roteamento'}`);

  switch (passo.tipo) {
    case 'log':
      log(passo.msg);
      return out();

    // ------------------------------------------------------------ preflight
    case 'preflight': {
      const colisoes: string[] = [];
      const camposEx: string[] = [];
      const gruposEx: string[] = [];
      if (c.dryRun) {
        const vistos = new Set<string>();
        for (const t of passo.tags) { if (vistos.has(t)) colisoes.push(t); vistos.add(t); }
      } else {
        const data = await c.get('/ticket_fields.json');
        const tf: any[] = data.ticket_fields || [];
        const existentes = new Set<string>();
        for (const f of tf) for (const o of f.custom_field_options || []) existentes.add(o.value || '');
        for (const t of Array.from(new Set(passo.tags))) if (existentes.has(t)) colisoes.push(t);
        const titulos = new Set(tf.map((f) => f.title));
        for (const [nome, d] of passo.campos) if (titulos.has(d)) camposEx.push(nome);
        const gd = await c.get('/groups.json');
        const gnomes = new Set((gd.groups || []).map((g: any) => g.name));
        for (const [nome, d] of passo.grupos) if (gnomes.has(d)) gruposEx.push(nome);
      }
      const linhas: string[] = [];
      if (colisoes.length) linhas.push(`TAGS EM COLISAO (${colisoes.length}): ${colisoes.slice(0, 20).join(', ')}`);
      if (camposEx.length) linhas.push(`Campos já existentes: ${camposEx.slice(0, 20).join(', ')}`);
      if (gruposEx.length) linhas.push(`Grupos já existentes: ${gruposEx.slice(0, 20).join(', ')}`);
      log(linhas.join('\n') || 'Sem colisoes detectadas.');
      return out({ preflightOk: c.dryRun ? !colisoes.length : !(colisoes.length || camposEx.length) });
    }

    // ------------------------------------------------------------ coexistência
    case 'coexistencia': {
      if (passo.origem) {
        console.info(JSON.stringify({
          evento: 'zdcfg.provisionar', ambiente: c.subdomain, dryRun: c.dryRun,
          tag_prefix: base.tag_prefix, identificador: base.identificador, origem: passo.origem,
        }));
      }
      const r: Coexistencia = {
        lido: true, existe: false, linhas: [], locale: null,
        reuso: { groups: {}, fields: {}, fieldOptions: {}, categoryIds: {}, existentes: {} },
      };
      const ler = async (oque: string, f: () => Promise<any[]>): Promise<any[]> => {
        try { return await f(); } catch (e) {
          relancar(e);
          r.lido = false;
          log(`coexistência: não consegui ler ${oque} (HTTP ${(e as ZendeskError).status}); checagem parcial`);
          return [];
        }
      };
      const ex = r.reuso.existentes!;
      const marcar = (tipo: TipoExistente, planejados: string[], existentes: any[], campoTitulo = 'title') => {
        const tem = new Set(existentes.map((x) => String(x[campoTitulo] ?? '')));
        const achados = Array.from(new Set(planejados.filter((t) => tem.has(t))));
        if (achados.length) ex[tipo] = achados;
        return achados;
      };

      // marca (mesmo nome = mesmo idioma: nomes repetidos entre idiomas já ganharam sufixo)
      let marcaSub: string | null = null;
      if (passo.marca) {
        const nome = disp(passo.marca);
        const b = (await ler('marcas', () => lerTodos(c, '/brands.json', 'brands'))).find((x) => x.name === nome);
        if (b) {
          r.reuso.brandId = b.id; r.reuso.guideSub = b.subdomain; marcaSub = b.subdomain;
          r.linhas.push(`marca: ${nome} (${b.id})`);
        }
      }
      // grupos
      const grupos = await ler('grupos', () => lerTodos(c, '/groups.json', 'groups'));
      for (const g of passo.grupos) {
        const achado = grupos.find((x) => x.name === disp(g));
        if (achado) r.reuso.groups[g] = achado.id;
      }
      const ng = Object.keys(r.reuso.groups).length;
      if (ng) r.linhas.push(`grupos: ${ng} de ${passo.grupos.length}`);
      // campos e tags do tag_prefix
      const tf = await ler('campos de ticket', () => lerTodos(c, '/ticket_fields.json', 'ticket_fields'));
      const valores = new Set<string>();
      for (const f of tf) for (const o of f.custom_field_options || []) valores.add(String(o.value || ''));
      const prefixo = `${base.tag_prefix}_`;
      const tagsDoPrefixo = Array.from(valores).filter((v) => v.startsWith(prefixo)).length;
      for (const f of passo.campos) {
        const tags = f.opcoes.map((o) => optionTag(base, f.chave_ref, o));
        const achado = tf.find((x) => x.title === disp(f.nome))
          ?? tf.find((x) => (x.custom_field_options || []).some((o: any) => tags.includes(String(o.value))));
        if (!achado) continue;
        r.reuso.fields[f.chave_ref] = achado.id;
        if (f.tipo === 'dropdown' || f.tipo === 'multiselect') {
          const ops: any[] = achado.custom_field_options || [];
          r.reuso.fieldOptions[f.chave_ref] = Object.fromEntries(f.opcoes.map((o, i) => {
            const porTag = ops.find((x) => x.value === tags[i]);
            const porNome = ops.find((x) => x.name === o.label);
            return [o.label, String((porTag ?? porNome)?.value ?? tags[i])];
          }));
        }
      }
      const nf = Object.keys(r.reuso.fields).length;
      if (nf) r.linhas.push(`campos: ${nf} de ${passo.campos.length}`);
      if (tagsDoPrefixo) r.linhas.push(`tags com o prefixo ${prefixo}: ${tagsDoPrefixo}`);
      r.existe = Boolean(r.reuso.brandId || ng || nf || tagsDoPrefixo);

      if (r.existe) {
        // o resto só interessa para o "criar só o que falta"
        const nomeForm = disp(base.cliente);
        const form = (await ler('formulários', () => lerTodos(c, '/ticket_forms.json', 'ticket_forms'))).find((x) => x.name === nomeForm);
        if (form) { r.reuso.formId = form.id; r.linhas.push(`formulário: ${nomeForm}`); }
        if (passo.gatilhos.length) {
          const cat = (await ler('categorias de gatilho', () => lerCategorias(c))).find((x) => x.name === catRoteamento());
          if (cat) r.reuso.categoryIds[cat.name] = cat.id;
          const n = marcar('trigger', passo.gatilhos.map((t) => tituloGatilho(base, t)),
            await ler('gatilhos', () => lerTodos(c, '/triggers.json', 'triggers')));
          if (n.length) r.linhas.push(`gatilhos: ${n.length} de ${passo.gatilhos.length}`);
        }
        const planViews = [
          ...passo.views.map((v) => viewTitulo(base.idioma, v.categoria, v.nome, viewBase(v.nome))),
          ...passo.views_caso_uso.map(disp),
        ];
        if (planViews.length) {
          const n = marcar('view', planViews, await ler('views', () => lerTodos(c, '/views.json', 'views')));
          if (n.length) r.linhas.push(`views: ${n.length} de ${planViews.length}`);
        }
        if (passo.macros.length) {
          const n = marcar('macro', passo.macros.map(disp), await ler('macros', () => lerTodos(c, '/macros.json', 'macros')));
          if (n.length) r.linhas.push(`macros: ${n.length} de ${passo.macros.length}`);
        }
        if (passo.sla_grupos.length) {
          const pol = await ler('Group SLA', async () => (await c.lerSempre('/group_slas/policies.json')).group_sla_policies || []);
          const n = marcar('sla', passo.sla_grupos.map((g) => disp(`SLA ${g}`)), pol);
          if (n.length) r.linhas.push(`Group SLA: ${n.length} de ${passo.sla_grupos.length}`);
        }
        if (passo.programacao) {
          const nome = disp(passo.programacao);
          const sc = (await ler('programações', async () => (await c.lerSempre('/business_hours/schedules.json')).schedules || []))
            .find((x) => x.name === nome);
          if (sc) { r.reuso.scheduleId = sc.id; ex.schedule = [nome]; r.linhas.push(`programação: ${nome}`); }
        }
      }

      // locale do Help Center (na marca já existente; senão, no Help Center principal da conta)
      if (passo.guide) {
        const host = marcaSub || c.subdomain;
        const antes = c.guideSub;
        c.guideSub = host;
        const url = `https://${host}.zendesk.com/hc/admin/language_settings`;
        try {
          const d = await c.lerSempre('/help_center/locales.json');
          const locais: string[] = (d.locales || []).map((x: any) => String(x).toLowerCase());
          r.locale = { idioma: base.idioma, ativo: locais.length ? locais.includes(base.idioma.toLowerCase()) : null, disponiveis: locais, url };
        } catch (e) {
          relancar(e);
          r.locale = { idioma: base.idioma, ativo: null, disponiveis: [], url };
        } finally { c.guideSub = antes; }
      }

      if (!r.lido) log('coexistência: leitura incompleta do ambiente; confira o resultado antes de executar de verdade.');
      if (r.existe) log(`ATENÇÃO: esta demo (${base.tag_prefix}) já existe em parte neste ambiente: ${r.linhas.join(' · ')}`);
      else if (r.lido) log(`coexistência: nada desta demo (${base.tag_prefix}) no ambiente.`);
      if (r.locale?.ativo === false) {
        log(`ATENÇÃO: o idioma '${base.idioma}' não está ativo no Help Center (ativos: ${r.locale.disponiveis.join(', ') || 'nenhum'}).`);
      }
      return out({ coexistencia: r });
    }

    // ------------------------------------------------------------ marca
    case 'brand': {
      if (ctx.reusar && ctx.brandId) {
        log(`marca: ${disp(passo.nome)} já existe (${ctx.brandId}); reaproveitada`);
        return out();
      }
      let sub = passo.subdominio;
      let ultimo: unknown = null;
      for (let i = 0; i < 5; i++) {
        try {
          const r = await c.post('/brands.json', { brand: { name: disp(passo.nome), subdomain: sub } });
          ctx.brandId = id(r, 'brand');
          ctx.guideSub = sub;
          rec('brand', ctx.brandId);
          log(`marca: ${disp(passo.nome)} -> ${ctx.brandId} (guide host: ${sub})`);
          return out();
        } catch (e) {
          ultimo = e;
          relancar(e);
          const ze = e as ZendeskError;
          const body = (ze.body || '').toLowerCase();
          const colisao = ze.status === 422 && ['subdomain', 'reservedvalue', 'reservado', 'recipient_addresses',
            'duplicate', 'ja existe', 'já existe'].some((t) => body.includes(t));
          if (!colisao) throw e;
          const novo = novoSub(sub);
          log(`subdomínio '${sub}' indisponível (reservado/duplicado); tentando '${novo}'`);
          sub = novo;
        }
      }
      throw ultimo;
    }

    case 'hc_check': {
      if (!ctx.brandId) return out();
      if (c.dryRun) { log('(dry-run) Help Center não é ativado de verdade; seguindo.'); return out(); }
      try { await c.put(`/brands/${ctx.brandId}.json`, { brand: { has_help_center: true } }); } catch (e) { relancar(e); }
      let b: any = {};
      try { b = (await c.get(`/brands/${ctx.brandId}.json`)).brand || {}; } catch (e) { relancar(e); }
      if (b.has_help_center || ['enabled', 'restricted'].includes(b.help_center_state)) {
        log('Help Center ativo.');
        return out();
      }
      const url = `https://${c.subdomain}.zendesk.com/knowledge/generation/newHelpCenter/?brand_id=${ctx.brandId}`;
      log(`ATENÇÃO: ative o Help Center da marca '${c.guideSub}'. Ao ativar, escolha a opção 'Comece do zero' `
        + '(NÃO deixe a IA da Zendesk criar artigos: nós criamos os artigos por API). Depois clique em Continuar.');
      log(`Abrindo a página de ativação: ${url}`);
      return out({ pausa: { url } });
    }

    // ------------------------------------------------------------ grupos e campos
    case 'group': {
      const nome = disp(passo.nome);
      if (ctx.reusar && ctx.groups[passo.nome]) { log(`grupo: ${nome} já existe (${ctx.groups[passo.nome]}); mantido`); return out(); }
      const r = await c.post('/groups.json', { group: { name: nome } });
      const gid = id(r, 'group');
      ctx.groups[passo.nome] = gid;
      rec('group', gid);
      log(`grupo: ${nome} -> ${gid}`);
      return out();
    }

    case 'field': {
      const f = passo.campo;
      if (ctx.reusar && ctx.fields[f.chave_ref]) { log(`campo: ${disp(f.nome)} já existe (${ctx.fields[f.chave_ref]}); mantido`); return out(); }
      const tf: any = {
        title: disp(f.nome),
        title_in_portal: f.nome_portal || f.nome,
        type: f.tipo === 'dropdown' ? 'tagger' : f.tipo,
        visible_in_portal: f.visivel_portal,
        editable_in_portal: f.visivel_portal,
        description: '',
      };
      if (f.tipo === 'dropdown' || f.tipo === 'multiselect') {
        const mapa: Record<string, string> = {};
        tf.custom_field_options = f.opcoes.map((o) => {
          const tag = optionTag(base, f.chave_ref, o);
          mapa[o.label] = tag;
          return { name: o.label, value: tag };
        });
        ctx.fieldOptions[f.chave_ref] = mapa;
      }
      const r = await c.post('/ticket_fields.json', { ticket_field: tf });
      const fid = id(r, 'ticket_field');
      ctx.fields[f.chave_ref] = fid;
      rec('ticket_field', fid);
      log(`campo: ${disp(f.nome)} (${f.tipo}) -> ${fid}`);
      return out();
    }

    // ------------------------------------------------------------ formulário
    case 'form_create': {
      if (ctx.reusar && ctx.formId) { log(`formulário: ${disp(base.cliente)} já existe (${ctx.formId}); mantido`); return out(); }
      let sys: number[] = [90001, 90002];
      if (!c.dryRun) {
        const achado: Record<string, number> = {};
        for (const f of (await c.get('/ticket_fields.json')).ticket_fields || []) {
          if (f.type === 'tickettype' || f.type === 'priority') achado[f.type] = f.id;
        }
        sys = ['tickettype', 'priority'].filter((k) => k in achado).map((k) => achado[k]);
      }
      const ids = [...sys, ...passo.refs.map((ref) => campo(ctx, ref))];
      const nome = disp(base.cliente);
      const form: any = { name: nome, display_name: nome, active: true, end_user_visible: true, position: 9999, ticket_field_ids: ids };
      if (ctx.brandId) { form.in_all_brands = false; form.restricted_brand_ids = [ctx.brandId]; }
      const r = await c.post('/ticket_forms.json', { ticket_form: form });
      ctx.formId = id(r, 'ticket_form');
      rec('ticket_form', ctx.formId);
      log(`formulário: ${nome} -> ${ctx.formId} (visível em: ${ctx.brandId ? `marca ${ctx.brandId}` : 'todas as marcas'})`);
      return out();
    }

    case 'form_conditions': {
      const build = (ok: (p: string) => boolean) => passo.condicionais.filter((x) => ok(x.publico)).map((x) => ({
        parent_field_id: ctx.fields[x.campo_pai_ref] ?? null,
        value: ctx.fieldOptions[x.campo_pai_ref]?.[x.quando_valor] ?? x.quando_valor,
        child_fields: x.mostrar_refs.map((ref) => ({ id: ctx.fields[ref] ?? null, is_required: x.obrigatorios_refs.includes(ref) })),
      }));
      const eu = build((p) => p === 'usuario' || p === 'ambos');
      const ag = build((p) => p === 'agente' || p === 'ambos');
      if (eu.length || ag.length) {
        await c.put(`/ticket_forms/${ctx.formId}.json`, { ticket_form: { id: ctx.formId, end_user_conditions: eu, agent_conditions: ag } });
        log(`condicionais: ${eu.length} usuário / ${ag.length} agente`);
      }
      return out();
    }

    // ------------------------------------------------------------ gatilhos
    case 'trig_setup': {
      grupo(ctx, base.grupos[0]);
      let subj = 'via_id';
      if (!c.dryRun) {
        subj = 'current_via_id';
        try {
          const defs = (await c.get('/triggers/definitions.json')).definitions || {};
          const s = new Set([...(defs.conditions_all || []), ...(defs.conditions_any || [])].map((x: any) => x.subject));
          if (s.has('via_id')) subj = 'via_id';
          else if (s.has('current_via_id')) subj = 'current_via_id';
        } catch {
          /* igual ao Python: qualquer falha cai em current_via_id */
        }
      }
      ctx.chanSubject = subj;
      const catNome = catRoteamento();
      if (ctx.reusar && ctx.categoryIds[catNome]) { log(`categoria de gatilho: ${catNome} já existe; mantida`); return out(); }
      const r = await c.post('/trigger_categories', { trigger_category: { name: catNome } });
      const cid = id(r, 'trigger_category');
      ctx.categoryIds[catNome] = cid;
      rec('trigger_category', cid);
      log(`categoria de gatilho: ${catNome} -> ${cid}`);
      return out();
    }

    case 'trigger': {
      const t = passo.gatilho;
      const grupo0 = base.grupos[0];
      const gid = grupo(ctx, grupo0);
      const cid = ctx.categoryIds[catRoteamento()];
      const via = VIA_ID[t.canal];
      let nomeT = t.nome;
      for (const tok of ['1o grupo', '1º grupo', '1o Grupo', 'primeiro grupo', '1st group', '1er grupo']) nomeT = nomeT.split(tok).join(grupo0);
      if (t.copilot) nomeT += ' + Copilot';
      if (jaExiste(ctx, 'trigger', disp(nomeT))) { log(`gatilho: ${disp(nomeT)} já existe; mantido`); return out(); }
      // SEM condição de grupo vazio: o filtro é a marca da demo, para o gatilho
      // de uma demo não rotear tickets de outra marca do mesmo ambiente.
      if (!ctx.brandId) {
        log(`gatilho PULADO: ${disp(nomeT)} (marca da demo não criada; sem ela o gatilho rotearia tickets de todas as marcas)`);
        return out();
      }
      const all: object[] = [{ field: 'update_type', operator: 'is', value: 'Create' }];
      if (via !== undefined) all.push({ field: ctx.chanSubject || 'via_id', operator: 'is', value: via });
      all.push({ field: 'brand_id', operator: 'is', value: String(ctx.brandId) });
      const any: object[] = [];
      const actions: object[] = [
        { field: 'group_id', value: String(gid) },
        { field: 'priority', value: 'normal' },
        { field: 'type', value: 'question' },
      ];
      if (t.copilot) actions.push({ field: 'current_tags', value: 'agent_copilot_enabled' });
      const r = await c.post('/triggers.json', {
        trigger: { title: disp(nomeT), category_id: cid, active: true, actions, conditions: { all, any } },
      });
      rec('trigger', id(r, 'trigger'));
      log(`gatilho: ${disp(nomeT)} [criado + canal ${t.canal} (${ctx.chanSubject || 'via_id'}=${via}) + marca ${ctx.brandId}]`);
      return out();
    }

    // ------------------------------------------------------------ views
    case 'views_setup': {
      let sent: number | string | null = 'SENT';
      if (!c.dryRun) {
        sent = null;
        for (const f of (await c.get('/ticket_fields.json')).ticket_fields || []) {
          const t = String(f.title || '').toLowerCase();
          if (t.includes('sentiment') || t.includes('sentimento')) { sent = f.id; break; }
        }
      }
      ctx.sentId = sent;
      return out();
    }

    case 'view': {
      const v = passo.view;
      const b = viewBase(v.nome);
      if (b === 'Tickets com sentimento negativo' && !ctx.sentId) {
        log(`view PULADA: ${v.nome} (campo de sentimento/IA não encontrado neste ambiente)`);
        return out({ view: 'pulada' });
      }
      const cond = catalogo(ctx.sentId)[b] || condDoCriterio(v.criterio) || { all: [OPEN_LT, STYPE], any: [] };
      const titulo = viewTitulo(base.idioma, v.categoria, v.nome, b);
      if (jaExiste(ctx, 'view', titulo)) { log(`view: ${titulo} já existe; mantida`); return out({ view: 'pulada' }); }
      try {
        const r = await c.post('/views.json', {
          view: { title: titulo, active: true, conditions: { all: cond.all, any: cond.any }, execution: { columns: COLS } },
        });
        rec('view', id(r, 'view'));
        log(`view: ${titulo}`);
        return out({ view: 'ok' });
      } catch (e) {
        relancar(e);
        const ze = e as ZendeskError;
        log(`view FALHOU: ${titulo} -> HTTP ${ze.status}: ${ze.body.slice(0, 150)}`);
        return out({ view: 'falha' });
      }
    }

    case 'view_caso_uso': {
      const v = passo.view;
      const titulo = disp(v.nome);
      const pular = (motivo: string) => {
        log(`view de caso de uso PULADA: ${titulo} (${motivo})`);
        return out({ view: 'pulada' });
      };
      if (jaExiste(ctx, 'view', titulo)) { log(`view de caso de uso: ${titulo} já existe; mantida`); return out({ view: 'pulada' }); }
      // filtro: campo custom = opção (pelo value/tag criado, igual às condicionais)
      if (!v.campo_ref) return pular('coluna "Campo (Chave_ref)" vazia');
      if (!(v.campo_ref in ctx.fields)) return pular(`campo '${v.campo_ref}' não existe/não foi criado nesta execução`);
      const opcoes = ctx.fieldOptions[v.campo_ref];
      if (!opcoes) return pular(`campo '${v.campo_ref}' não é lista (dropdown)`);
      const tag = opcoes[v.valor];
      if (!tag) return pular(`valor '${v.valor}' não existe nas opções de '${v.campo_ref}'`);
      // colunas / agrupamento / ordenação: padrão -> nome do sistema; chave_ref -> id do campo
      const desconhecidas: string[] = [];
      const coluna = (item: string): string | number | null => {
        const k = item.trim();
        const padrao = COL_PADRAO[slug(k)];
        if (padrao) return padrao;
        if (k in ctx.fields) return ctx.fields[k];
        desconhecidas.push(k);
        return null;
      };
      const colunas = v.colunas.map(coluna).filter((x): x is string | number => x !== null);
      const agrupar = v.agrupar_por ? coluna(v.agrupar_por) : null;
      const ordenar = coluna(v.ordenar_por || 'atualizado');
      if (desconhecidas.length) return pular(`chave_ref inexistente em colunas/agrupamento/ordenação: ${desconhecidas.join(', ')}`);
      if (!ctx.brandId) return pular('marca da demo não criada; sem ela a view mostraria tickets de todas as marcas');
      // visibilidade: só os grupos da demo criados (ou reaproveitados) NESTA execução, pelos ids
      // guardados no ctx; nunca busca grupo por nome na instância, que é compartilhada entre demos
      const nomesGrupos = passo.grupos ?? Object.keys(ctx.groups);
      const comId = nomesGrupos.filter((n) => ctx.groups[n] !== undefined);
      const gids = comId.map((n) => ctx.groups[n]);
      if (!gids.length) {
        if (!ctx.vcuSemGrupos) {
          log('Views de caso de uso não criadas: nenhum grupo da demo disponível para restringir a visibilidade.');
          ctx.vcuSemGrupos = true;
        }
        return pular('nenhum grupo da demo disponível');
      }
      const faltam = nomesGrupos.filter((n) => ctx.groups[n] === undefined);
      if (faltam.length) {
        log(`ATENÇÃO: view ${titulo} restrita a ${gids.length} de ${nomesGrupos.length} grupos da demo (sem id nesta execução: ${faltam.map(disp).join(', ')})`);
      }
      const visivel = comId.map(disp).join(', ');

      const all: object[] = [
        statusCond(v.status),
        { field: 'brand_id', operator: 'is', value: String(ctx.brandId) },
        { field: `custom_fields_${ctx.fields[v.campo_ref]}`, operator: 'is', value: tag },
      ];
      const execution = (cf: (n: number) => string | number) => {
        const conv = (x: string | number) => (typeof x === 'number' ? cf(x) : x);
        const e: any = { columns: (colunas.length ? colunas : COLS).map(conv), sort_by: conv(ordenar ?? 'updated_at'), sort_order: 'desc' };
        if (agrupar !== null) { e.group_by = conv(agrupar); e.group_order = 'asc'; }
        return e;
      };
      // a API aceita o id numérico do campo; se recusar, tenta o formato custom_fields_<id>
      const enviar = (cf: (n: number) => string | number) => c.post('/views.json', {
        view: { title: titulo, active: true, conditions: { all, any: [] }, execution: execution(cf), restriction: { type: 'Group', ids: gids } },
      });
      const detalhe = `[status ${(all[0] as any).operator} ${(all[0] as any).value} + marca ${ctx.brandId} + `
        + `${v.campo_ref}=${tag}; colunas: ${v.colunas.join(', ') || 'padrão'}`
        + `${v.agrupar_por ? `; agrupar: ${v.agrupar_por}` : ''}; ordenar: ${v.ordenar_por} desc; visível para: ${visivel}]`;
      try {
        let r: any;
        try {
          r = await enviar((n) => n);
        } catch (e) {
          relancar(e);
          if ((e as ZendeskError).status !== 422) throw e;
          r = await enviar((n) => `custom_fields_${n}`);
        }
        rec('view', id(r, 'view'));
        log(`view de caso de uso: ${titulo} ${detalhe}`);
        return out({ view: 'ok' });
      } catch (e) {
        relancar(e);
        const ze = e as ZendeskError;
        log(`view de caso de uso FALHOU: ${titulo} -> HTTP ${ze.status}: ${ze.body.slice(0, 150)}`);
        return out({ view: 'falha' });
      }
    }

    // ------------------------------------------------------------ macros
    case 'macro': {
      const m = passo.macro;
      if (jaExiste(ctx, 'macro', disp(m.nome))) { log(`macro: ${disp(m.nome)} já existe; mantida`); return out(); }
      if (!m.status_ticket || !m.grupo_destino) {
        log(`AVISO: macro '${m.nome}' sem status e/ou grupo destino (regra: macros devem alterar status e grupo de atribuição)`);
      }
      const actions: object[] = [
        { field: 'comment_value_html', value: `<p>${m.mensagem}</p>` },
        { field: 'comment_mode_is_public', value: m.publico ? 'true' : 'false' },
      ];
      if (m.status_ticket) actions.push({ field: 'status', value: tokenStatus(m.status_ticket) });
      if (m.prioridade) actions.push({ field: 'priority', value: tokenPrioridade(m.prioridade) });
      if (m.grupo_destino) actions.push({ field: 'group', value: String(grupo(ctx, m.grupo_destino)) });
      const body: any = { macro: { title: disp(m.nome), active: true, actions } };
      const vids = m.grupo_visualizador ? [grupo(ctx, m.grupo_visualizador)] : Object.values(ctx.groups);
      if (vids.length) body.macro.restriction = { type: 'Group', id: vids[0], ids: vids };
      const r = await c.post('/macros.json', body);
      rec('macro', id(r, 'macro'));
      log(`macro: ${disp(m.nome)}`);
      return out();
    }

    // ------------------------------------------------------------ guide
    case 'guide_setup': {
      const idi = base.idioma;
      if (passo.logados) {
        log(`ATENÇÃO: ${passo.logados} artigo(s) desta demo são visíveis só para usuários logados. `
          + 'Para mostrá-los na demo, entre no Help Center com um usuário final.');
      }
      let loc: string = idi;
      let segs: Record<string, number> = { logado: 90, staff: 91 };
      let perm: number | null = 80;
      if (!c.dryRun) {
        try {
          const d = await c.get('/help_center/locales.json');
          const locais: string[] = (d.locales || []).map((x: any) => String(x).toLowerCase());
          const padrao = d.default_locale || idi;
          const w = idi.toLowerCase();
          if (locais.length) {
            if (locais.includes(w)) loc = w;
            else if (passo.exigirLocale) {
              const url = `https://${c.guideSub}.zendesk.com/hc/admin/language_settings`;
              log(`ATENÇÃO: ative o idioma '${idi}' no Help Center (Guide > Configurações > Idiomas) e clique em Continuar. `
                + 'Se continuar sem ativar, os artigos vão para outro idioma ativo.');
              return out({ pausa: { url } });
            } else {
              const b = w.split('-')[0];
              const cand = locais.find((x) => x === b || x.startsWith(`${b}-`));
              if (cand) { log(`locale: '${idi}' não habilitado; usando '${cand}' do Help Center`); loc = cand; }
              else { log(`locale: '${idi}' indisponível; usando default do Help Center '${padrao}'`); loc = padrao; }
            }
          }
        } catch (e) { relancar(e); }
        segs = {};
        try {
          for (const s of (await c.get('/help_center/user_segments.json')).user_segments || []) {
            const ut = String(s.user_type || '').toLowerCase();
            if (ut === 'signed_in_users' || ut === 'signed-in users') segs.logado = s.id;
            else if (ut === 'staff') segs.staff = s.id;
          }
        } catch (e) { relancar(e); }
        perm = null;
        try {
          for (const pg of (await c.get('/guide/permission_groups.json')).permission_groups || []) {
            if (String(pg.name || '').toLowerCase().includes('manage') || pg.built_in) { perm = pg.id; break; }
          }
        } catch (e) { relancar(e); }
      }
      const nomeCat = CATEGORIA_PADRAO[idi] ?? 'Geral';
      let cat: number | null = null;
      if (ctx.reusar && ctx.marcaReusada && !c.dryRun) {
        try {
          const ex = ((await c.get(`/help_center/${loc}/categories.json`)).categories || []).find((x: any) => x.name === nomeCat);
          if (ex) { ctx.guide = { loc, cat: ex.id, segs, perm }; log(`categoria: ${nomeCat} já existe (${ex.id}); mantida`); return out(); }
        } catch (e) { relancar(e); }
      }
      try {
        const r = await c.post(`/help_center/${loc}/categories.json`, { category: { name: nomeCat, locale: loc } });
        cat = id(r, 'category');
        rec('category', cat);
        log(`categoria: ${nomeCat} -> ${cat}`);
      } catch (e) {
        relancar(e);
        try {
          const cats = (await c.get(`/help_center/${loc}/categories.json`)).categories || [];
          if (cats.length) { cat = cats[0].id; log(`categoria existente reutilizada -> ${cat}`); }
        } catch (e2) { relancar(e2); }
        if (cat === null) log(`não foi possível criar categoria (HTTP ${(e as ZendeskError).status})`);
      }
      ctx.guide = { loc, cat, segs, perm };
      if (cat === null) { log('sem categoria - pulando Guide'); return out({ fimModulo: true }); }
      return out();
    }

    case 'section': {
      const g = ctx.guide!;
      if (ctx.reusar && ctx.marcaReusada && !c.dryRun) {
        try {
          const ex = ((await c.get(`/help_center/${g.loc}/sections.json?per_page=100`)).sections || []).find((x: any) => x.name === passo.titulo);
          if (ex) { ctx.sections[passo.titulo] = ex.id; log(`seção: ${passo.titulo} já existe; mantida`); return out(); }
        } catch (e) { relancar(e); }
      }
      const r = await c.post(`/help_center/${g.loc}/categories/${g.cat}/sections.json`,
        { section: { name: passo.titulo, locale: g.loc, position: 1 } });
      const sid = id(r, 'section');
      ctx.sections[passo.titulo] = sid;
      rec('section', sid);
      log(`seção: ${passo.titulo} -> ${sid}`);
      return out();
    }

    case 'article':
    case 'guia_article': {
      const g = ctx.guide!;
      const a = passo.artigo;
      const guia = passo.tipo === 'guia_article';
      const secao = guia ? SECAO_APRESENTACAO[base.idioma] ?? SECAO_APRESENTACAO['pt-br'] : a.secao_titulo;
      const sid = ctx.sections[secao];
      if (sid === undefined) { log(`artigo '${a.titulo}': seção '${a.secao_titulo}' não encontrada - pulando`); return out(); }
      const seg = guia ? g.segs.staff : a.acesso === 'logado' ? g.segs.logado : a.acesso === 'agente' ? g.segs.staff : undefined;
      const titulo = guia ? disp(a.titulo) : a.titulo;
      if (ctx.reusar && ctx.marcaReusada && !c.dryRun) {
        try {
          const ex = ((await c.get(`/help_center/${g.loc}/sections/${sid}/articles.json?per_page=100`)).articles || []).find((x: any) => x.title === titulo);
          if (ex) { log(`artigo: ${titulo} já existe; mantido`); return out(); }
        } catch (e) { relancar(e); }
      }
      if (!guia && a.acesso === 'logado' && (seg === undefined || seg === null)) {
        log(`ATENÇÃO: artigo '${titulo}': segmento "usuários conectados" não encontrado no Guide; o artigo fica visível para todos`);
      }
      const art: any = { title: titulo, body: a.corpo, locale: g.loc, draft: false };
      if (seg !== undefined && seg !== null) art.user_segment_id = seg;
      if (g.perm !== null && g.perm !== undefined) art.permission_group_id = g.perm;
      const r = await c.post(`/help_center/${g.loc}/sections/${sid}/articles.json`, { article: art });
      rec('article', id(r, 'article'));
      log(`artigo: ${titulo}`);
      if (guia) log('guia de apresentação: artigo interno (Agentes e admins) criado');
      return out();
    }

    case 'guia_section': {
      const g = ctx.guide!;
      const nome = SECAO_APRESENTACAO[base.idioma] ?? SECAO_APRESENTACAO['pt-br'];
      const r = await c.post(`/help_center/${g.loc}/categories/${g.cat}/sections.json`,
        { section: { name: nome, locale: g.loc, position: 9999 } });
      const sid = id(r, 'section');
      ctx.sections[nome] = sid;
      rec('section', sid);
      return out();
    }

    // ------------------------------------------------------------ tema
    case 'theme_start': {
      if (ctx.reusar && ctx.marcaReusada) { log('tema: marca já existia; tema atual mantido'); return out({ fimModulo: true }); }
      if (!ctx.brandId) { log('tema: sem marca criada - pulando'); return out({ fimModulo: true }); }
      if (c.dryRun) { log(`tema: (dry-run) importaria '${passo.arquivo}' na marca ${ctx.brandId}`); return out({ fimModulo: true }); }
      // redirect: 'manual' -> se algo exigir login, vem 3xx em vez da página de login com 200
      const zipResp = await fetch(new URL(`/zdcfg/temas/${encodeURIComponent(passo.arquivo)}`, origem),
        { signal: AbortSignal.timeout(15_000), redirect: 'manual', cache: 'no-store' });
      if (zipResp.status !== 200) {
        log(`tema: arquivo não encontrado '${passo.arquivo}' (HTTP ${zipResp.status}) - pulando`);
        return out({ fimModulo: true });
      }
      const zip = await zipResp.arrayBuffer();
      const cab = new Uint8Array(zip.slice(0, 4));
      if (cab[0] !== 0x50 || cab[1] !== 0x4b) {
        log(`tema: '${passo.arquivo}' não é um .zip válido (${zip.byteLength} bytes, ${zipResp.headers.get('content-type')}) - pulando`);
        return out({ fimModulo: true });
      }
      const r = await c.post('/guide/theming/jobs/themes/imports', { job: { attributes: { brand_id: String(ctx.brandId), format: 'zip' } } });
      const job = r.job || r;
      const data = job.data || {};
      const upload = data.upload || {};
      if (!upload.url) { log(`tema: resposta inesperada ao criar job -> ${JSON.stringify(r).slice(0, 300)}`); return out({ fimModulo: true }); }
      ctx.theme = { jobId: job.id ?? null, themeId: data.theme_id ?? null };
      log(`tema: job de import criado (${job.id}); theme_id=${data.theme_id}; enviando .zip...`);
      const fd = new FormData();
      for (const [k, v] of Object.entries(upload.parameters || {})) fd.append(k, String(v));
      fd.append('file', new Blob([zip], { type: 'application/zip' }), passo.arquivo);
      const up = await fetch(upload.url, { method: 'POST', body: fd, signal: AbortSignal.timeout(25_000) });
      log(`tema: upload HTTP ${up.status}`);
      if (up.status >= 400) { log(`tema: falha no upload -> ${(await up.text()).slice(0, 300)}`); return out({ fimModulo: true }); }
      return out();
    }

    case 'theme_poll': {
      const t = ctx.theme!;
      const j = (await c.get(`/guide/theming/jobs/${t.jobId}`)).job || {};
      const tid = j.data?.theme_id;
      if (tid) t.themeId = tid;
      if (j.status === 'completed' || j.status === 'failed') {
        log(`tema: job ${j.status}`);
        if (j.status === 'failed') { log(`tema: erros -> ${JSON.stringify(j.errors)}`); return out({ fimModulo: true }); }
        return out();
      }
      return out({ denovo: true });
    }

    case 'theme_publish': {
      const t = ctx.theme!;
      if (!t.themeId) { log('tema: não obtive theme_id (verifique o job na tela)'); return out(); }
      rec('theme', t.themeId);
      try {
        const pub = await c.post(`/guide/theming/themes/${t.themeId}/publish`, {});
        const live = pub.theme?.live;
        log(`tema: importado e PUBLICADO (live=${live === undefined ? 'None' : live ? 'True' : 'False'}) -> ${t.themeId}`);
      } catch (e) {
        relancar(e);
        log(`tema: importado -> ${t.themeId} (falha ao publicar; defina como ativo na tela; HTTP ${(e as ZendeskError).status})`);
      }
      return out();
    }

    // ------------------------------------------------------------ SLA
    case 'sla': {
      if (jaExiste(ctx, 'sla', disp(`SLA ${passo.grupo}`))) { log(`GROUP SLA: ${disp(`SLA ${passo.grupo}`)} já existe; mantido`); return out(); }
      const gid = grupo(ctx, passo.grupo);
      const metrics = Object.entries(passo.alvos).map(([p, t]) => ({ priority: p, metric: 'group_ownership_time', target: t, business_hours: false }));
      const r = await c.post('/group_slas/policies.json', {
        group_sla_policy: {
          title: disp(`SLA ${passo.grupo}`),
          description: `Group SLA da demo para ${passo.grupo}`,
          position: passo.pos,
          filter: { all: [{ field: 'group_id', operator: 'includes', value: [gid] }], any: [] },
          policy_metrics: metrics,
        },
      });
      rec('group_sla_policy', id(r, 'group_sla_policy'));
      log(`GROUP SLA: ${disp(`SLA ${passo.grupo}`)} (posse do grupo ${passo.grupo})`);
      return out();
    }

    // ------------------------------------------------------------ programação
    case 'schedule_create': {
      if (jaExiste(ctx, 'schedule', disp(passo.nome))) { log(`programação: ${passo.nome} já existe; mantida`); return out({ fimModulo: true }); }
      const r = await c.post('/business_hours/schedules.json', { schedule: { name: disp(passo.nome), time_zone: 'Brasilia' } });
      ctx.scheduleId = id(r, 'schedule');
      rec('schedule', ctx.scheduleId);
      log(`programação: ${passo.nome} -> ${ctx.scheduleId}`);
      return out();
    }

    case 'schedule_workweek': {
      const sc = passo.programacao;
      const di = DIAS[sc.dia_inicio] ?? 1;
      const df = DIAS[sc.dia_fim] ?? 5;
      const hi = Math.max(0, Math.trunc(sc.hora_inicio));
      const hf = Math.trunc(sc.hora_fim);
      const full = hf <= hi || hf >= 24;
      const intervals: object[] = [];
      for (let d = di; d <= df; d++) {
        const b = d * 1440;
        const start = b + (full ? 0 : hi * 60);
        const end = b + (full ? 1439 : hf * 60);
        if (end > start) intervals.push({ start_time: start, end_time: end });
      }
      if (intervals.length) {
        try {
          await c.put(`/business_hours/schedules/${ctx.scheduleId}/workweek.json`, { workweek: { intervals } });
          log(`programação: workweek aplicado (${full ? '24h' : `${hi}h-${hf}h`})`);
        } catch (e) {
          relancar(e);
          log(`programação: workweek não aplicado (HTTP ${(e as ZendeskError).status}); horário padrão mantido`);
        }
      }
      return out();
    }

    case 'holiday': {
      const h = passo.feriado;
      const p2 = (n: number) => String(n).padStart(2, '0');
      const start = `${h.ano}-${p2(h.mes)}-${p2(h.dia_inicio)}`;
      const end = `${h.ano}-${p2(h.mes)}-${p2(h.dia_fim)}`;
      try {
        await c.post(`/business_hours/schedules/${ctx.scheduleId}/holidays.json`, { holiday: { name: h.nome, start_date: start, end_date: end } });
        log(`feriado: ${h.nome} (${start}..${end})`);
      } catch (e) {
        relancar(e);
        log(`feriado '${h.nome}' não criado (HTTP ${(e as ZendeskError).status})`);
      }
      return out();
    }

    // ------------------------------------------------------------ memberships
    case 'memb_staff': {
      const gids = Object.values(ctx.groups);
      if (!gids.length) return out({ fimModulo: true });
      let staff: number[] = [1, 2, 3];
      if (!c.dryRun) {
        const users: any[] = [];
        let url: string | null = '/users.json?role[]=agent&role[]=admin&per_page=100';
        while (url) {
          const j: any = await c.get(url);
          users.push(...(j.users || []));
          url = j.next_page || null;
        }
        staff = users.filter((u) => !u.suspended).map((u) => u.id);
      }
      if (!staff.length) { log('membership: nenhum agente/admin encontrado'); return out({ fimModulo: true }); }
      ctx.staff = staff;
      log(`membership: ${staff.length} agentes/admins x ${gids.length} grupos = ${staff.length * gids.length} vinculos`);
      return out();
    }

    case 'memb_batch': {
      const gids = Object.values(ctx.groups);
      const vinc = (ctx.staff || []).flatMap((u) => gids.map((g) => ({ user_id: u, group_id: g, default: false })));
      const lote = vinc.slice(passo.lote * 100, passo.lote * 100 + 100);
      try {
        await c.post('/group_memberships/create_many.json', { group_memberships: lote });
        return out({ membCriados: lote.length });
      } catch (e) {
        relancar(e);
        const ze = e as ZendeskError;
        log(`membership: lote falhou HTTP ${ze.status}: ${ze.body.slice(0, 120)}`);
        return out({ membCriados: 0 });
      }
    }
  }
  throw new Error(`passo desconhecido: ${(passo as any).tipo}`);
}

// ---------------------------------------------------------------- rollback
const DELETE: Record<string, string | null> = {
  user: null,
  schedule: '/business_hours/schedules/{id}.json',
  sla_policy: '/slas/policies/{id}.json',
  group_sla_policy: '/group_slas/policies/{id}.json',
  theme: '/guide/theming/themes/{id}',
  article: null,
  section: null,
  view: '/views/{id}.json',
  macro: '/macros/{id}.json',
  trigger: '/triggers/{id}.json',
  trigger_category: '/trigger_categories/{id}',
  ticket_form: '/ticket_forms/{id}.json',
  ticket_field: '/ticket_fields/{id}.json',
  group: '/groups/{id}.json',
  brand: '/brands/{id}.json',
};

/** Remove UM recurso; true = removido (ou nada a remover). Porte de _del_one. */
export async function removerUm(c: ZendeskClient, kind: string, rid: number | string, log: (m: string) => void): Promise<boolean> {
  // `kind` e `rid` vêm do navegador (lista de criados): o id entra no caminho
  // do DELETE, então só aceita ids simples (números ou UUID dos temas).
  if (!/^[A-Za-z0-9-]{1,64}$/.test(String(rid))) {
    log(`! id inválido para ${kind}: recusado`);
    return false;
  }
  try {
    if (kind === 'brand') {
      try { await c.put(`/brands/${rid}.json`, { brand: { active: false } }); } catch (e) { relancar(e); }
      await c.delete(`/brands/${rid}.json`);
      log(`- removido brand ${rid}`);
      return true;
    }
    const p = Object.prototype.hasOwnProperty.call(DELETE, kind) ? DELETE[kind] : null;
    if (!p) { log(`(mantido) ${kind} ${rid}`); return true; }
    await c.delete(p.replace('{id}', String(rid)));
    log(`- removido ${kind} ${rid}`);
    return true;
  } catch (e) {
    relancar(e);
    log(`! falha ao remover ${kind} ${rid}: ${(e as ZendeskError).status}`);
    return false;
  }
}
