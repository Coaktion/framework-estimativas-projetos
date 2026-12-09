/**
 * Matriz de permissões por segmento gravada pelo Admin (Admin › Usuários ›
 * Permissões por segmento). Lida no servidor e injetada na sessão de cada
 * usuário (lib/auth.ts) e no usuário da chave de API (lib/api-keys.ts), para
 * as funções canX() de lib/segments.ts decidirem sem ir ao banco.
 *
 * Cache curto por instância: a sessão é lida a cada página, e uma mudança na
 * matriz chega a todas as instâncias em no máximo TTL_MS (na instância que
 * salvou, na hora).
 */
import prisma from './prisma';
import {
  SEGMENT_PERMISSIONS_SETTING_KEY, normalizeSegment, normalizeSegmentPermissions, permissionsForSegment,
  type SegmentPermission, type SegmentPermissionMatrix,
} from './segments';

const TTL_MS = 15_000;

let cache: { at: number; matrix: SegmentPermissionMatrix; saved: boolean } | null = null;

/** Matriz atual (padrão quando nunca foi salva ou o banco falhar). */
export async function loadSegmentPermissions(opts: { fresh?: boolean } = {}): Promise<{ matrix: SegmentPermissionMatrix; saved: boolean }> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache;
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SEGMENT_PERMISSIONS_SETTING_KEY } });
    cache = { at: Date.now(), matrix: normalizeSegmentPermissions(row?.value), saved: Boolean(row) };
  } catch (error) {
    console.error('[segment-permissions] matriz indisponível, usando o padrão:', error);
    // Falha não fica em cache: a próxima leitura tenta o banco de novo.
    return { matrix: normalizeSegmentPermissions(null), saved: false };
  }
  return cache;
}

/** Depois de salvar: a próxima leitura nesta instância vai ao banco. */
export function invalidateSegmentPermissions() {
  cache = null;
}

/** Permissões resolvidas de um usuário (ADMIN: todas). */
export async function permissionsForUser(role: string | null | undefined, isAdmin?: boolean | null): Promise<SegmentPermission[]> {
  const { matrix } = await loadSegmentPermissions();
  return permissionsForSegment(matrix, normalizeSegment(role), isAdmin);
}
