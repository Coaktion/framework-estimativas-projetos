'use server';

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getServerT } from "@/app/i18n/server";
import { canWriteArea } from "@/lib/segments";
import { assertProjectAccess } from "@/lib/project-access";
import { versionNameFor } from "@/lib/version-utils";

export async function createProjectAction(formData: FormData) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !canWriteArea(session.user as any, 'scopes')) {
    throw new Error(getServerT()('errors.notAuthorized'));
  }

  const name = String(formData.get("name") || '').trim().slice(0, 120);
  if (!name) throw new Error('Project name is required');
  const isPrivate = formData.get("isPrivate") === "on";
  // "Outros só podem clonar": só faz sentido em projeto público.
  const othersCanEdit = isPrivate || formData.get("cloneOnly") !== "on";
  const userId = parseInt(session.user.id);

  const project = await prisma.project.create({
    data: {
      name,
      isPrivate,
      othersCanEdit,
      ownerId: userId,
      status: "DRAFT"
    }
  });

  revalidatePath("/sc");
  return { ok: true as const, projectId: project.id };
}

/** Renomeia um projeto (edição inline no cabeçalho do editor). */
export async function renameProjectAction(projectId: number, rawName: string) {
  const session = await getServerSession(authOptions);
  if (!canWriteArea(session?.user as any, 'scopes')) {
    throw new Error(getServerT()('errors.notAuthorized'));
  }

  await assertProjectAccess(projectId, session!.user as any, 'manage');

  const name = String(rawName || '').trim().slice(0, 120);
  if (!name) throw new Error('Project name is required');

  const project = await prisma.project.update({
    where: { id: projectId },
    data: { name },
  });

  revalidatePath("/sc");
  revalidatePath(`/sc/project/${projectId}`);
  return { name: project.name };
}

export async function deleteProjectAction(projectId: number) {
  const session = await getServerSession(authOptions);
  if (!canWriteArea(session?.user as any, 'scopes')) {
    throw new Error(getServerT()('errors.notAuthorized'));
  }
  await assertProjectAccess(projectId, session!.user as any, 'manage');

  // Exclusão SÓ NA TELA: o projeto e as versões continuam no banco e um admin
  // pode vê-los e restaurá-los em Admin › Estimativas excluídas.
  await prisma.project.update({
    where: { id: projectId },
    data: { deletedAt: new Date(), deletedBy: Number((session!.user as any).id) || null },
  });

  revalidatePath("/sc");
}

export type ProjectVisibility = 'private' | 'public' | 'public_clone_only';

/** Dono ou admin muda a visibilidade: Privado, Público (todos editam) ou Público (outros só clonam). */
export async function updateProjectVisibilityAction(projectId: number, visibility: ProjectVisibility) {
  const session = await getServerSession(authOptions);
  if (!canWriteArea(session?.user as any, 'scopes')) {
    throw new Error(getServerT()('errors.notAuthorized'));
  }
  if (!['private', 'public', 'public_clone_only'].includes(visibility)) throw new Error('Invalid visibility');
  await assertProjectAccess(projectId, session!.user as any, 'manage');

  const project = await prisma.project.update({
    where: { id: Number(projectId) },
    data: { isPrivate: visibility === 'private', othersCanEdit: visibility !== 'public_clone_only' },
    select: { isPrivate: true, othersCanEdit: true },
  });
  revalidatePath("/sc");
  revalidatePath(`/sc/project/${projectId}`);
  return project;
}

/**
 * Clona um projeto que o usuário pode VER para um projeto NOVO dele.
 *
 * Copia só a versão escolhida (a que está aberta na tela), que vira a V1 do
 * novo projeto. O original não muda. Os links (escopo técnico e Zoho) ficam
 * vazios: a cópia costuma ser para outro cliente/negócio.
 */
export async function cloneProjectAction(input: {
  projectId: number;
  versionId: number;
  name: string;
  visibility: ProjectVisibility;
}) {
  const session = await getServerSession(authOptions);
  const user = session?.user as any;
  if (!user?.id || !canWriteArea(user, 'scopes')) {
    throw new Error(getServerT()('errors.notAuthorized'));
  }
  const source = await assertProjectAccess(input.projectId, user, 'read');

  const version = await prisma.projectVersion.findFirst({
    where: { id: Number(input.versionId), projectId: source.id, ...(user.isAdmin ? {} : { deletedAt: null }) },
  });
  if (!version) throw new Error('Version not found');

  const name = String(input.name || '').trim().slice(0, 120);
  if (!name) throw new Error('Project name is required');
  const visibility: ProjectVisibility = ['private', 'public', 'public_clone_only'].includes(input.visibility) ? input.visibility : 'private';
  const ordinal = await prisma.projectVersion.count({
    where: { projectId: source.id, deletedAt: null, createdAt: { lte: version.createdAt } },
  });
  const userId = parseInt(user.id);

  const project = await prisma.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: {
        name,
        isPrivate: visibility === 'private',
        othersCanEdit: visibility !== 'public_clone_only',
        ownerId: userId,
        status: 'DRAFT',
      },
    });
    await tx.projectVersion.create({
      data: {
        projectId: created.id,
        versionName: versionNameFor(1),
        description: getServerT()('clone.versionDescription', { name: source.name, version: `V${ordinal || 1}` }),
        data: version.data,
        technicalScopeLink: null,
        zohoLink: null,
        gpPercent: version.gpPercent,
        discoveryPercent: version.discoveryPercent,
        validationPercent: version.validationPercent,
        gpOverride: version.gpOverride,
        discoveryOverride: version.discoveryOverride,
        validationOverride: version.validationOverride,
        safetyHours: version.safetyHours,
        totalHours: version.totalHours,
        createdBy: userId,
      },
    });
    return created;
  });

  revalidatePath("/sc");
  return { ok: true as const, projectId: project.id };
}
