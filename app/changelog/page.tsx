import { getServerSession } from 'next-auth';
import { notFound } from 'next/navigation';
import { relatosEChangelogLigados } from '@/lib/feature-flags';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { canUseSeTools } from '@/lib/segments';
import { normalizeEntryData, planCodeDraftImport } from '@/lib/changelog';
import { CODE_CHANGELOG_DRAFTS, CODE_CHANGELOG_SUPERSEDED } from '@/lib/changelog-drafts';
import ChangelogClient from './ChangelogClient';

export const dynamic = 'force-dynamic';

/**
 * Changelog do Tool Center. Todos leem as publicações; SE e admin também veem
 * os rascunhos (inclusive os que vêm do código, importados aqui) e o registro
 * das alterações feitas no Admin.
 */
export default async function ChangelogPage() {
  if (!relatosEChangelogLigados) notFound();
  const session: any = await getServerSession(authOptions);
  const editor = canUseSeTools(session?.user);

  // Rascunhos do código: novos entram como rascunho (só SE/admin importam);
  // os marcados com publishedAt já entram publicados, para qualquer leitor.
  // Chaves substituídas por uma publicação nova vão para descartadas.
  const known = await prisma.changelogEntry.findMany({
    where: { sourceKey: { in: [...CODE_CHANGELOG_DRAFTS.map((d) => d.key), ...CODE_CHANGELOG_SUPERSEDED] } },
    select: { sourceKey: true, status: true },
  });
  const plan = planCodeDraftImport(CODE_CHANGELOG_DRAFTS, known.map((k) => k.sourceKey), editor, CODE_CHANGELOG_SUPERSEDED);
  for (const c of plan.create) {
    await prisma.changelogEntry.create({
      data: {
        source: 'code', sourceKey: c.key, status: c.status, publishedAt: c.publishedAt,
        release: c.data.release, title: c.data.title as any, summary: c.data.summary as any, items: c.data.items as any,
      },
    }).catch(() => null); // outra aba importou ao mesmo tempo: a chave única barra
  }
  const toSupersede = known.filter((k) => k.sourceKey && plan.supersede.includes(k.sourceKey) && k.status !== 'discarded');
  if (toSupersede.length) {
    await prisma.changelogEntry.updateMany({
      where: { sourceKey: { in: toSupersede.map((k) => String(k.sourceKey)) } },
      data: { status: 'discarded', publishedAt: null, publishedBy: null },
    }).catch(() => null);
  }

  const entries = await prisma.changelogEntry.findMany({
    where: editor ? { status: { in: ['published', 'draft'] } } : { status: 'published' },
    orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }],
    take: 300,
  });
  const changes = editor
    ? await prisma.adminChange.findMany({
        // "Ver como" já foi registrado por um tempo: não é alteração, fica de fora.
        where: { action: { notIn: ['view_as_start', 'view_as_stop'] } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      })
    : [];
  const userIds = Array.from(new Set([...entries.map((e) => e.publishedBy), ...changes.flatMap((c) => [c.userId, c.publishedBy])].filter(Boolean))) as number[];
  const users = userIds.length ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }) : [];
  const nameOf = (id: number | null) => {
    const u = users.find((x) => x.id === id);
    return u ? String(u.name || u.email) : null;
  };

  return (
    <ChangelogClient
      canEdit={editor}
      entries={entries.map((e) => ({
        id: e.id,
        status: e.status,
        source: e.source,
        createdAt: e.createdAt.toISOString(),
        publishedAt: e.publishedAt ? e.publishedAt.toISOString() : null,
        publishedBy: nameOf(e.publishedBy),
        ...normalizeEntryData(e),
      }))}
      adminChanges={changes.map((c) => ({
        id: c.id,
        createdAt: c.createdAt.toISOString(),
        user: nameOf(c.userId) || '—',
        area: c.area,
        action: c.action,
        summary: c.summary,
        publishedAt: c.publishedAt ? c.publishedAt.toISOString() : null,
        publishedBy: nameOf(c.publishedBy),
      }))}
    />
  );
}
