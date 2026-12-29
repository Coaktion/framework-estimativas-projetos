/**
 * Checagem de duplicidade do Planejamento: acha itens com título parecido
 * antes de criar (ou renomear) um card.
 *
 * Sem banco e sem dependências: roda no navegador (aviso enquanto digita), na
 * API (bloqueio ao salvar) e no MCP (create recusa duplicado sem confirmação).
 *
 * Regra: compara as palavras do título sem acento, sem caixa, sem pontuação e
 * sem palavras vazias ("de", "para", "the"...). É duplicado quando:
 *   - os títulos normalizados são iguais; ou
 *   - as palavras em comum cobrem ≥ 60% da união (Jaccard); ou
 *   - um título está contido no outro e o menor tem pelo menos 3 palavras.
 */

const PALAVRAS_VAZIAS = new Set([
  // pt
  'a', 'o', 'as', 'os', 'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas',
  'um', 'uma', 'para', 'pra', 'por', 'com', 'sem', 'ao', 'aos', 'que', 'se',
  // es
  'el', 'la', 'los', 'las', 'del', 'y', 'en', 'con', 'un', 'una', 'al',
  // en
  'the', 'to', 'of', 'and', 'for', 'in', 'on', 'an', 'with',
]);

/** Título sem acento, sem caixa, só letras e números separados por um espaço. */
export function normalizarTitulo(titulo: string): string {
  return String(titulo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Palavras que contam para a comparação (sem as vazias; se sobrar nada, usa todas). */
export function palavrasDoTitulo(titulo: string): string[] {
  const todas = normalizarTitulo(titulo).split(' ').filter(Boolean);
  const uteis = todas.filter((p) => !PALAVRAS_VAZIAS.has(p));
  return Array.from(new Set(uteis.length ? uteis : todas));
}

/** Semelhança entre dois títulos, de 0 a 1 (1 = mesmo título normalizado). */
export function semelhancaTitulos(a: string, b: string): number {
  const na = normalizarTitulo(a);
  const nb = normalizarTitulo(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const pa = palavrasDoTitulo(a);
  const pb = palavrasDoTitulo(b);
  if (!pa.length || !pb.length) return 0;
  const setB = new Set(pb);
  const comum = pa.filter((p) => setB.has(p)).length;
  if (!comum) return 0;
  const jaccard = comum / new Set([...pa, ...pb]).size;
  const menor = Math.min(pa.length, pb.length);
  // Um contido no outro ("Documentar triagem" × "Documentar triagem do Radar no Notion")
  const contido = comum === menor && menor >= 3 ? 0.85 : 0;
  return Math.round(Math.max(jaccard, contido) * 100) / 100;
}

export const LIMIAR_DUPLICADO = 0.6;

export interface ItemComparavel {
  id: string;
  titulo: string;
  status?: string;
  categoria?: string;
  responsavelNome?: string | null;
}

export type Duplicado<T extends ItemComparavel = ItemComparavel> = T & { semelhanca: number };

/**
 * Itens parecidos com `titulo`, do mais parecido ao menos (no máximo `limite`).
 * `ignorarId` tira o próprio item da conta (ao editar).
 */
export function encontrarDuplicados<T extends ItemComparavel>(
  titulo: string,
  itens: readonly T[],
  opcoes: { ignorarId?: string | null; limite?: number; limiar?: number } = {},
): Array<Duplicado<T>> {
  const limiar = opcoes.limiar ?? LIMIAR_DUPLICADO;
  if (!normalizarTitulo(titulo)) return [];
  return itens
    .filter((i) => i.id !== opcoes.ignorarId)
    .map((i) => ({ ...i, semelhanca: semelhancaTitulos(titulo, i.titulo) }))
    .filter((i) => i.semelhanca >= limiar)
    .sort((x, y) => y.semelhanca - x.semelhanca)
    .slice(0, opcoes.limite ?? 5);
}
