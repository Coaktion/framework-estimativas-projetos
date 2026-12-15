/**
 * Ferramentas do MCP do Tool Center para o Changelog: listar, criar e editar
 * RASCUNHOS. Mesma regra da tela /changelog: quem escreve é quem tem as
 * ferramentas do SE (canUseSeTools; ADMIN sempre). Publicar continua só pela
 * tela — um humano revisa antes de ir ao ar.
 */
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { canUseSeTools } from '@/lib/segments';
import { relatosEChangelogLigados } from '@/lib/feature-flags';
import { CHANGELOG_KINDS, normalizeEntryData, pickText } from '@/lib/changelog';
import { FEATURE_KEYS } from '@/lib/tool-features';
import { ToolCenterError, type ToolCenterContext } from '@/lib/toolcenter';

/** As ferramentas de changelog só existem onde o changelog está ligado. */
export const changelogToolsEnabled = relatosEChangelogLigados;

export function canEditChangelog(ctx: ToolCenterContext): boolean {
  return changelogToolsEnabled && canUseSeTools(ctx.user as any);
}

function assertEditor(ctx: ToolCenterContext) {
  if (!changelogToolsEnabled) throw new ToolCenterError('O changelog está desligado neste ambiente.', 'forbidden');
  if (!canUseSeTools(ctx.user as any)) throw new ToolCenterError('Seu usuário não pode escrever no changelog.', 'forbidden');
}

const localized = z.object({
  pt: z.string().max(4000).default(''),
  en: z.string().max(4000).default(''),
  es: z.string().max(4000).default(''),
});

const itemSchema = z.object({
  kind: z.enum(CHANGELOG_KINDS as [string, ...string[]]),
  feature: z.enum(FEATURE_KEYS as unknown as [string, ...string[]]),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  text: localized,
});

const entryFields = {
  release: z.string().max(80).optional(),
  title: localized,
  summary: localized.optional(),
  items: z.array(itemSchema).max(200).default([]),
};

export const changelogListInput = z.object({
  status: z.enum(['draft', 'published']).default('draft'),
  limit: z.number().int().min(1).max(50).default(10),
});

export const changelogCreateInput = z.object(entryFields);

export const changelogUpdateInput = z.object({
  id: z.number().int().positive(),
  release: entryFields.release,
  title: localized.optional(),
  summary: localized.optional(),
  items: z.array(itemSchema).max(200).optional(),
});

const entryUrl = (ctx: ToolCenterContext) => `${ctx.origin}/changelog`;

function view(row: any) {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    id: row.id,
    status: row.status,
    release: row.release,
    title: row.title,
    summary: row.summary,
    items,
    titlePt: pickText(row.title, 'pt'),
    itemCount: items.length,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
    publishedAt: row.publishedAt instanceof Date ? row.publishedAt.toISOString() : row.publishedAt ?? null,
  };
}

export async function changelogList(ctx: ToolCenterContext, input: z.infer<typeof changelogListInput>) {
  assertEditor(ctx);
  const rows = await prisma.changelogEntry.findMany({
    where: { status: input.status },
    orderBy: input.status === 'published' ? { publishedAt: 'desc' } : { updatedAt: 'desc' },
    take: input.limit,
  });
  return rows.map(view);
}

export async function changelogCreateDraft(ctx: ToolCenterContext, input: z.infer<typeof changelogCreateInput>) {
  assertEditor(ctx);
  const data = normalizeEntryData(input);
  if (!data.title.pt.trim() && !data.title.en.trim() && !data.title.es.trim()) {
    throw new ToolCenterError('Informe o título em pelo menos um idioma.', 'invalid');
  }
  const row = await prisma.changelogEntry.create({
    data: {
      status: 'draft',
      source: 'manual',
      createdBy: Number(ctx.user.id) || null,
      release: data.release,
      title: data.title as any,
      summary: data.summary as any,
      items: data.items as any,
    },
  });
  return { ...view(row), url: entryUrl(ctx), note: 'Rascunho criado. Revise e publique pela tela do Changelog.' };
}

export async function changelogUpdateDraft(ctx: ToolCenterContext, input: z.infer<typeof changelogUpdateInput>) {
  assertEditor(ctx);
  const current = await prisma.changelogEntry.findUnique({ where: { id: input.id } });
  if (!current || current.status === 'discarded') throw new ToolCenterError('Rascunho não encontrado.', 'not_found');
  if (current.status !== 'draft') {
    throw new ToolCenterError('Só rascunhos podem ser editados pelo MCP; publicações se editam na tela do Changelog.', 'forbidden');
  }
  // Mescla o que veio com o que já existe (campo ausente = continua como está).
  const data = normalizeEntryData({
    release: input.release ?? current.release,
    title: input.title ?? current.title,
    summary: input.summary ?? current.summary,
    items: input.items ?? current.items,
  });
  if (!data.title.pt.trim() && !data.title.en.trim() && !data.title.es.trim()) {
    throw new ToolCenterError('O título não pode ficar vazio.', 'invalid');
  }
  const row = await prisma.changelogEntry.update({
    where: { id: current.id },
    data: { release: data.release, title: data.title as any, summary: data.summary as any, items: data.items as any },
  });
  return { ...view(row), url: entryUrl(ctx) };
}
