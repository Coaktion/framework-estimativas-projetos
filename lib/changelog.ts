/**
 * Changelog do Tool Center (/changelog).
 *
 * Uma publicação tem título, resumo e itens (novidade, melhoria ou correção),
 * cada item marcado com a ferramenta a que se refere (lib/tool-features.ts).
 * Os textos têm pt, en e es; a tela mostra o idioma de quem lê e cai no
 * português quando falta tradução. Serve tanto para uma correção pequena
 * quanto para um lançamento grande: o tamanho é só a quantidade de itens.
 */
export type LocalizedText = { pt: string; en: string; es: string };
export type ChangelogKind = 'new' | 'improved' | 'fixed';
export const CHANGELOG_KINDS: ChangelogKind[] = ['new', 'improved', 'fixed'];

export interface ChangelogItem {
  kind: ChangelogKind;
  feature: string;
  text: LocalizedText;
}

export interface ChangelogEntryData {
  release: string;
  title: LocalizedText;
  summary: LocalizedText;
  items: ChangelogItem[];
}

/** Rascunho que vem do código (lib/changelog-drafts.ts). */
export interface CodeChangelogDraft extends ChangelogEntryData {
  /** Identificador estável: o rascunho é importado uma vez só. */
  key: string;
}

const text = (raw: any): LocalizedText => ({
  pt: String(raw?.pt ?? '').slice(0, 5000),
  en: String(raw?.en ?? '').slice(0, 5000),
  es: String(raw?.es ?? '').slice(0, 5000),
});

export function normalizeEntryData(raw: any): ChangelogEntryData {
  return {
    release: String(raw?.release ?? '').trim().slice(0, 80),
    title: text(raw?.title),
    summary: text(raw?.summary),
    items: (Array.isArray(raw?.items) ? raw.items : [])
      .map((i: any): ChangelogItem => ({
        kind: (CHANGELOG_KINDS as string[]).includes(i?.kind) ? i.kind : 'improved',
        feature: String(i?.feature || 'website'),
        text: text(i?.text),
      }))
      .filter((i: ChangelogItem) => i.text.pt.trim() || i.text.en.trim() || i.text.es.trim())
      .slice(0, 200),
  };
}

/**
 * Status e data de publicação ao salvar uma publicação (editor do /changelog).
 * - Nova: rascunho, ou publicada agora.
 * - Rascunho: continua rascunho, ou é publicada agora.
 * - Já publicada: "Salvar rascunho" é recusado (mexeria no que está no ar sem
 *   avisar); salvar como publicada atualiza o texto e mantém a data e quem publicou.
 * Devolve só os campos que mudam (vazio = status e data como estão).
 */
export function changelogSaveStatus(
  current: { status: string } | null,
  publish: boolean,
  userId: number | null,
  now: Date = new Date(),
): { ok: true; fields: { status?: string; publishedAt?: Date; publishedBy?: number | null } } | { ok: false; error: 'published_no_draft' } {
  if (current?.status === 'published') {
    return publish ? { ok: true, fields: {} } : { ok: false, error: 'published_no_draft' };
  }
  if (publish) return { ok: true, fields: { status: 'published', publishedAt: now, publishedBy: userId } };
  return { ok: true, fields: current ? {} : { status: 'draft' } };
}

/**
 * Troca de status pelos botões (publicar, voltar a rascunho, descartar).
 * Publicar o que já está publicado não muda nada (a data fica a original).
 * null = nada a gravar.
 */
export function changelogStatusChange(
  currentStatus: string,
  next: 'draft' | 'discarded' | 'published',
  userId: number | null,
  now: Date = new Date(),
): { status: string; publishedAt: Date | null; publishedBy: number | null } | null {
  if (next === currentStatus) return null;
  return next === 'published'
    ? { status: next, publishedAt: now, publishedBy: userId }
    : { status: next, publishedAt: null, publishedBy: null };
}

/** Texto no idioma de quem lê, caindo no português (e depois em qualquer um). */
export function pickText(value: Partial<LocalizedText> | null | undefined, language: string): string {
  const v = value || {};
  const lang = (language === 'en' || language === 'es' ? language : 'pt') as keyof LocalizedText;
  return String(v[lang] || v.pt || v.en || v.es || '');
}
