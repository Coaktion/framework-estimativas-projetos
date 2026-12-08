'use server';

/**
 * Admin › Usuários › Permissões por segmento: grava a matriz de quem vê o quê
 * (app_settings, chave `segment_permissions`). ADMIN tem sempre todas as
 * permissões e não aparece na matriz. O main (mesmo banco) não lê esta chave:
 * lá continuam valendo os padrões de lib/segments.ts.
 */
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { recordAdminChange } from '@/lib/admin-audit';
import { invalidateSegmentPermissions, loadSegmentPermissions } from '@/lib/segment-permissions-server';
import {
  SEGMENT_PERMISSIONS_SETTING_KEY, SEGMENT_PERMISSION_KEYS, defaultSegmentPermissions, normalizeSegmentPermissions,
  type SegmentPermissionMatrix,
} from '@/lib/segments';

async function requireAdmin() {
  const session: any = await getServerSession(authOptions);
  if (!session?.user?.isAdmin) throw new Error('forbidden');
  return Number(session.user.id) || null;
}

/** Resumo legível do que mudou (registro de alterações do Admin). */
function diffSummary(before: SegmentPermissionMatrix, after: SegmentPermissionMatrix): string[] {
  const changes: string[] = [];
  SEGMENT_PERMISSION_KEYS.forEach((key) => {
    const was = new Set(before[key]);
    const now = new Set(after[key]);
    const added = after[key].filter((s) => !was.has(s));
    const removed = before[key].filter((s) => !now.has(s));
    if (added.length) changes.push(`${key}: +${added.join(', +')}`);
    if (removed.length) changes.push(`${key}: -${removed.join(', -')}`);
  });
  return changes;
}

export async function saveSegmentPermissionsAction(
  input: { matrix: unknown; reset?: boolean },
): Promise<{ ok: true; matrix: SegmentPermissionMatrix } | { ok: false; error: string }> {
  try {
    const adminId = await requireAdmin();
    const before = (await loadSegmentPermissions({ fresh: true })).matrix;
    const matrix = input.reset ? defaultSegmentPermissions() : normalizeSegmentPermissions(input.matrix);
    await prisma.appSetting.upsert({
      where: { key: SEGMENT_PERMISSIONS_SETTING_KEY },
      create: { key: SEGMENT_PERMISSIONS_SETTING_KEY, value: { v: 1, matrix } as any, updatedBy: adminId },
      update: { value: { v: 1, matrix } as any, updatedBy: adminId },
    });
    invalidateSegmentPermissions();

    const changes = diffSummary(before, matrix);
    await recordAdminChange({
      userId: adminId,
      area: 'permissions',
      action: input.reset ? 'reset' : 'update',
      summary: `Permissões por segmento${input.reset ? ' — padrão restaurado' : ''}${changes.length ? ` — ${changes.join('; ')}` : ''}`,
      details: { matrix },
    });

    // Menu, home e guards de todas as áreas leem as permissões da sessão.
    revalidatePath('/', 'layout');
    return { ok: true, matrix };
  } catch (error: any) {
    if (error?.message === 'forbidden') return { ok: false, error: 'forbidden' };
    console.error('[permissions] falha ao salvar a matriz:', error);
    return { ok: false, error: 'save_failed' };
  }
}
