import { DEFAULT_REGION_BUFFER_PCT, REGION_BUFFER_VARIABLE } from '@/lib/project-region';
import prisma from "@/lib/prisma";
import AdminClient from "./AdminClient";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { buildCategoryOrderBy, sortCategories } from "@/lib/category-utils";
import { getActiveAeConfig, listAeConfigs } from "@/lib/ae-config-server";
import { loadZohoConfig, zohoConfigured } from "@/lib/zoho";
import { loadEditorShortcuts } from "@/lib/editor-shortcuts-server";
import { loadFrameworkCatalog } from "@/lib/framework-catalog";
import { TRAINING_TIERS_SETTING_KEY, trainingPackagesOf } from "@/lib/training-tiers";
import { loadSegmentPermissions } from "@/lib/segment-permissions-server";

export default async function AdminPage() {
  const session = await getServerSession(authOptions);
  
  if (!session?.user || !session.user.isAdmin) {
    redirect('/');
  }

  // ===========================================================================
  // 🎛️  UPSERT AUTOMÁTICO da variável de DRN (% sobre Desenvolvimento).
  //     O cálculo do framework depende dela; se já existir, mantém o valor atual.
  //     As antigas SD_DISCOVERY_DEVOPS_PERCENT e SD_LIQUID_TO_DISCOVERY_PCT não
  //     são mais lidas por nada e deixaram de ser recriadas aqui.
  // ===========================================================================
  try {
    await prisma.variable.upsert({
      where: { key: 'SD_DRN_DEVOPS_PERCENT' },
      update: { isActive: true },
      create: {
        key:   'SD_DRN_DEVOPS_PERCENT',
        label: 'DRN - % sobre Desenvolvimento',
        labelEn: 'DRN - % over Development',
        value: '15',
        type:  'PERCENT',
        category: 'Solution Design',
        isActive: true
      }
    });
  } catch {
    /* se não der certo, seguimos de qualquer forma — o editor usa fallback hardcoded. */
  }

  // Buffer de região Brasil (% sobre o total do projeto inteiro), usado pelo
  // editor de estimativas quando a região do projeto é Brasil. Criada com 10%;
  // se já existir, mantém o valor ajustado aqui no Admin. Ver lib/project-region.ts.
  try {
    await prisma.variable.upsert({
      where: { key: REGION_BUFFER_VARIABLE },
      update: { isActive: true },
      create: {
        key: REGION_BUFFER_VARIABLE,
        label: 'Buffer Brasil - % sobre o total do projeto',
        labelEn: 'Brazil buffer - % over the project total',
        labelEs: 'Buffer Brasil - % sobre el total del proyecto',
        value: String(DEFAULT_REGION_BUFFER_PCT),
        type: 'PERCENT',
        category: 'Região',
        isActive: true,
      },
    });
  } catch {
    /* o editor usa o padrão de 10% se a variável não existir. */
  }

  const packages = await prisma.package.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'desc' },
    include: { category: true, skill: true }
  });

  let categories: any[];
  try {
    categories = await prisma.category.findMany({
      where: { isActive: true },
      orderBy: buildCategoryOrderBy() as any,
    });
  } catch {
    const rows = await prisma.category.findMany({ where: { isActive: true } });
    categories = sortCategories(rows as any);
  }

  const skills = await prisma.skill.findMany({
    where: { isActive: true },
    orderBy: { name: 'asc' }
  });

  const variables = await prisma.variable.findMany({
    where: { isActive: true },
    orderBy: { key: 'asc' },
  });

  const versions = await prisma.frameworkVersion.findMany({
    orderBy: { createdAt: 'desc' },
    include: { creator: { select: { id: true, name: true, email: true } } },
  });

  // Nunca mandar o hash da senha para o componente cliente.
  const users = (await prisma.user.findMany({
    orderBy: { email: 'asc' },
  })).map(({ password: _password, ...u }) => u);

  // Calculadora AE: configuração ativa (números e fórmulas) e histórico.
  const [activeAeConfig, aeConfigHistory] = await Promise.all([getActiveAeConfig(), listAeConfigs()]);
  // Zoho CRM: campos que entram no prompt de escopo (Admin › Zoho CRM).
  const zohoConfig = await loadZohoConfig();
  // Atalhos do editor (Biblioteca › Atalhos) e a árvore de itens para as regras.
  const editorShortcuts = await loadEditorShortcuts();
  const catalog = await loadFrameworkCatalog();
  const shortcutCatalog = {
    items: Object.entries(catalog.packagesByCategory).flatMap(([root, pkgs]) =>
      (pkgs || []).map((p: any) => ({ id: p.id, name: p.name, root, sub: String(p.__subcategory || '') }))),
    roots: catalog.categories.map((c) => ({ key: c, label: catalog.categoryLabels[c] || c })),
    subcategories: Object.entries(catalog.subcategoriesByCategory).flatMap(([root, subs]) =>
      subs.map((sub) => ({ key: sub, root, label: `${catalog.categoryLabels[root] || root} › ${catalog.categoryLabels[sub] || sub}` }))),
  };

  // Níveis de treinamento (Biblioteca › Treinamentos): a configuração em vigor,
  // os itens da categoria de treinamento e se já há algo salvo.
  const trainingLibrary = trainingPackagesOf(catalog).map((p: any) => ({
    id: Number(p.id), name: String(p.name || ''), nameEn: String(p.nameEn || ''), nameEs: String(p.nameEs || ''),
  }));
  const trainingTiersSaved = Boolean(
    await prisma.appSetting.findUnique({ where: { key: TRAINING_TIERS_SETTING_KEY }, select: { key: true } }).catch(() => null),
  );
  // Usuários › Permissões por segmento: a matriz em vigor (padrão, se nunca salva).
  const segmentPermissions = await loadSegmentPermissions({ fresh: true });

  return (
    <AdminClient 
      packages={packages} 
      categories={categories}
      skills={skills}
      variables={variables} 
      versions={versions} 
      users={users} 
      activeAeConfig={activeAeConfig}
      aeConfigHistory={aeConfigHistory}
      zohoConfig={zohoConfig}
      zohoConfigured={zohoConfigured()}
      editorShortcuts={editorShortcuts}
      shortcutCatalog={shortcutCatalog}
      trainingTiers={catalog.trainingTiers}
      trainingLibrary={trainingLibrary}
      trainingTiersSaved={trainingTiersSaved}
      segmentPermissions={segmentPermissions.matrix}
      segmentLevels={segmentPermissions.levels}
      segmentPermissionsSaved={segmentPermissions.saved}
    />
  );
}
