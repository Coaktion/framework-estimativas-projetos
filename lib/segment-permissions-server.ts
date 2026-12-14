/**
 * Matriz de permissões por segmento gravada pelo Admin (Admin › Usuários ›
 * Permissões por segmento). Lida no servidor e injetada na sessão de cada
 * usuário (lib/auth.ts) e no usuário da chave de API (lib/api-keys.ts), para
 * getAccessLevel()/canX() de lib/segments.ts decidirem sem ir ao banco.
 *
 * Duas partes, na mesma chave de app_settings:
 *  - `levels`: nível (NONE | READ | FULL) de cada segmento nas 8 áreas;
 *  - `matrix`: as capacidades (marcar/desmarcar) e o formato antigo das áreas.
 * Matriz antiga, sem `levels`: marcado = FULL, desmarcado = NONE.
 *
 * Cache curto por instância: a sessão é lida a cada página, e uma mudança na
 * matriz chega a todas as instâncias em no máximo TTL_MS (na instância que
 * salvou, na hora).
 */
import prisma from './prisma';
import {
  ACCESS_AREAS, SEGMENT_PERMISSIONS_SETTING_KEY, SEGMENT_PERMISSION_KEYS, accessLevelsForSegment, isAccessArea,
  normalizeAccessLevels, normalizeSegment, normalizeSegmentPermissions,
  type AccessLevelMatrix, type SegmentPermission, type SegmentPermissionMatrix, type UserAccessLevels,
} from './segments';

const TTL_MS = 15_000;

type Loaded = { matrix: SegmentPermissionMatrix; levels: AccessLevelMatrix; saved: boolean };
let cache: (Loaded & { at: number }) | null = null;

/** Matriz atual (padrão quando nunca foi salva ou o banco falhar). */
export async function loadSegmentPermissions(opts: { fresh?: boolean } = {}): Promise<Loaded> {
  if (!opts.fresh && cache && Date.now() - cache.at < TTL_MS) return cache;
  try {
    const row = await prisma.appSetting.findUnique({ where: { key: SEGMENT_PERMISSIONS_SETTING_KEY } });
    cache = {
      at: Date.now(),
      matrix: normalizeSegmentPermissions(row?.value),
      levels: normalizeAccessLevels(row?.value),
      saved: Boolean(row),
    };
  } catch (error) {
    console.error('[segment-permissions] matriz indisponível, usando o padrão:', error);
    // Falha não fica em cache: a próxima leitura tenta o banco de novo.
    return { matrix: normalizeSegmentPermissions(null), levels: normalizeAccessLevels(null), saved: false };
  }
  return cache;
}

/** Depois de salvar: a próxima leitura nesta instância vai ao banco. */
export function invalidateSegmentPermissions() {
  cache = null;
}

/** Nível de cada área para o usuário (ADMIN: FULL em tudo). */
export async function accessLevelsForUser(role: string | null | undefined, isAdmin?: boolean | null): Promise<UserAccessLevels> {
  const { levels } = await loadSegmentPermissions();
  return accessLevelsForSegment(levels, normalizeSegment(role), isAdmin);
}

/**
 * Permissões resolvidas de um usuário (ADMIN: todas). Numa área, a permissão
 * existe quando o nível é READ ou FULL (a área aparece); a escrita é decidida
 * pelo nível (canWriteArea).
 */
export async function permissionsForUser(role: string | null | undefined, isAdmin?: boolean | null): Promise<SegmentPermission[]> {
  const segment = normalizeSegment(role);
  if (isAdmin || segment === 'ADMIN') return [...SEGMENT_PERMISSION_KEYS];
  const { matrix, levels } = await loadSegmentPermissions();
  const userLevels = accessLevelsForSegment(levels, segment, false);
  return SEGMENT_PERMISSION_KEYS.filter((key) =>
    isAccessArea(key) ? userLevels[key] !== 'NONE' : (matrix[key] || []).includes(segment),
  );
}

export { ACCESS_AREAS };
