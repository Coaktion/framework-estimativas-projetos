/**
 * Gravações de reuniões — servidor. Quem vê: nível Só leitura ou Total na área
 * `recordings` (Admin › Permissões por segmento; padrão SC e AE = Só leitura).
 * Quem envia, edita e exclui: Total (padrão: só ADMIN).
 */
import { getServerSession } from 'next-auth';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { getAccessLevel, type AccessLevel } from '@/lib/segments';

export type RecordingsUser = { id: number; level: AccessLevel };

export async function getRecordingsUser(): Promise<RecordingsUser | null> {
  const session: any = await getServerSession(authOptions);
  const u = session?.user;
  if (!u?.id) return null;
  const level = getAccessLevel(u, 'recordings');
  return level === 'NONE' ? null : { id: Number(u.id), level };
}

/** 'leitura': Só leitura ou Total. 'escrita': só Total. */
export async function requireRecordingsUser(modo: 'leitura' | 'escrita' = 'leitura'): Promise<RecordingsUser> {
  const u = await getRecordingsUser();
  if (!u) throw new Error('forbidden');
  if (modo === 'escrita' && u.level !== 'FULL') throw new Error('forbidden');
  return u;
}

export type RecordingView = {
  id: string;
  clientName: string;
  products: string[];
  description: string | null;
  driveUrl: string;
  driveFileId: string;
  createdAt: string;
  createdByName: string | null;
};

/** Gravações ativas, mais novas primeiro, com o nome de quem enviou. */
export async function listRecordings(): Promise<RecordingView[]> {
  const rows = await prisma.meetingRecording.findMany({
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });
  const ids = Array.from(new Set(rows.map((r) => r.createdBy).filter((v): v is number => Number.isInteger(v))));
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.name || u.email]));
  return rows.map((r) => ({
    id: r.id,
    clientName: r.clientName,
    products: r.products,
    description: r.description,
    driveUrl: r.driveUrl,
    driveFileId: r.driveFileId,
    createdAt: r.createdAt.toISOString(),
    createdByName: r.createdBy ? names.get(r.createdBy) ?? null : null,
  }));
}
