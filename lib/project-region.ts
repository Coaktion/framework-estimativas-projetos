/**
 * Região do projeto (editor de estimativas /sc; não vale para a Calculadora AE).
 *
 * Projeto do Brasil leva um BUFFER: um percentual sobre o total de horas,
 * discriminado numa linha própria da estimativa. O percentual é a variável
 * `REGION_BUFFER_BR` do painel Admin (padrão 10%).
 *
 * Tudo fica no JSON `data` da versão, sem coluna nova:
 *  - `__projectRegion`    região escolhida (ausente = não informada: sem buffer,
 *                         que é como as versões antigas abrem);
 *  - `__regionBufferPct`  percentual usado quando a versão foi salva. Mudar a
 *                         variável no Admin vale para versões novas e não
 *                         altera o total das já salvas.
 */

/** LATAM BR (com buffer), LATAM MX, AMER e EMEA (sem buffer). */
export const PROJECT_REGIONS = ['BR', 'MX', 'AMER', 'EMEA'] as const;
export type ProjectRegion = (typeof PROJECT_REGIONS)[number];

export const REGION_KEY = '__projectRegion';
export const REGION_BUFFER_PCT_KEY = '__regionBufferPct';
export const REGION_BUFFER_VARIABLE = 'REGION_BUFFER_BR';
export const DEFAULT_REGION_BUFFER_PCT = 10;
/** Região de uma estimativa nova (versões antigas sem região abrem como "não informada"). */
export const DEFAULT_NEW_REGION: ProjectRegion = 'BR';

export function normalizeRegion(raw: unknown): ProjectRegion | null {
  const value = String(raw ?? '').trim().toUpperCase();
  return (PROJECT_REGIONS as readonly string[]).includes(value) ? (value as ProjectRegion) : null;
}

/** Percentual do Admin (variável REGION_BUFFER_BR), ou o padrão. */
export function adminRegionBufferPct(variables: any[] | null | undefined): number {
  const hit = (variables || []).find((v: any) => v?.key === REGION_BUFFER_VARIABLE && v?.isActive !== false);
  const pct = parseFloat(hit?.value ?? '');
  return Number.isFinite(pct) && pct >= 0 ? pct : DEFAULT_REGION_BUFFER_PCT;
}

/**
 * Percentual de buffer de uma versão: só para o Brasil. Usa o percentual
 * gravado na versão, quando houver; senão, o do Admin.
 */
export function regionBufferPct(region: ProjectRegion | null, savedPct: unknown, variables: any[] | null | undefined): number {
  if (region !== 'BR') return 0;
  const saved = Number(savedPct);
  if (savedPct !== undefined && savedPct !== null && savedPct !== '' && Number.isFinite(saved) && saved >= 0) return saved;
  return adminRegionBufferPct(variables);
}

/** Atalho para o JSON `data` de uma versão. */
export function regionBufferPctOfData(data: Record<string, any> | null | undefined, variables: any[] | null | undefined): number {
  return regionBufferPct(normalizeRegion(data?.[REGION_KEY]), data?.[REGION_BUFFER_PCT_KEY], variables);
}
