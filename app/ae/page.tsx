import { canViewAEEstimate } from "@/lib/ae-access";
import prisma from "@/lib/prisma";
import AEClient from "./AEClient";
import { getActiveAeConfig, getAeTrainingTiers } from "@/lib/ae-config-server";
import { resolveAEConfig } from "@/lib/ae-config";
import { cookies } from "next/headers";
import { AE_VIEW_COOKIE } from "@/lib/editor-view";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { getAccessLevel } from "@/lib/segments";

// Depende da URL (?cloneFrom=, ?client=) e da configuração ativa no banco:
// nunca deve ser pré-renderizada no build.
export const dynamic = 'force-dynamic';

export default async function AEPage({ searchParams }: { searchParams: { client?: string; cloneFrom?: string } }) {
  const session = await getServerSession(authOptions);
  // Nova estimativa é escrita: Nenhum volta ao início; Só leitura vai ao histórico.
  const level = getAccessLevel(session?.user as any, 'ae');
  if (level === 'NONE') redirect('/');
  if (level === 'READ') redirect('/ae/history');
  const categoriesData = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
  });

  const packages = await prisma.package.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' },
  });

  const variables = await prisma.variable.findMany({
    where: { isActive: true }
  });
  
  const categories = categoriesData.map(c => c.name);

  let initialClientName = searchParams.client || '';
  let initialData: any = null;
  let initialVersion: number | null = null;
  let cloneFromId: number | null = null;

  if (searchParams.cloneFrom) {
    const cloneId = parseInt(searchParams.cloneFrom);
    if (!Number.isNaN(cloneId) && cloneId > 0) {
      const found = await prisma.aEEstimate.findUnique({
        where: { id: cloneId },
        include: { creator: { select: { role: true } } },
      });
      // Só serve de base uma estimativa que o usuário pode ver (lib/ae-access.ts);
      // excluída (só na tela), só para admin.
      const viewer = session?.user as any;
      const source = found && viewer?.id && canViewAEEstimate(viewer, found as any, found.creator?.role) ? found : null;
      if (source) {
        try {
          initialData = JSON.parse(source.data);
        } catch (_) {
          initialData = {};
        }
        initialVersion = source.version;
        initialClientName = source.clientName;
        cloneFromId = source.id;
      }
    }
  }

  // Configuração ativa da Calculadora (painel Admin). O id vai junto com a
  // estimativa salva, para que ela reabra com exatamente este cálculo.
  const activeConfig = await getActiveAeConfig();
  // Horas vinculadas à biblioteca (fonte da verdade) já aplicadas.
  const resolvedConfig = resolveAEConfig(
    activeConfig.config,
    packages.map((p) => ({ id: p.id, name: p.name, hours: Number(p.hours) || 0, categoryName: p.categoryName })),
    await getAeTrainingTiers(),
  );

  return (
    <AEClient
      initialCompact={cookies().get(AE_VIEW_COOKIE)?.value === 'compact'}
      aeConfig={resolvedConfig}
      aeConfigId={activeConfig.id}
      packages={packages} 
      categories={categories} 
      variables={variables}
      initialClientName={initialClientName}
      initialData={initialData}
      initialVersion={initialVersion}
      cloneFromId={cloneFromId}
    />
  );
}
