import prisma from "@/lib/prisma";
import { getServerT } from "@/app/i18n/server";

/**
 * Regras de acesso a projetos de Escopo (SC).
 *
 *  - Ler: dono, admin ou qualquer usuário de Escopo se o projeto for público.
 *  - Editar (salvar versões, editar descrição, excluir versão): dono, admin ou,
 *    em projeto público COLABORATIVO (`othersCanEdit`), qualquer usuário de
 *    Escopo. Em projeto público "só clonar" (`othersCanEdit = false`), os
 *    demais só veem e podem clonar para um projeto próprio.
 *  - Renomear, excluir e mudar a visibilidade: só o dono ou um admin.
 *  - Projeto privado: só o dono ou um admin, para qualquer operação.
 *
 * Toda Server Action que recebe um `projectId` tem que passar por aqui: as
 * actions podem ser chamadas direto por POST, sem passar pela tela.
 */
export type ProjectUser = { id: string | number; isAdmin?: boolean | null };
type ProjectRef = { ownerId: number; isPrivate: boolean; othersCanEdit?: boolean | null };

/** Só os campos públicos do dono — NUNCA o hash da senha. */
export const OWNER_PUBLIC_SELECT = { id: true, name: true, email: true } as const;

export function canReadProject(p: ProjectRef, user: ProjectUser) {
  return !!user.isAdmin || p.ownerId === Number(user.id) || !p.isPrivate;
}

/** Pode salvar versões no projeto. `othersCanEdit` ausente = colaborativo (padrão da coluna). */
export function canEditProject(p: ProjectRef, user: ProjectUser) {
  return !!user.isAdmin || p.ownerId === Number(user.id) || (!p.isPrivate && p.othersCanEdit !== false);
}

export function canManageProject(p: { ownerId: number }, user: ProjectUser) {
  return !!user.isAdmin || p.ownerId === Number(user.id);
}

/** Visibilidade em uma palavra (tela, MCP): private | public | public_clone_only. */
export function projectVisibility(p: { isPrivate: boolean; othersCanEdit?: boolean | null }) {
  if (p.isPrivate) return 'private' as const;
  return p.othersCanEdit === false ? 'public_clone_only' as const : 'public' as const;
}

/** Lança "não autorizado" se o usuário não pode usar o projeto no modo pedido. */
export async function assertProjectAccess(projectId: number, user: ProjectUser, mode: 'read' | 'edit' | 'manage' = 'read') {
  const id = Number(projectId);
  const project = Number.isInteger(id)
    ? await prisma.project.findUnique({
        where: { id },
        select: { id: true, name: true, ownerId: true, isPrivate: true, othersCanEdit: true, deletedAt: true },
      })
    : null;
  // Projeto excluído (só na tela): ninguém além do admin mexe nele.
  const visible = !!project && (!project.deletedAt || !!user.isAdmin);
  const check = mode === 'manage' ? canManageProject : mode === 'edit' ? canEditProject : canReadProject;
  const ok = visible && check(project!, user);
  if (!ok) throw new Error(getServerT()('errors.notAuthorized'));
  return project!;
}
