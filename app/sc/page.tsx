import { canEditProject, canManageProject, OWNER_PUBLIC_SELECT } from "@/lib/project-access";
import prisma from "@/lib/prisma";
import ProjectDashboardClient from "./ProjectDashboardClient";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { canAccessScopes, getAccessLevel } from "@/lib/segments";

export default async function ProjectDashboard() {
  const session = await getServerSession(authOptions);
  
  if (!canAccessScopes(session?.user as any)) {
    redirect('/');
  }

  const readOnly = getAccessLevel(session?.user as any, 'scopes') === 'READ';
  const userId = parseInt(session.user.id);

  const projects = await prisma.project.findMany({
    where: {
      // Projetos excluídos (só na tela) não aparecem; o admin os vê em Admin › Estimativas excluídas.
      deletedAt: null,
      OR: [
        { ownerId: userId },
        { isPrivate: false }
      ]
    },
    orderBy: { updatedAt: 'desc' },
    include: {
      // Só os campos públicos do dono: `owner: true` mandaria o hash da senha
      // para o navegador junto com o payload do componente cliente.
      owner: { select: OWNER_PUBLIC_SELECT },
      // As versões vêm junto para que o card mostre os atalhos "V1 · 108h".
      // Ordem CRESCENTE por criação: é ela que define o número ordinal da
      // versão (V1, V2...), já que `versionName` é texto livre e pode ser
      // qualquer coisa ("Proposta Final", "Rev. cliente").
      versions: {
        where: { deletedAt: null },
        orderBy: { createdAt: 'asc' },
      },
    },
  });

  /**
   * Achata as versões no formato que o card consome, já numeradas.
   *
   * `totalHours` é 0 em versões salvas antes da coluna existir; nesse caso o
   * chip mostra só "V2", sem horas — melhor do que anunciar "0h" como se
   * fosse um escopo vazio.
   */
  const projectsWithVersions = projects.map((project: any) => ({
    ...project,
    // Só leitura: ninguém renomeia nem exclui, mesmo sendo dono.
    canManage: !readOnly && canManageProject(project, session!.user as any),
    // Público "só clonar" de outra pessoa: abre só para ver (e clonar).
    canEdit: !readOnly && canEditProject(project, session!.user as any),
    versions: (project.versions || []).map((v: any, index: number) => ({
      id: v.id,
      ordinal: index + 1,
      versionName: v.versionName || '',
      description: v.description || '',
      totalHours: Number(v.totalHours) || 0,
      createdAt: v.createdAt,
    })),
  }));

  return (
    <ProjectDashboardClient projects={projectsWithVersions} currentUserId={userId} readOnly={readOnly} />
  );
}
