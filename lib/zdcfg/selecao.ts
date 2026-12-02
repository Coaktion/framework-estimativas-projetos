/**
 * Seções que a tela deixa escolher (porte de _secoes_status / _aplicar_selecao).
 */
import type { Blueprint } from './blueprint';

export type SecaoKey =
  | 'marca' | 'grupos' | 'campos_ticket' | 'condicionais' | 'gatilhos' | 'macros' | 'guide'
  | 'sla' | 'views' | 'views_caso_uso' | 'campos_usuario' | 'campos_org' | 'programacao' | 'feriados';

/** Seções que também têm escolha item a item (um checkbox por linha da planilha). */
export type SecaoComItens = 'gatilhos' | 'views_caso_uso';
export type ItemSecao = { label: string; detalhe?: string };

export type Secao = {
  key: SecaoKey; label: string; default: boolean; presente: boolean; qtd: number; itens?: ItemSecao[];
};

/** Escolha item a item: índice na lista da planilha -> marcado. Ausente = todos marcados. */
export type EscolhaItens = Partial<Record<SecaoComItens, boolean[]>>;

export function secoesStatus(bp: Blueprint): Secao[] {
  const g = bp.grupos.length;
  const vcu = bp.views_caso_uso ?? [];
  const cat: [SecaoKey, string, boolean, boolean, number, ItemSecao[]?][] = [
    ['marca', 'Marca + Help Center', true, bp.marca !== null, bp.marca ? 1 : 0],
    ['grupos', 'Grupos', true, g > 0, g],
    ['campos_ticket', 'Campos de ticket + formulario', true, bp.campos_ticket.length > 0, bp.campos_ticket.length],
    ['condicionais', 'Campos condicionais', true, bp.condicionais.length > 0, bp.condicionais.length],
    ['gatilhos', 'Gatilhos padrao', true, bp.gatilhos_padrao.length > 0, bp.gatilhos_padrao.length,
      bp.gatilhos_padrao.map((x) => ({ label: x.nome, detalhe: x.canal + (x.copilot ? ' + Copilot' : '') }))],
    ['macros', 'Macros', true, bp.macros.length > 0, bp.macros.length],
    ['guide', 'Help Center: secoes + artigos + guia', true,
      Boolean(bp.guide_secoes.length || bp.guide_artigos.length || bp.guia_apresentacao), bp.guide_artigos.length],
    ['sla', 'Group SLA (por grupo)', true, bp.sla !== null, bp.sla ? g : 0],
    ['views_caso_uso', 'Views de caso de uso', true, vcu.length > 0, vcu.length,
      vcu.map((x) => ({ label: x.nome, detalhe: `${x.campo_ref} = ${x.valor}` }))],
    ['views', 'Views padrao', false, bp.views.length > 0, bp.views.length],
    ['campos_usuario', 'Campos de usuario', false, bp.campos_usuario.length > 0, bp.campos_usuario.length],
    ['campos_org', 'Campos de organizacao', false, bp.campos_org.length > 0, bp.campos_org.length],
    ['programacao', 'Programacao (horario comercial)', false, bp.programacao !== null, bp.programacao ? 1 : 0],
    ['feriados', 'Feriados', false, bp.feriados.length > 0, bp.feriados.length],
  ];
  return cat.map(([key, label, d, presente, qtd, itens]) => ({ key, label, default: d, presente, qtd, ...(itens ? { itens } : {}) }));
}

/** Mantém só o que estiver marcado. Devolve uma CÓPIA (o original fica intacto). */
export function aplicarSelecao(
  bp: Blueprint, escolhas: Partial<Record<SecaoKey, boolean>>, itens: EscolhaItens = {},
): Blueprint {
  const e: Record<string, boolean> = Object.fromEntries(secoesStatus(bp).map((s) => [s.key, s.default]));
  for (const [k, v] of Object.entries(escolhas || {})) e[k] = Boolean(v);
  const b: Blueprint = JSON.parse(JSON.stringify(bp));
  b.views_caso_uso = b.views_caso_uso ?? [];
  const marcados = <T>(lista: T[], sel?: boolean[]) => (sel ? lista.filter((_, i) => sel[i] !== false) : lista);
  if (!e.marca) b.marca = null;
  if (!e.grupos) b.grupos = [];
  if (!e.campos_ticket) b.campos_ticket = [];
  if (!e.condicionais) b.condicionais = [];
  b.gatilhos_padrao = e.gatilhos ? marcados(b.gatilhos_padrao, itens.gatilhos) : [];
  if (!e.macros) b.macros = [];
  if (!e.guide) { b.guide_secoes = []; b.guide_artigos = []; b.guia_apresentacao = null; }
  if (!e.sla) b.sla = null;
  if (!e.views) b.views = [];
  b.views_caso_uso = e.views_caso_uso ? marcados(b.views_caso_uso, itens.views_caso_uso) : [];
  if (!e.campos_usuario) b.campos_usuario = [];
  if (!e.campos_org) b.campos_org = [];
  if (!e.programacao) b.programacao = null;
  if (!e.feriados) b.feriados = [];
  return b;
}
