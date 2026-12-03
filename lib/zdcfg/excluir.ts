/**
 * Excluir demo por código — parte compartilhada entre navegador e servidor
 * (porte de apagar_codigo.py). Não importe nada de Node aqui.
 *
 * Um item pertence ao código N quando o nome começa com N (aceitando zeros à
 * esquerda e espaços antes) e o caractere seguinte NÃO é dígito:
 *   71 casa com "71🌐 Demo", "71 Demo - Roteamento", "071 antigo";
 *   71 NÃO casa com "710 X", "7 Demo", "17 X".
 */

/** Tipos que a exclusão apaga, NA ORDEM de exclusão (dependências). */
export const ORDEM_EXCLUSAO = [
  'trigger', 'trigger_category', 'macro', 'view', 'ticket_form', 'ticket_field',
  'group_sla', 'schedule', 'group', 'brand',
] as const;
export type TipoExclusao = (typeof ORDEM_EXCLUSAO)[number];

/** Leituras do plano, na ordem em que a tela chama (cada uma é uma chamada curta ao servidor). */
export const LEITURAS = [
  'acesso', 'brand', 'ticket_form', 'ticket_field', 'group', 'trigger', 'trigger_category',
  'macro', 'view', 'group_sla', 'schedule', 'apps',
] as const;
export type Leitura = (typeof LEITURAS)[number];

export type ItemExclusao = { tipo: TipoExclusao; id: number | string; nome: string; inativo?: boolean; detalhe?: string };
export type Relacionado = { tipo: 'trigger' | 'view'; id: number | string; nome: string; motivo: string };

/** Ids já encontrados nas leituras anteriores (só classificam; o servidor revalida antes de apagar). */
export type IdsDemo = { brands: string[]; forms: string[]; groups: string[] };

/** Resposta de uma leitura do plano. */
export type RespostaLeitura = {
  itens: ItemExclusao[];
  /** Objetos exatamente como a API devolveu (vão para o backup). */
  brutos: unknown[];
  relacionados?: Relacionado[];
  avisos?: string[];
  /** Operação inteira bloqueada (ex.: marca padrão casa com o código). */
  bloqueio?: string;
  /** Leitura "acesso": quem está conectado. */
  conectado?: string;
};

export type PlanoExclusao = {
  codigo: number;
  subdominio: string;
  conectado: string;
  itens: Record<TipoExclusao, ItemExclusao[]>;
  brutos: Record<string, unknown[]>;
  relacionados: Relacionado[];
  avisos: string[];
  bloqueio?: string;
};

/** Nome singular, para o log ("apagado gatilho X"). */
export const NOME_TIPO: Record<TipoExclusao, string> = {
  trigger: 'gatilho', trigger_category: 'categoria de gatilho', macro: 'macro', view: 'view',
  ticket_form: 'formulário', ticket_field: 'campo', group_sla: 'Group SLA', schedule: 'programação',
  group: 'grupo', brand: 'marca',
};

/**
 * Código digitado -> número (1 a 4 dígitos, diferente de zero). Devolve null se inválido.
 * "071" vale 71 (a regra já aceita zeros à esquerda no nome).
 */
export function validarCodigo(v: unknown): number | null {
  const s = String(v ?? '').trim();
  if (!/^\d{1,4}$/.test(s)) return null;
  const n = parseInt(s, 10);
  return n > 0 ? n : null;
}

export function casaCodigo(nome: unknown, codigo: number): boolean {
  if (!Number.isInteger(codigo) || codigo <= 0) return false;
  return new RegExp(`^\\s*0*${codigo}(?!\\d)`).test(String(nome ?? ''));
}

export const planoVazio = (codigo: number, subdominio: string): PlanoExclusao => ({
  codigo, subdominio, conectado: '',
  itens: Object.fromEntries(ORDEM_EXCLUSAO.map((t) => [t, []])) as unknown as Record<TipoExclusao, ItemExclusao[]>,
  brutos: {}, relacionados: [], avisos: [],
});

export const totalItens = (p: PlanoExclusao) => ORDEM_EXCLUSAO.reduce((n, t) => n + p.itens[t].length, 0);

/** Fila de exclusão na ordem de dependências. */
export const filaExclusao = (p: PlanoExclusao): ItemExclusao[] => ORDEM_EXCLUSAO.flatMap((t) => p.itens[t]);

export function idsDemo(p: PlanoExclusao): IdsDemo {
  return {
    brands: p.itens.brand.map((x) => String(x.id)),
    forms: p.itens.ticket_form.map((x) => String(x.id)),
    groups: p.itens.group.map((x) => String(x.id)),
  };
}

/**
 * Uma view é da demo quando o título casa com o código OU quando tudo que a liga
 * a marca/formulário/grupo aponta só para itens da demo (restrição aos grupos da
 * demo, ou condições de marca/formulário/grupo da demo). Se ela cita a demo mas
 * também outros itens, é "relacionada": aviso, não exclusão.
 */
export function classificarView(v: any, codigo: number, ids: IdsDemo): 'demo' | 'relacionada' | null {
  if (casaCodigo(v?.title, codigo)) return 'demo';
  const conds: any[] = [...(v?.conditions?.all || []), ...(v?.conditions?.any || [])];
  const refs: boolean[] = [];
  for (const c of conds) {
    const val = String(c?.value ?? '');
    if (c?.field === 'brand_id') refs.push(ids.brands.includes(val));
    else if (c?.field === 'ticket_form_id') refs.push(ids.forms.includes(val));
    else if (c?.field === 'group_id' && /^\d+$/.test(val)) refs.push(ids.groups.includes(val));
  }
  const r = v?.restriction;
  if (r && r.type === 'Group') {
    const gids: string[] = (r.ids && r.ids.length ? r.ids : [r.id])
      .filter((x: unknown) => x !== null && x !== undefined).map(String);
    for (const g of gids) refs.push(ids.groups.includes(g));
  }
  if (!refs.some(Boolean)) return null;
  return refs.every(Boolean) ? 'demo' : 'relacionada';
}

/** Gatilho de OUTRO nome que aponta para marca/formulário da demo (vai ficar quebrado). */
export function gatilhoRelacionado(t: any, ids: IdsDemo): string | null {
  const conds: any[] = [...(t?.conditions?.all || []), ...(t?.conditions?.any || [])];
  for (const c of conds) {
    const v = String(c?.value ?? '');
    if (c?.field === 'brand_id' && ids.brands.includes(v)) return `marca ${v}`;
    if (c?.field === 'ticket_form_id' && ids.forms.includes(v)) return `formulário ${v}`;
  }
  return null;
}
