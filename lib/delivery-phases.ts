/**
 * Faseamento do projeto (Fase 1, Fase 2… Fase N).
 *
 * O mesmo projeto pode ser entregue em várias fases. As fases NÃO mexem no
 * cálculo: só agrupam as linhas que já contam hora. Tudo fica no JSON `data`
 * da versão, sem coluna nova:
 *  - `__phaseCount`             número de fases (ausente = 1);
 *  - `item_phase_{id}`          fase de um item da biblioteca;
 *  - `custom_pkg_…_phase`       fase de um pacote personalizado;
 *  - `phase` em cada app do `marketplace_apps`.
 *
 * O valor gravado pode ser (ver parsePhaseAssignment):
 *  - "2"                  uma fase só (vazio = Fase 1);
 *  - "all"                todas as fases, com as horas divididas em partes iguais;
 *  - "split:1=3;2=2"      dividido por fase: a quantidade em cada fase. As horas
 *                         do item vão para cada fase na proporção da quantidade.
 *
 * Linha sem fase, ou com fase acima do número atual de fases, fica na Fase 1.
 *
 * Não confundir com `CalcLine.phase` (fase de serviço: Workshop, Setup,
 * Treinamento…), que é outra coisa.
 */
import { lineEligibility, normalizePhase, type CalcLine, type CalcResult, type ShareKey } from './framework-calc';

export const PHASE_COUNT_KEY = '__phaseCount';
export const MAX_DELIVERY_PHASES = 8;

/** Número de fases salvo na versão (1 a 8; qualquer outra coisa vira 1). */
export function normalizePhaseCount(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, MAX_DELIVERY_PHASES);
}

/** Chave, no `data` da versão, da fase de um item da biblioteca. */
export function itemPhaseKey(packageId: number | string): string {
  return `item_phase_${packageId}`;
}

/** Fase efetiva (1…count) de um valor salvo; inválida ou fora do intervalo = 1. */
export function normalizeItemPhase(raw: unknown, phaseCount: number): number {
  const count = normalizePhaseCount(phaseCount);
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1 || n > count) return 1;
  return n;
}

/** Valor gravado para "todas as fases". */
export const PHASE_ALL = 'all';
const SPLIT_PREFIX = 'split:';

/** Como uma linha se distribui entre as fases. */
export type PhaseAssignment =
  | { kind: 'single'; phase: number }
  | { kind: 'all' }
  | { kind: 'split'; parts: Array<{ phase: number; qty: number }> };

/** Valor a gravar no `data` (vazio = Fase 1, que é o padrão). */
export function encodePhaseAssignment(a: PhaseAssignment): string {
  if (a.kind === 'all') return PHASE_ALL;
  if (a.kind === 'split') {
    const parts = a.parts.filter((p) => p.phase >= 1 && Number.isFinite(p.qty) && p.qty >= 0);
    return SPLIT_PREFIX + parts.map((p) => `${p.phase}=${p.qty}`).join(';');
  }
  return a.phase > 1 ? String(a.phase) : '';
}

/**
 * Lê o valor gravado. Na divisão, fases acima do número atual são ignoradas
 * e a divisão continua divisão mesmo com uma fase só preenchida (o editor
 * mostra os campos). Sem nenhuma quantidade, as horas vão para a Fase 1.
 */
export function parsePhaseAssignment(raw: unknown, phaseCount: number): PhaseAssignment {
  const count = normalizePhaseCount(phaseCount);
  if (count <= 1) return { kind: 'single', phase: 1 };
  const text = String(raw ?? '').trim().toLowerCase();
  if (text === PHASE_ALL) return { kind: 'all' };
  if (text.startsWith(SPLIT_PREFIX)) {
    const byPhase = new Map<number, number>();
    text.slice(SPLIT_PREFIX.length).split(';').forEach((chunk) => {
      const [p, q] = chunk.split('=');
      const phase = Math.floor(Number(p));
      const qty = Number(q);
      if (!Number.isFinite(phase) || phase < 1 || phase > count || !Number.isFinite(qty) || qty < 0) return;
      byPhase.set(phase, (byPhase.get(phase) || 0) + qty);
    });
    const parts = Array.from({ length: count }, (_, i) => ({ phase: i + 1, qty: byPhase.get(i + 1) || 0 }));
    return { kind: 'split', parts };
  }
  return { kind: 'single', phase: normalizeItemPhase(raw, count) };
}

/** Parcela (0…1) das horas da linha em cada fase; a soma é 1. */
export function phaseSharesOf(a: PhaseAssignment, phaseCount: number): Array<{ phase: number; share: number }> {
  const count = normalizePhaseCount(phaseCount);
  if (a.kind === 'all') return Array.from({ length: count }, (_, i) => ({ phase: i + 1, share: 1 / count }));
  if (a.kind === 'split') {
    const parts = a.parts.filter((p) => p.phase >= 1 && p.phase <= count && p.qty > 0);
    const sum = parts.reduce((acc, p) => acc + p.qty, 0);
    if (sum > 0) return parts.map((p) => ({ phase: p.phase, share: p.qty / sum }));
    return [{ phase: 1, share: 1 }];
  }
  return [{ phase: normalizeItemPhase(a.phase, count), share: 1 }];
}

/** Soma das quantidades de uma divisão (para conferir com a quantidade do item). */
export function splitQuantityOf(a: PhaseAssignment): number {
  return a.kind === 'split' ? a.parts.reduce((acc, p) => acc + (p.qty || 0), 0) : 0;
}

/**
 * Divisão inicial ao escolher "Dividir por fase": a quantidade do item em
 * partes inteiras, o resto nas primeiras fases (5 em 2 fases = 3 + 2).
 */
export function defaultSplit(quantity: number, phaseCount: number): PhaseAssignment {
  const count = normalizePhaseCount(phaseCount);
  const qty = Math.max(0, Number(quantity) || 0);
  const whole = Math.floor(qty);
  const base = Math.floor(whole / count);
  const rest = whole - base * count;
  const parts = Array.from({ length: count }, (_, i) => ({ phase: i + 1, qty: base + (i < rest ? 1 : 0) }));
  if (qty !== whole) parts[0].qty += qty - whole;
  return { kind: 'split', parts };
}

/** Texto curto da distribuição: "Fase 2", "Todas" ou "F1: 3 · F2: 2". */
export function describePhaseAssignment(
  a: PhaseAssignment,
  labels: { phase: (n: number) => string; all: string; part: (n: number, qty: string) => string; separator?: string },
): string {
  if (a.kind === 'all') return labels.all;
  if (a.kind === 'split') {
    const fmt = (n: number) => String(Math.round(n * 100) / 100);
    return a.parts.filter((p) => p.qty > 0).map((p) => labels.part(p.phase, fmt(p.qty))).join(labels.separator ?? ' · ') || labels.phase(1);
  }
  return labels.phase(a.phase);
}

export interface PhaseSources {
  data: Record<string, any> | null | undefined;
  customPackages?: Array<{ phase?: unknown }> | null;
  marketplaceApps?: Array<{ phase?: unknown }> | null;
  phaseCount: number;
}

/**
 * Linhas de Go-Live (módulo com fase de serviço GOLIVE) não têm uma fase só:
 * cada fase entregue tem o seu go-live, então as horas são divididas em
 * partes iguais entre todas as fases.
 */
export function isSplitAcrossPhases(line: Pick<CalcLine, 'phase'>): boolean {
  return normalizePhase(line.phase) === 'GOLIVE';
}

const foldText = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * Posição fixa de uma categoria nos detalhamentos: Workshop primeiro,
 * Solution Design em segundo, as demais (da maior para a menor), Treinamento
 * no penúltimo lugar e Go-Live por último. Workshop, Treinamento e Go-Live
 * são reconhecidos pela fase de serviço do módulo; Solution Design, pelo nome.
 */
export function breakdownRank(cat: string, implementationPhase: unknown, label?: string | null): number {
  const phase = normalizePhase(implementationPhase);
  if (phase === 'WORKSHOP') return 0;
  if (foldText(cat) === 'solution design' || foldText(label) === 'solution design') return 1;
  if (phase === 'TRAINING') return 3;
  if (phase === 'GOLIVE') return 4;
  return 2;
}

/** Ordena linhas de detalhamento pela posição fixa e, dentro do grupo do meio, pelas horas. */
export function sortBreakdownRows<T extends { cat: string; total: number }>(
  rows: T[],
  implementationPhaseOf: (cat: string) => unknown,
  labelOf?: (cat: string) => string | null | undefined,
): T[] {
  const rank = (cat: string) => breakdownRank(cat, implementationPhaseOf(cat), labelOf?.(cat));
  return [...rows].sort((a, b) => rank(a.cat) - rank(b.cat) || b.total - a.total);
}

/** Fase de serviço de cada categoria, tirada das próprias linhas do cálculo. */
export function implementationPhaseByCategory(lines: Array<Pick<CalcLine, 'category' | 'phase'>>): Record<string, string> {
  const out: Record<string, string> = {};
  (lines || []).forEach((l) => { if (!(l.category in out)) out[l.category] = l.phase; });
  return out;
}

/** Valor de fase gravado para uma linha do cálculo (item, personalizado, app ou Handover). */
function rawPhaseOfLine(line: Pick<CalcLine, 'key' | 'kind' | 'packageId' | 'customIndex'>, src: PhaseSources): unknown {
  let raw: unknown;
  if (line.kind === 'custom') raw = src.customPackages?.[line.customIndex ?? -1]?.phase;
  else if (line.kind === 'marketplace') raw = src.marketplaceApps?.[Number(String(line.key).split(':')[1])]?.phase;
  // Linha fixa do Handover: a fase fica na mesma chave dos itens, com o id da linha.
  else if (line.kind === 'training') raw = src.data?.[itemPhaseKey(String(line.key).split(':')[1] || '')];
  else if (line.packageId != null) raw = src.data?.[itemPhaseKey(line.packageId)];
  return raw;
}

/**
 * Distribuição de uma linha entre as fases. Go-Live é sempre "todas" (ver
 * isSplitAcrossPhases), qualquer que seja o valor gravado.
 */
export function deliveryPhaseAssignmentOfLine(
  line: Pick<CalcLine, 'key' | 'kind' | 'packageId' | 'customIndex' | 'phase'>,
  src: PhaseSources,
): PhaseAssignment {
  const count = normalizePhaseCount(src.phaseCount);
  if (count <= 1) return { kind: 'single', phase: 1 };
  if (isSplitAcrossPhases(line)) return { kind: 'all' };
  return parsePhaseAssignment(rawPhaseOfLine(line, src), count);
}

/** Fase principal (1…N) de uma linha: a única, ou a primeira com quantidade. */
export function deliveryPhaseOfLine(line: Pick<CalcLine, 'key' | 'kind' | 'packageId' | 'customIndex'>, src: PhaseSources): number {
  const count = normalizePhaseCount(src.phaseCount);
  if (count <= 1) return 1;
  const a = parsePhaseAssignment(rawPhaseOfLine(line, src), count);
  return phaseSharesOf(a, count)[0]?.phase || 1;
}

type Elig = Record<ShareKey, number>;
const SHARE_KEYS: ShareKey[] = ['discovery', 'validation', 'gp', 'drn'];
const zero = (): Elig => ({ discovery: 0, validation: 0, gp: 0, drn: 0 });
const sumOf = (c: Elig) => SHARE_KEYS.reduce((acc, key) => acc + c[key], 0);

export interface PhaseCategoryRow {
  cat: string;
  total: number;
  contrib: Record<ShareKey, number>;
  totalWithVariables: number;
}

export interface PhaseBucket {
  phase: number;
  total: number;
  contrib: Record<ShareKey, number>;
  totalWithVariables: number;
  rows: PhaseCategoryRow[];
}

/**
 * Detalhamento por categoria dentro de cada fase.
 *
 * Discovery, Validação, GP e DRN são rateados com a MESMA regra do
 * Detalhamento por categoria: cada linha recebe a parcela proporcional às
 * suas horas elegíveis (respeitando as tags de não incidência). Por isso a
 * soma das fases de uma categoria é exatamente o total dela no detalhamento,
 * e a soma das fases fecha com o total geral.
 *
 * Go-Live (ver isSplitAcrossPhases) é dividido em partes iguais entre todas
 * as fases, qualquer que seja a fase marcada no item. Itens em "todas as
 * fases" também; itens divididos vão na proporção da quantidade de cada fase.
 */
export function phaseBreakdownOf(
  totals: Pick<CalcResult, 'lines' | 'discVal' | 'validVal' | 'gpVal' | 'drnVal'>,
  phaseOfLine: (line: CalcLine) => number | PhaseAssignment,
  phaseCount: number,
  labelOf?: (cat: string) => string | null | undefined,
): { phases: PhaseBucket[]; grand: number; grandWithVariables: number } {
  const count = normalizePhaseCount(phaseCount);
  const buckets = new Map<number, Map<string, { total: number; elig: Elig }>>();
  for (let p = 1; p <= count; p += 1) buckets.set(p, new Map());
  const eligibleGrand = zero();

  (totals.lines || []).forEach((line) => {
    const hours = Number(line.hours) || 0;
    if (!hours) return;
    const given = phaseOfLine(line);
    const assignment: PhaseAssignment = isSplitAcrossPhases(line)
      ? { kind: 'all' }
      : typeof given === 'number' ? { kind: 'single', phase: given } : given;
    const elig = lineEligibility(line, totals as CalcResult);
    phaseSharesOf(assignment, count).forEach(({ phase, share: part }) => {
      const share = hours * part;
      const byCat = buckets.get(phase)!;
      if (!byCat.has(line.category)) byCat.set(line.category, { total: 0, elig: zero() });
      const entry = byCat.get(line.category)!;
      entry.total += share;
      SHARE_KEYS.forEach((key) => {
        if (!elig[key]) return;
        entry.elig[key] += share;
        eligibleGrand[key] += share;
      });
    });
  });
  const implPhase = implementationPhaseByCategory(totals.lines || []);

  const varTotals: Elig = {
    discovery: Number(totals.discVal) || 0,
    validation: Number(totals.validVal) || 0,
    gp: Number(totals.gpVal) || 0,
    drn: Number(totals.drnVal) || 0,
  };
  const contribOf = (elig: Elig): Elig => {
    const out = zero();
    SHARE_KEYS.forEach((key) => {
      out[key] = eligibleGrand[key] ? varTotals[key] * (elig[key] / eligibleGrand[key]) : 0;
    });
    return out;
  };

  const phases: PhaseBucket[] = Array.from(buckets.entries()).map(([phase, byCat]) => {
    const rows = sortBreakdownRows(
      Array.from(byCat.entries()).map(([cat, entry]) => {
        const contrib = contribOf(entry.elig);
        return { cat, total: entry.total, contrib, totalWithVariables: entry.total + sumOf(contrib) };
      }),
      (cat) => implPhase[cat],
      labelOf,
    );
    const contrib = zero();
    rows.forEach((r) => SHARE_KEYS.forEach((key) => { contrib[key] += r.contrib[key]; }));
    const total = rows.reduce((acc, r) => acc + r.total, 0);
    return { phase, total, contrib, totalWithVariables: total + sumOf(contrib), rows };
  });

  return {
    phases,
    grand: phases.reduce((acc, p) => acc + p.total, 0),
    grandWithVariables: phases.reduce((acc, p) => acc + p.totalWithVariables, 0),
  };
}
