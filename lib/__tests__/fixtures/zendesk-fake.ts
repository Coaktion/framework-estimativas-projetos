/**
 * Zendesk simulado para os testes do ZD Auto Config: substitui o fetch global,
 * responde a partir de um estado em memória e grava todas as requisições.
 */
type Obj = Record<string, any>;

export type Estado = {
  me: Obj | null; // null = 401
  brands: Obj[]; ticket_forms: Obj[]; ticket_fields: Obj[]; groups: Obj[]; triggers: Obj[];
  trigger_categories: Obj[]; macros: Obj[]; views: Obj[]; group_sla_policies: Obj[]; schedules: Obj[];
  installations: Obj[];
  tickets_por_grupo: Record<string, number>;
  /** Idiomas ativos do Help Center (/help_center/locales.json). */
  locales?: string[];
};

export type Req = { method: string; path: string; status: number };

/** Coleções: caminho da API -> chave do estado e chave singular. */
const COLECOES: Record<string, [keyof Estado, string]> = {
  brands: ['brands', 'brand'],
  ticket_forms: ['ticket_forms', 'ticket_form'],
  ticket_fields: ['ticket_fields', 'ticket_field'],
  groups: ['groups', 'group'],
  triggers: ['triggers', 'trigger'],
  trigger_categories: ['trigger_categories', 'trigger_category'],
  macros: ['macros', 'macro'],
  views: ['views', 'view'],
  'group_slas/policies': ['group_sla_policies', 'group_sla_policy'],
  'business_hours/schedules': ['schedules', 'schedule'],
};

export function estadoDemo71(): Estado {
  return {
    me: { id: 9, role: 'admin', name: 'Admin', email: 'admin@x.com' },
    brands: [
      { id: 1, name: '71🌐 Demo', subdomain: 'zddemo71', active: true, default: false },
      { id: 2, name: '710 Outra demo', active: true, default: false },
      { id: 3, name: 'Matriz', active: true, default: true },
      { id: 4, name: '071 antigo', active: false, default: false },
    ],
    ticket_forms: [
      { id: 11, name: '71🌐 Demo', active: true, default: false },
      { id: 12, name: '7 Demo', active: true, default: false },
      { id: 13, name: 'Padrão', active: true, default: true },
      { id: 14, name: '71 Formulário padrão', active: true, default: true },
    ],
    ticket_fields: [
      { id: 21, title: '71🌐 Motivo do contato', removable: true, active: true },
      { id: 22, title: '17 X', removable: true },
      { id: 23, title: '71 Assunto', removable: false },
      { id: 24, title: '71🌐 Campo em uso', removable: true, active: true },
      { id: 25, title: '  071 Campo antigo', removable: true, active: false },
    ],
    groups: [
      { id: 31, name: '71🌐 N1 - Atendimento', default: false },
      { id: 32, name: '710 N1', default: false },
      { id: 33, name: 'Suporte', default: true },
    ],
    triggers: [
      { id: 40, title: 'Notificar solicitante', category_id: 52, active: true, conditions: { all: [], any: [] } },
      { id: 41, title: '71🌐 [Roteamento] Web', category_id: 51, active: true,
        conditions: { all: [{ field: 'brand_id', operator: 'is', value: '1' }], any: [] } },
      { id: 42, title: '71 Gatilho inativo', category_id: 51, active: false, conditions: { all: [], any: [] } },
      { id: 43, title: 'Outro gatilho da marca', category_id: 52, active: true,
        conditions: { all: [], any: [{ field: 'brand_id', operator: 'is', value: '1' }] } },
      { id: 44, title: 'Gatilho sem código', category_id: 53, active: true, conditions: { all: [], any: [] } },
      { id: 45, title: '7 Demo gatilho', category_id: 52, active: true, conditions: { all: [], any: [] } },
      { id: 46, title: '710 Gatilho', category_id: 52, active: true,
        conditions: { all: [{ field: 'ticket_form_id', operator: 'is', value: '12' }], any: [] } },
    ],
    trigger_categories: [
      { id: 51, name: '71🌐 Demo - Roteamento' },
      { id: 52, name: 'Geral' },
      { id: 53, name: '71 Categoria compartilhada' },
      { id: 54, name: '710 Demo - Roteamento' },
      { id: 55, name: '071 Categoria vazia' },
    ],
    macros: [
      { id: 61, title: '71🌐 Responder', active: true },
      { id: 62, title: '71 Macro inativa', active: false },
      { id: 63, title: '710 Macro', active: true },
    ],
    views: [
      { id: 71, title: '71🌐 🛵 Delivery rápido — abertas', active: true,
        conditions: { all: [{ field: 'brand_id', operator: 'is', value: '1' }], any: [] } },
      { id: 72, title: 'Tickets por status::Novos', active: true, conditions: { all: [], any: [] } },
      { id: 73, title: 'Tickets por status::🆕 Novos', active: true, restriction: { type: 'Group', id: 31, ids: [31] },
        conditions: { all: [], any: [] } },
      { id: 74, title: 'View mista', active: true, restriction: { type: 'Group', id: 31, ids: [31, 33] },
        conditions: { all: [], any: [] } },
    ],
    group_sla_policies: [{ id: 81, title: '71🌐 SLA N1' }, { id: 82, title: 'SLA Outro' }],
    schedules: [{ id: 91, name: '71🌐 Comercial' }, { id: 92, name: 'Padrão' }],
    installations: [
      { id: 101, app_id: 5, settings: { name: 'App da demo' }, group_restrictions: [31] },
      { id: 102, app_id: 6, settings: { name: 'App geral' }, group_restrictions: [] },
    ],
    tickets_por_grupo: { 31: 5 },
  };
}

export class ZendeskFake {
  reqs: Req[] = [];
  /** "DELETE /ticket_fields/24.json" -> status a devolver. */
  falhas: Record<string, number> = {};
  /** Devolve 429 (com Retry-After) uma vez para estes pedidos. */
  limiteUmaVez: Record<string, number> = {};
  /** "MÉTODO /caminho" -> quantas requisições passam antes de começar a falhar (422). */
  falharApos: Record<string, number> = {};
  private original = globalThis.fetch;
  private proxId = 5000;
  /** Corpos dos POSTs, por caminho. */
  posts: { path: string; body: any }[] = [];

  constructor(public estado: Estado, public pagina = 3) {}

  instalar() {
    globalThis.fetch = (async (input: any, init?: any) => this.responder(String(input), init || {})) as any;
    return this;
  }
  desinstalar() { globalThis.fetch = this.original; }

  get escritas() { return this.reqs.filter((r) => r.method !== 'GET'); }
  get deletes() { return this.reqs.filter((r) => r.method === 'DELETE' && r.status < 300).map((r) => r.path); }

  private resp(status: number, body?: unknown, headers: Record<string, string> = {}) {
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }

  private responder(url: string, init: any): Response {
    const u = new URL(url);
    const method = String(init.method || 'GET').toUpperCase();
    const path = u.pathname.replace(/^\/api\/v2/, '');
    const chave = `${method} ${path}`;
    const r = this.rotear(method, path, u, init, chave);
    this.reqs.push({ method, path, status: r.status });
    return r;
  }

  private rotear(method: string, path: string, u: URL, init: any, chave: string): Response {
    if (this.limiteUmaVez[chave]) {
      const s = this.limiteUmaVez[chave];
      delete this.limiteUmaVez[chave];
      return this.resp(429, { error: 'rate limited' }, { 'Retry-After': String(s) });
    }
    if (this.falharApos[chave] !== undefined) {
      if (this.falharApos[chave] <= 0) return this.resp(422, { error: 'RecordInvalid', description: 'falha simulada' });
      this.falharApos[chave] -= 1;
    }
    if (this.falhas[chave]) return this.resp(this.falhas[chave], { error: 'RecordInvalid', description: 'Campo em uso em outro formulário' });

    const e = this.estado;
    if (path === '/users/me.json') return e.me ? this.resp(200, { user: e.me }) : this.resp(401, { error: 'Couldn\'t authenticate you' });
    if (path === '/search/count.json') {
      const m = /group:(\d+)/.exec(u.searchParams.get('query') || '');
      return this.resp(200, { count: m ? e.tickets_por_grupo[m[1]] ?? 0 : 0 });
    }
    if (path === '/apps/installations.json') return this.resp(200, { installations: e.installations });
    if (path === '/help_center/locales.json') {
      return e.locales ? this.resp(200, { locales: e.locales, default_locale: e.locales[0] }) : this.resp(404, { error: 'sem Help Center' });
    }
    // Help Center: segmentos embutidos, grupo de permissão e criação de categoria/seção/artigo
    if (path === '/help_center/user_segments.json') {
      return this.resp(200, { user_segments: [
        { id: 360, name: 'Usuários conectados', user_type: 'signed_in_users', built_in: true },
        { id: 361, name: 'Agentes e administradores', user_type: 'staff', built_in: true },
      ] });
    }
    if (path === '/guide/permission_groups.json') return this.resp(200, { permission_groups: [{ id: 50, name: 'Admins', built_in: true }] });
    const hc = /^\/help_center\/[^/]+\/(?:categories|sections)(?:\/\d+\/(sections|articles))?(\.json)?$/.exec(path)
      ?? /^\/help_center\/[^/]+\/(categories)\.json$/.exec(path);
    if (hc && method === 'GET') return this.resp(200, { categories: [], sections: [], articles: [] });
    if (hc && method === 'POST') {
      const corpo = JSON.parse(init.body || '{}');
      this.posts.push({ path, body: corpo });
      const um = path.endsWith('/articles.json') ? 'article' : path.endsWith('/sections.json') ? 'section' : 'category';
      return this.resp(201, { [um]: { ...(corpo[um] || {}), id: ++this.proxId } });
    }

    // categorias de gatilho: paginação por cursor
    if (path === '/trigger_categories' && method === 'GET') {
      const depois = Number(u.searchParams.get('page[after]') || 0);
      const lote = e.trigger_categories.slice(depois, depois + 2);
      const has_more = depois + 2 < e.trigger_categories.length;
      const prox = new URL(u.toString());
      prox.searchParams.set('page[after]', String(depois + 2));
      return this.resp(200, { trigger_categories: lote, meta: { has_more }, links: { next: has_more ? prox.toString() : null } });
    }

    for (const [base, [k, um]] of Object.entries(COLECOES)) {
      const lista = e[k] as Obj[];
      if ((path === `/${base}.json` || path === `/${base}`) && method === 'POST') {
        const corpo = JSON.parse(init.body || '{}');
        this.posts.push({ path, body: corpo });
        const novo = { ...(corpo[um] || {}), id: ++this.proxId };
        lista.push(novo);
        return this.resp(201, { [um]: novo });
      }
      if (path === `/${base}.json` && method === 'GET') {
        let itens = lista;
        const cat = u.searchParams.get('category_id');
        if (cat) itens = itens.filter((x) => String(x.category_id) === cat);
        const pag = Number(u.searchParams.get('page') || 1);
        const lote = itens.slice((pag - 1) * this.pagina, pag * this.pagina);
        let next_page: string | null = null;
        if (pag * this.pagina < itens.length) {
          const prox = new URL(u.toString());
          prox.searchParams.set('page', String(pag + 1));
          next_page = prox.toString();
        }
        return this.resp(200, { [k === 'group_sla_policies' ? 'group_sla_policies' : k]: lote, next_page });
      }
      const m = new RegExp(`^/${base.replace('/', '\\/')}/(\\d+)(\\.json)?$`).exec(path);
      if (m) {
        const id = Number(m[1]);
        const i = lista.findIndex((x) => x.id === id);
        if (i < 0) return this.resp(404, { error: 'RecordNotFound' });
        if (method === 'GET') return this.resp(200, { [um]: lista[i] });
        if (method === 'DELETE') { lista.splice(i, 1); return this.resp(204); }
        if (method === 'PUT') {
          const corpo = JSON.parse(init.body || '{}');
          Object.assign(lista[i], corpo[um] || {});
          return this.resp(200, { [um]: lista[i] });
        }
      }
    }
    return this.resp(404, { error: `rota não simulada: ${method} ${path}` });
  }
}
