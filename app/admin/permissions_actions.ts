'use server';

/**
 * Admin › Usuários › Permissões por segmento: grava o nível de cada segmento
 * nas áreas (NONE | READ | FULL) e as capacidades (app_settings, chave
 * `segment_permissions`, formato v2: { v, levels, matrix }). ADMIN tem sempre
 * tudo e não aparece. `matrix` mantém o formato antigo para quem ainda o lê
 * (o main, no mesmo banco): área marcada só onde o nível é FULL.
 */
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import prisma from '@/lib/prisma';
import { authOptions } from '@/lib/auth';
import { recordAdminChange } from '@/lib/admin-audit';
import { invalidateSegmentPermissions, loadSegmentPermissions } from '@/lib/segment-permissions-server';
import {
  ACCESS_AREAS, CONFIGURABLE_SEGMENTS, SEGMENT_PERMISSIONS_SETTING_KEY, SEGMENT_PERMISSION_KEYS, defaultAccessLevels,
  defaultSegmentPermissions, isAccessArea, legacyMatrixFor, normalizeAccessLevels, normalizeSegmentPermissions,
  type AccessLevelMatrix, type SegmentPermissionMatrix,
} from '@/lib/segments';

async function requireAdmin() {
  const session: any = await getServerSession(authOptions);
  if (!session?.user?.isAdmin) throw new Error('forbidden');
  return Number(session.user.id) || null;
}

/** Resumo legível do que mudou (registro de alterações do Admin). */
function diffSummary(
  before: { matrix: SegmentPermissionMatrix; levels: AccessLevelMatrix },
  after: { matrix: SegmentPermissionMatrix; levels: AccessLevelMatrix },
): string[] {
  const changes: string[] = [];
  ACCESS_AREAS.forEach((area) => {
    CONFIGURABLE_SEGMENTS.forEach((seg) => {
      const was = before.levels[area][seg];
      const now = after.levels[area][seg];
      if (was !== now) changes.push(`${area}/${seg}: ${was} → ${now}`);
    });
  });
  SEGMENT_PERMISSION_KEYS.filter((key) => !isAccessArea(key)).forEach((key) => {
    const was = new Set(before.matrix[key]);
    const now = new Set(after.matrix[key]);
    const added = after.matrix[key].filter((s) => !was.has(s));
    const removed = before.matrix[key].filter((s) => !now.has(s));
    if (added.length) changes.push(`${key}: +${added.join(', +')}`);
    if (removed.length) changes.push(`${key}: -${removed.join(', -')}`);
  });
  return changes;
}

export async function saveSegmentPermissionsAction(
  input: { matrix: unknown; levels?: unknown; reset?: boolean },
): Promise<
  { ok: true; matrix: SegmentPermissionMatrix; levels: AccessLevelMatrix } | { ok: false; error: string }
> {
  try {
    const adminId = await requireAdmin();
    const before = await loadSegmentPermissions({ fresh: true });
    const levels = input.reset ? defaultAccessLevels() : normalizeAccessLevels({ levels: input.levels });
    const capabilities = input.reset ? defaultSegmentPermissions() : normalizeSegmentPermissions(input.matrix);
    // Formato antigo: capacidades como estão; nas áreas, só quem é FULL.
    const matrix = legacyMatrixFor(capabilities, levels);
    const value = { v: 2, levels, matrix } as any;
    await prisma.appSetting.upsert({
      where: { key: SEGMENT_PERMISSIONS_SETTING_KEY },
      create: { key: SEGMENT_PERMISSIONS_SETTING_KEY, value, updatedBy: adminId },
      update: { value, updatedBy: adminId },
    });
    invalidateSegmentPermissions();

    const changes = diffSummary(before, { matrix, levels });
    await recordAdminChange({
      userId: adminId,
      area: 'permissions',
      action: input.reset ? 'reset' : 'update',
      summary: `Permissões por segmento${input.reset ? ' — padrão restaurado' : ''}${changes.length ? ` — ${changes.join('; ')}` : ''}`,
      details: { levels, matrix },
    });

    // Menu, home e guards de todas as áreas leem as permissões da sessão.
    revalidatePath('/', 'layout');
    return { ok: true, matrix, levels };
  } catch (error: any) {
    if (error?.message === 'forbidden') return { ok: false, error: 'forbidden' };
    console.error('[permissions] falha ao salvar a matriz:', error);
    return { ok: false, error: 'save_failed' };
  }
}
