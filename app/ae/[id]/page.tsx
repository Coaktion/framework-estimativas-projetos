import { canViewAEEstimate } from "@/lib/ae-access";
import prisma from "@/lib/prisma";
import { getActiveAeConfig, getAeConfigById, getAeLibrary, getAeTrainingTiers } from "@/lib/ae-config-server";
import { normalizeAEConfig, resolveAEConfig, type AEConfig } from "@/lib/ae-config";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { canReadArea } from "@/lib/segments";
import AEViewClient from "./AEViewClient";
import { getServerT } from "@/app/i18n/server";

export const dynamic = 'force-dynamic';

export default async function AEViewPage({ params }: { params: { id: string } }) {
  const t = getServerT();
  const session = await getServerSession(authOptions);
  // Calculadora: Nenhum não vê; Só leitura e Total, sim (a escrita é barrada nas ações).
  if ((session?.user as any)?.id && !canReadArea(session?.user as any, 'ae')) redirect('/');
  if (!session?.user?.id) return (
    <div className="p-12 text-center">
      <p className="text-slate-400 font-bold ">{t('common.sessionExpired')}</p>
    </div>
  );

  const rawId = params.id;
  const id = parseInt(rawId);
  if (Number.isNaN(id) || id <= 0) return (
    <div className="p-12 text-center">
      <p className="text-slate-400 font-bold ">{t('aeView.notFound')}</p>
    </div>
  );

  const userSession = session.user as any;
  const isAdmin = Boolean(userSession.isAdmin) || String(userSession.role || '').toUpperCase() === 'ADMIN';
  const userId = parseInt(session.user.id);

  const estimate = await prisma.aEEstimate.findUnique({
    where: { id },
    include: {
      creator: {
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
        }
      }
    }
  });

  // Estimativa excluída (só na tela) abre apenas para admin, com aviso.
  // Regras em lib/ae-access.ts (admin: todas; SC: próprias + dos AEs; demais: próprias).
  const canView = Boolean(estimate) && canViewAEEstimate(userSession, estimate as any, (estimate as any)?.creator?.role);
  if (!canView) return (
    <div className="p-12 text-center">
      <p className="text-slate-400 font-bold ">{t('aeView.notFoundOrNoPermission')}</p>
    </div>
  );

  const ownerRaw = (estimate as any).creator || null;
  const owner = ownerRaw
    ? {
        id: Number(ownerRaw.id),
        name: String(ownerRaw.name || ownerRaw.email || ''),
        email: String(ownerRaw.email || ''),
        role: String(ownerRaw.role || ''),
      }
    : null;

  const categoriesData = await prisma.category.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  const packages = await prisma.package.findMany({ where: { isActive: true }, orderBy: { name: 'asc' } });
  const variables = await prisma.variable.findMany({ where: { isActive: true } });
  const categories = categoriesData.map(c => c.name);

  // Versões do mesmo cliente: as do autor desta estimativa (o admin vê todas).
  const filterCreatedBy = isAdmin ? {} : { createdBy: Number(estimate.createdBy) };
  let allVersions: { id: number; version: number; createdAt: Date; needsSC: boolean; resultHours: number }[] = [];
  try {
    allVersions = (await prisma.aEEstimate.findMany({
      where: { clientName: estimate.clientName, ...filterCreatedBy, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, version: true, createdAt: true, needsSC: true, resultHours: true },
    })) as any;
  } catch (_) {
    allVersions = [];
  }

  // Garante ordenação: version crescente; na ausência de versão, por createdAt.
  allVersions = [...allVersions].sort((a, b) => {
    const va = typeof a.version === 'number' ? a.version : 0;
    const vb = typeof b.version === 'number' ? b.version : 0;
    if (va !== vb) return va - vb;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
  // Se houver linhas sem versão numérica, numera em memória como V1, V2… para UI.
  allVersions = allVersions.map((r, i) =>
    typeof r.version === 'number' && r.version > 0 ? r : { ...r, version: i + 1 },
  );

  let data: any = {};
  try {
    data = JSON.parse(estimate.data);
  } catch (_) {
    data = {};
  }

  // Recalcula com a configuração da Calculadora que gerou a estimativa (sem
  // id = estimativa anterior à configuração editável → padrão de fábrica).
  const usedConfig = await getAeConfigById(data?.aeConfigId);
  // Estimativas novas guardam as horas efetivas do cálculo (biblioteca +
  // ajustes manuais): reabrem iguais mesmo que a biblioteca mude depois.
  const snapshot = data?.aeNumbers && typeof data.aeNumbers === 'object' ? data.aeNumbers : null;
  const viewConfig: AEConfig = snapshot?.numbers
    ? {
        ...usedConfig.config,
        numbers: normalizeAEConfig({ numbers: snapshot.numbers }).numbers,
        nativeIntegrationHours: snapshot.nativeIntegrationHours || undefined,
      }
    : usedConfig.config;

  // Para o bloco do admin: versão usada × ativa, e se as horas da biblioteca
  // mudaram desde o cálculo (mesma versão, valores efetivos diferentes).
  const activeConfig = await getActiveAeConfig();
  let valuesChanged = false;
  if (snapshot?.numbers && activeConfig.id === usedConfig.id) {
    const current = resolveAEConfig(activeConfig.config, await getAeLibrary(), await getAeTrainingTiers());
    const selectedNative: string[] = Array.isArray(data?.selectedNativeConnections) ? data.selectedNativeConnections : [];
    const nativeOf = (cfg: AEConfig) => selectedNative.map((name) => cfg.nativeIntegrationHours?.[name] ?? null);
    valuesChanged =
      JSON.stringify(current.numbers) !== JSON.stringify(viewConfig.numbers) ||
      JSON.stringify(nativeOf(current)) !== JSON.stringify(nativeOf(viewConfig));
  }

  return (
    <AEViewClient
      aeConfig={viewConfig}
      aeConfigInfo={{
        usedId: usedConfig.id,
        usedAt: usedConfig.createdAt,
        activeId: activeConfig.id,
        activeAt: activeConfig.createdAt,
        valuesChanged,
      }}
      estimateId={estimate.id}
      clientName={estimate.clientName}
      zohoLink={estimate.zohoLink || null}
      resultHours={estimate.resultHours}
      needsSC={estimate.needsSC}
      version={typeof (estimate as any).version === 'number' ? (estimate as any).version : (() => {
        const found = allVersions.find(v => v.id === estimate.id);
        return found ? found.version : 1;
      })()}
      createdAt={estimate.createdAt}
      deletedAt={(estimate as any).deletedAt ? new Date((estimate as any).deletedAt).toISOString() : null}
      createdBy={Number(estimate.createdBy)}
      parentId={(estimate as any).parentId ?? null}
      data={data}
      packages={packages}
      variables={variables}
      categories={categories}
      allVersions={allVersions}
      owner={owner}
    />
  );
}
