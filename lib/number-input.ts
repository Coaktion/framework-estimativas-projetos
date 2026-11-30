/**
 * Máscara dos campos numéricos digitados como texto: mostra o número com o
 * separador de milhar do idioma da tela (150.000 / 150,000) e lê de volta o
 * que a pessoa digitou, com ou sem esse separador.
 */

type Options = { decimals?: boolean };

function separators(locale: string): { group: string; decimal: string } {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  return {
    group: parts.find((p) => p.type === 'group')?.value ?? '',
    decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.',
  };
}

/**
 * "40.5" num campo decimal em pt-BR: o ponto é o milhar do idioma, mas um único
 * ponto seguido de 1 ou 2 dígitos só faz sentido como decimal (valor colado de
 * outro lugar). "1.500" (3 dígitos) continua sendo milhar.
 */
function looksLikeForeignDecimal(text: string, group: string, decimal: string, decimals: boolean) {
  if (!decimals || !group || text.includes(decimal)) return false;
  const parts = text.split(group);
  return parts.length === 2 && /^\d{1,2}$/.test(parts[1]);
}

export function formatNumberInput(
  value: number | null,
  locale: string,
  { decimals = false }: Options = {},
): string {
  if (value === null || !Number.isFinite(value)) return '';
  return new Intl.NumberFormat(locale, { maximumFractionDigits: decimals ? 2 : 0 }).format(value);
}

/** Texto vazio, inválido ou negativo vira `null` (campo não respondido). */
export function parseNumberInput(
  raw: string,
  locale: string,
  { decimals = false }: Options = {},
): number | null {
  const { group, decimal } = separators(locale);
  const compact = raw.replace(/\s/g, '');
  const cleaned = looksLikeForeignDecimal(compact, group, decimal, decimals)
    ? compact.split(group).join('.')
    : compact.split(group).join('').split(decimal).join('.');
  if (cleaned === '' || !/^\d*\.?\d*$/.test(cleaned) || cleaned === '.') return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return decimals ? Math.round(n * 100) / 100 : Math.round(n);
}
