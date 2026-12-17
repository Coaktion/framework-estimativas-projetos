'use server';

import prisma from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getServerT } from "@/app/i18n/server";
import { canWriteArea } from "@/lib/segments";
import { assertProjectAccess } from "@/lib/project-access";

export async function createProjectAction(formData: FormData) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id || !canWriteArea(session.user as any, 'scopes')) {
    throw new Error(getServerT()('errors.notAuthorized'));
  }

  const name = String(formData.get("name") || '').trim().slice(0, 120);
  if (!name) throw new Error('Project name is required');
  const isPrivate = formData.get("isPrivate") === "on";
  const userId = parseInt(session.user.id);

  const project = await prisma.project.create({
    data: {
      name,
      isPrivate,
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
