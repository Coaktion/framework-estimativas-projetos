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
 * Linha sem fase, ou com fase acima do número atual de fases, fica na Fase 1.
 *
 * Não confundir com `CalcLine.phase` (fase de serviço: Workshop, Setup,
 * Treinamento…), que é outra coisa.
 */
import { lineEligibility, type CalcLine, type CalcResult, type ShareKey } from './framework-calc';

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

export interface PhaseSources {
  data: Record<string, any> | null | undefined;
  customPackages?: Array<{ phase?: unknown }> | null;
  marketplaceApps?: Array<{ phase?: unknown }> | null;
  phaseCount: number;
}

/** Fase (1…N) de uma linha do cálculo. */
export function deliveryPhaseOfLine(line: Pick<CalcLine, 'key' | 'kind' | 'packageId' | 'customIndex'>, src: PhaseSources): number {
  const count = normalizePhaseCount(src.phaseCount);
  if (count <= 1) return 1;
  let raw: unknown;
  if (line.kind === 'custom') raw = src.customPackages?.[line.customIndex ?? -1]?.phase;
  else if (line.kind === 'marketplace') raw = src.marketplaceApps?.[Number(String(line.key).split(':')[1])]?.phase;
  else if (line.packageId != null) raw = src.data?.[itemPhaseKey(line.packageId)];
  return normalizeItemPhase(raw, count);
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
 */
export function phaseBreakdownOf(
  totals: Pick<CalcResult, 'lines' | 'discVal' | 'validVal' | 'gpVal' | 'drnVal'>,
  phaseOfLine: (line: CalcLine) => number,
  phaseCount: number,
): { phases: PhaseBucket[]; grand: number; grandWithVariables: number } {
  const count = normalizePhaseCount(phaseCount);
  const buckets = new Map<number, Map<string, { total: number; elig: Elig }>>();
  for (let p = 1; p <= count; p += 1) buckets.set(p, new Map());
  const eligibleGrand = zero();

  (totals.lines || []).forEach((line) => {
    const hours = Number(line.hours) || 0;
    if (!hours) return;
    const phase = normalizeItemPhase(phaseOfLine(line), count);
    const byCat = buckets.get(phase)!;
    if (!byCat.has(line.category)) byCat.set(line.category, { total: 0, elig: zero() });
    const entry = byCat.get(line.category)!;
    entry.total += hours;
    const elig = lineEligibility(line, totals as CalcResult);
    SHARE_KEYS.forEach((key) => {
      if (!elig[key]) return;
      entry.elig[key] += hours;
      eligibleGrand[key] += hours;
    });
  });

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
    const rows = Array.from(byCat.entries())
      .map(([cat, entry]) => {
        const contrib = contribOf(entry.elig);
        return { cat, total: entry.total, contrib, totalWithVariables: entry.total + sumOf(contrib) };
      })
      .sort((a, b) => b.total - a.total);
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
