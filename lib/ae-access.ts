import { hasPermission, isAdminUser, normalizeSegment, roleValuesOf } from '@/lib/segments';

/**
 * Quem vê quais estimativas da Calculadora AE.
 *
 *  - ADMIN (e quem tiver "todas as estimativas" na matriz): todas. Excluídas,
 *    só o ADMIN.
 *  - Quem tiver "estimativas dos AEs" (padrão: SC): as próprias + as criadas
 *    por usuários do segmento AE — é quem pega a do AE para desenhar o escopo.
 *  - Demais: só as próprias.
 *
 * A matriz é a de Admin › Usuários › Permissões por segmento (lib/segments.ts).
 *
 * Ver ≠ alterar: excluir continua só para o autor ou um admin.
 * Usado no histórico, na página da estimativa, no "Nova versão" (cloneFrom)
 * e em "Gerar estimativa a partir desta".
 */
export type AEViewer = { id: string | number; isAdmin?: boolean | null; role?: string | null; permissions?: readonly string[] | null };

/** Alcance do usuário: 'all' (todas), 'ae' (próprias + dos AEs) ou 'own'. */
export function aeReach(user: AEViewer): 'all' | 'ae' | 'own' {
  if (hasPermission(user, 'aeViewAll')) return 'all';
  if (hasPermission(user, 'aeViewAeEstimates')) return 'ae';
  return 'own';
}

/** O usuário enxerga estimativas de outras pessoas (mostra o filtro Meus/Todos e o autor). */
export function aeSeesOthers(user: AEViewer): boolean {
  return aeReach(user) !== 'own';
}

/** Filtro de autor (where do Prisma) para as estimativas visíveis. */
export function aeVisibleWhere(user: AEViewer, scope: 'mine' | 'all' = 'all'): Record<string, unknown> {
  const me = Number(user.id);
  const reach = aeReach(user);
  if (scope === 'mine' || reach === 'own') return { createdBy: me };
  if (reach === 'all') return {};
  // SC: as próprias ou as de quem é do segmento AE (inclui valores legados do role).
  return {
    OR: [
      { createdBy: me },
      { creator: { OR: roleValuesOf('AE').map((r) => ({ role: { equals: r, mode: 'insensitive' } })) } },
    ],
  };
}

/** Pode abrir esta estimativa? `creatorRole` = role de quem a criou. */
export function canViewAEEstimate(
  user: AEViewer,
  estimate: { createdBy: number; deletedAt?: Date | string | null },
  creatorRole?: string | null,
): boolean {
  if (isAdminUser(user)) return true; // admin vê até as excluídas (com aviso)
  if (estimate.deletedAt) return false;
  const reach = aeReach(user);
  if (reach === 'all') return true;
  if (Number(estimate.createdBy) === Number(user.id)) return true;
  return reach === 'ae' && normalizeSegment(creatorRole) === 'AE';
}
