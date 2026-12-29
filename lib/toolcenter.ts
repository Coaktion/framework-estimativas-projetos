/**
 * Operações do Tool Center expostas para integrações (MCP).
 *
 * Tudo aqui age COMO o usuário dono da chave e segue as mesmas regras da tela:
 *  - só quem acessa o editor de escopos usa (Só leitura: só as ferramentas de leitura);
 *  - projeto visível = do próprio usuário ou não privado (igual à lista /sc);
 *  - versões são sempre CRIADAS — nada aqui altera ou apaga uma versão
 *    existente, um projeto ou o catálogo.
 *
 * O total de uma versão nova sai de lib/framework-estimate, o mesmo cálculo
 * que o editor faz, e o JSON gravado tem o formato que o editor lê.
 */

import { z } from 'zod';
import prisma from '@/lib/prisma';
import { canReadArea, canWriteArea } from '@/lib/segments';
import { canEditProject, canReadProject, projectVisibility } from '@/lib/project-access';
import { loadFrameworkCatalog, type FrameworkCatalog } from '@/lib/framework-catalog';
import {
  DEFAULT_TRAINING_TIER, TRAINING_TIERS, TRAINING_TIER_KEY, handoverOverrideCheckKey, handoverOverrideValKey,
  isHiddenByTier, resolveCatalogTrainingTiers, tierItemOf, trainingCategoriesOf, trainingTierOf,
} from '@/lib/training-tiers';
import {
  buildPriceSnapshot, customPackageKey, defaultPercents, estimateVersion, frameworkRules,
  parseCustomPackages, parseMarketplaceApps, safeJsonParse,
  MARKETPLACE_CATEGORY, REMOVED_CATEGORY,
} from '@/lib/framework-estimate';
import { SKILL_IMPL } from '@/lib/framework-calc';
import {
  MAX_DELIVERY_PHASES, PHASE_ALL, PHASE_COUNT_KEY, deliveryPhaseAssignmentOfLine, encodePhaseAssignment, itemPhaseKey,
  normalizePhaseCount, phaseBreakdownOf, type PhaseAssignment,
} from '@/lib/delivery-phases';
import {
  DEFAULT_NEW_REGION, PROJECT_REGIONS, REGION_BUFFER_PCT_KEY, REGION_BUFFER_VARIABLE, REGION_KEY,
  adminRegionBufferPct, normalizeRegion,
} from '@/lib/project-region';
import { ZENDESK_PLANS } from '@/lib/zendesk-plans';
import { nextVersionNumber, versionNameFor } from '@/lib/version-utils';
import type { ApiKeyUser } from '@/lib/api-keys';

export class ToolCenterError extends Error {
  constructor(message: string, readonly code: 'forbidden' | 'not_found' | 'invalid' = 'invalid') {
    super(message);
  }
}

export interface ToolCenterContext {
  user: ApiKeyUser;
  /** Origem pública do app (https://...), para devolver links do editor. */
  origin: string;
}

/**
 * Nível em Estimativas (Admin › Permissões por segmento), igual ao da tela:
 * ler exige Só leitura ou Total; criar projeto ou versão exige Total.
 */
function assertCanUse(ctx: ToolCenterContext, mode: 'read' | 'write' = 'read') {
  if (!canReadArea(ctx.user as any, 'scopes')) {
    throw new ToolCenterError('Seu usuário não tem acesso ao editor de escopos.', 'forbidden');
  }
  if (mode === 'write' && !canWriteArea(ctx.user as any, 'scopes')) {
    throw new ToolCenterError('Seu acesso às Estimativas é somente leitura: não é possível criar projetos nem versões.', 'forbidden');
  }
}

const userId = (ctx: ToolCenterContext) => parseInt(ctx.user.id);

/** Mesma regra de lib/project-access (canReadProject): admin vê tudo; os demais, os seus e os públicos. */
const visibleProjectsWhere = (ctx: ToolCenterContext) =>
  ctx.user.isAdmin ? { deletedAt: null } : { deletedAt: null, OR: [{ ownerId: userId(ctx) }, { isPrivate: false }] };

const editorUrl = (ctx: ToolCenterContext, projectId: number, versionId?: number) =>
  `${ctx.origin}/sc/project/${projectId}${versionId ? `?version_id=${versionId}` : ''}`;

async function findVisibleProject(ctx: ToolCenterContext, projectId: number) {
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: { owner: { select: { name: true, email: true } } },
  });
  // Projeto excluído (só na tela) não existe para a integração.
  if (!project || project.deletedAt || !canReadProject(project, ctx.user)) {
    throw new ToolCenterError(`Projeto ${projectId} não encontrado (ou é privado de outra pessoa).`, 'not_found');
  }
  return project;
}

const round1 = (n: number) => Math.round((Number(n) || 0) * 10) / 10;

// ---------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------

export const catalogInput = z.object({
  /** Filtra por nome/descrição do item (sem acento, sem caixa). */
  query: z.string().optional(),
  /** Só itens desta categoria raiz (nome interno, como devolvido em `modules`). */
  module: z.string().optional(),
  /** Inclui o texto de escopo incluído/excluído de cada item (mais longo). */
  includeScope: z.boolean().optional(),
});

const fold = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export async function getCatalog(ctx: ToolCenterContext, input: z.infer<typeof catalogInput>) {
  assertCanUse(ctx);
  const catalog = await loadFrameworkCatalog();
  const q = fold(input.query || '');

  const modules = catalog.categories.map((cat) => {
    const rec = catalog.categoryRecords[cat];
    return {
      module: cat,
      label: rec?.displayName || cat,
      implementationPhase: rec?.implementationPhase || 'SETUP',
      minPlanCS: rec?.minPlanCS || null,
      minPlanES: rec?.minPlanES || null,
      subcategories: (catalog.subcategoriesByCategory[cat] || []).map((s) => catalog.categoryRecords[s]?.displayName || s),
      itemCount: (catalog.packagesByCategory[cat] || []).length,
    };
  });

  const trainingTiers = resolveCatalogTrainingTiers(catalog);
  const trainingCats = new Set(trainingCategoriesOf(catalog));
  const items = catalog.categories
    .filter((cat) => !input.module || cat === input.module)
    .flatMap((cat) => (catalog.packagesByCategory[cat] || []).map((p: any) => ({ cat, p })))
    .filter(({ p }) => !q || fold(`${p.name} ${p.nameEn} ${p.tooltip} ${p.scopeIncluded}`).includes(q))
    .map(({ cat, p }) => ({
      id: p.id,
      name: p.name,
      module: cat,
      subcategory: p.__subcategory ? (catalog.categoryRecords[p.__subcategory]?.displayName || p.__subcategory) : null,
      unitHours: Number(p.hours) || 0,
      skill: p.skillName || null,
      description: p.tooltip || null,
      ...(input.includeScope ? { scopeIncluded: p.scopeIncluded || null, scopeExcluded: p.scopeExcluded || null } : {}),
      minPlanCS: p.minPlanCS || null,
      minPlanES: p.minPlanES || null,
      dependsOnItemId: p.dependsOnItemId || null,
      // Itens de treinamento: a hora vem do nível (null = não oferecido no nível).
      ...(trainingCats.has(cat) ? (() => {
        const tierItem = tierItemOf(trainingTiers, p.id);
        return { trainingTierHours: { enablement: tierItem?.enablement ?? null, ownership: tierItem?.ownership ?? null } };
      })() : {}),
    }));

  return {
    plans: ZENDESK_PLANS,
    defaultPercents: defaultPercents(catalog.variables),
    trainingTiers: {
      tiers: TRAINING_TIERS,
      default: DEFAULT_TRAINING_TIER,
      handover: trainingTiers.handover,
      modules: trainingCategoriesOf(catalog),
    },
    rules: [
      'Um item só conta se o módulo dele estiver marcado (create_estimate_version marca sozinho os módulos dos itens enviados).',
      'Item com minPlanCS/minPlanES acima do plano do cliente não conta; módulo com mínimo acima do plano também não.',
      'Item com dependsOnItemId só conta se o item de que depende tiver quantidade.',
      'Horas = quantidade × unitHours, a não ser que se informe um total manual (hours).',
      'Discovery, Validação e GP são percentuais calculados sobre as horas (defaultPercents); com qualquer hora de Solution Design o Discovery percentual vale 0.',
      `Treinamento tem nível (trainingTier: ${TRAINING_TIERS.join(' | ')}; padrão ${DEFAULT_TRAINING_TIER}). Handover: nenhum item de treinamento conta; entram duas linhas fixas, admin (${trainingTiers.handover.admin} h) e agente (${trainingTiers.handover.agent} h), ajustáveis em handoverHours. Enablement e Ownership: só contam os itens de treinamento com hora no nível (trainingTierHours), e a hora unitária é a do nível, não unitHours.`,
      'Projeto em fases (Fase 1, Fase 2…): informe phaseCount e a fase de cada item (phase), ou de um módulo/subcategoria inteiro (phaseDefaults). Item sem fase fica na Fase 1. Item presente em todas as fases: phase "all" (horas divididas igualmente). Item dividido entre fases: phaseQuantities com a quantidade de cada fase (a soma deve ser a quantity; as horas seguem a proporção). As fases não mudam o total: só agrupam as linhas. Go-Live não recebe fase: as horas dele são divididas igualmente entre todas as fases.',
      `Região do projeto (region: ${PROJECT_REGIONS.join(' | ')}; padrão ${DEFAULT_NEW_REGION}). Brasil acrescenta um buffer de ${adminRegionBufferPct(catalog.variables)}% (variável ${REGION_BUFFER_VARIABLE} do Admin) sobre o total de horas do projeto inteiro, numa linha própria (regionBuffer) já somada em grandTotal.`,
    ],
    modules,
    items,
  };
}

// ---------------------------------------------------------------------------
// Projetos
// ---------------------------------------------------------------------------

export const searchProjectsInput = z.object({
  query: z.string().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export async function searchProjects(ctx: ToolCenterContext, input: z.infer<typeof searchProjectsInput>) {
  assertCanUse(ctx);
  const q = String(input.query || '').trim();
  const projects = await prisma.project.findMany({
    where: {
      ...visibleProjectsWhere(ctx),
      ...(q ? { name: { contains: q, mode: 'insensitive' as const } } : {}),
    },
    include: {
      owner: { select: { name: true, email: true } },
      versions: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' }, take: 1 },
      _count: { select: { versions: { where: { deletedAt: null } } } },
    },
    orderBy: { updatedAt: 'desc' },
    take: input.limit ?? 20,
  });
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    owner: p.owner?.name || p.owner?.email,
    isPrivate: p.isPrivate,
    visibility: projectVisibility(p),
    canEdit: canEditProject(p, ctx.user),
    versionCount: p._count.versions,
    latestVersion: p.versions[0]
      ? {
          id: p.versions[0].id,
          name: p.versions[0].versionName,
          description: p.versions[0].description,
          totalHours: (p.versions[0] as any).totalHours ?? null,
          createdAt: p.versions[0].createdAt.toISOString(),
        }
      : null,
    url: editorUrl(ctx, p.id),
  }));
}

export const getProjectInput = z.object({ projectId: z.number().int() });

export async function getProject(ctx: ToolCenterContext, input: z.infer<typeof getProjectInput>) {
  assertCanUse(ctx);
  const project = await findVisibleProject(ctx, input.projectId);
  const versions = await prisma.projectVersion.findMany({
    where: { projectId: project.id, deletedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  return {
    id: project.id,
    name: project.name,
    owner: project.owner?.name || project.owner?.email,
    isPrivate: project.isPrivate,
    visibility: projectVisibility(project),
    // false = projeto público "outros só clonam": dá para ler, não para gravar versão.
    canEdit: canEditProject(project, ctx.user),
    url: editorUrl(ctx, project.id),
    versions: versions.map((v) => ({
      id: v.id,
      name: v.versionName,
      description: v.description,
      totalHours: (v as any).totalHours ?? null,
      technicalScopeLink: v.technicalScopeLink,
      zohoLink: v.zohoLink,
      createdAt: v.createdAt.toISOString(),
      url: editorUrl(ctx, project.id, v.id),
    })),
  };
}

export const createProjectInput = z.object({
  name: z.string().trim().min(1).max(120),
  isPrivate: z.boolean().optional(),
  /** Só para projeto público: true = os demais só veem e clonam (não editam). */
  othersCloneOnly: z.boolean().optional(),
});

export async function createProject(ctx: ToolCenterContext, input: z.infer<typeof createProjectInput>) {
  assertCanUse(ctx, 'write');
  const project = await prisma.project.create({
    data: {
      name: input.name,
      isPrivate: Boolean(input.isPrivate),
      othersCanEdit: Boolean(input.isPrivate) || !input.othersCloneOnly,
      ownerId: userId(ctx),
      status: 'DRAFT',
    },
  });
  return { id: project.id, name: project.name, url: editorUrl(ctx, project.id) };
}

// ---------------------------------------------------------------------------
// Versões de estimativa
// ---------------------------------------------------------------------------

const percentsInput = z.object({
  gp: z.number().min(0).max(100).optional(),
  discovery: z.number().min(0).max(100).optional(),
  validation: z.number().min(0).max(100).optional(),
}).optional();

/**
 * Conteúdo de uma estimativa — comum à simulação e à gravação.
 *
 * Simular e gravar são ferramentas SEPARADAS de propósito: os apps do Claude
 * guardam a permissão por ferramenta, então o usuário pode liberar a simulação
 * (só leitura) de vez e continuar aprovando cada gravação.
 */
const estimateFields = {
  plan: z.enum(ZENDESK_PLANS).optional(),
  sku: z.enum(['CS', 'ES']).optional(),
  deploymentType: z.enum(['new', 'optimization']).optional(),
  /** Região do projeto (lib/project-region.ts). Ausente = BR, como no editor. Brasil leva o buffer. */
  region: z.enum(PROJECT_REGIONS).optional(),
  /** Nível de treinamento (lib/training-tiers.ts). Ausente = enablement. */
  trainingTier: z.enum(['handover', 'enablement', 'ownership']).optional(),
  /** Horas das duas linhas do Handover, quando diferentes do padrão. */
  handoverHours: z.object({ admin: z.number().min(0).optional(), agent: z.number().min(0).optional() }).optional(),
  /** Número de fases de entrega (1 a 8). Ausente = a maior fase informada, ou 1. */
  phaseCount: z.number().int().min(1).max(MAX_DELIVERY_PHASES).optional(),
  items: z.array(z.object({
    id: z.number().int(),
    quantity: z.number().min(0),
    /** Total manual de horas da linha (substitui quantidade × horas). */
    hours: z.number().min(0).optional(),
    /** Fase de entrega do item (1…phaseCount), ou "all" (horas divididas igualmente entre as fases). */
    phase: z.union([z.number().int().min(1), z.literal('all')]).optional(),
    /** Item dividido entre fases: a quantidade em cada fase (as horas seguem a proporção). */
    phaseQuantities: z.array(z.object({ phase: z.number().int().min(1), quantity: z.number().min(0) })).optional(),
  })).default([]),
  customItems: z.array(z.object({
    module: z.string(),
    name: z.string().trim().min(1),
    unitHours: z.number().min(0),
    quantity: z.number().min(0).default(1),
    skill: z.string().optional(),
    scopeIncluded: z.string().optional(),
    scopeExcluded: z.string().optional(),
    phase: z.union([z.number().int().min(1), z.literal('all')]).optional(),
    phaseQuantities: z.array(z.object({ phase: z.number().int().min(1), quantity: z.number().min(0) })).optional(),
  })).default([]),
  marketplaceApps: z.array(z.object({
    name: z.string().trim().min(1),
    link: z.string().optional(),
    phase: z.union([z.number().int().min(1), z.literal('all')]).optional(),
  })).default([]),
  /**
   * Fase de um módulo inteiro ou de uma subcategoria (como o seletor "Fase de
   * todos" do editor). Vale para todos os itens do grupo; a fase do próprio
   * item (items[].phase) tem prioridade, e a da subcategoria vence a do módulo.
   */
  phaseDefaults: z.array(z.object({
    module: z.string(),
    subcategory: z.string().optional(),
    phase: z.union([z.number().int().min(1), z.literal('all')]),
  })).default([]),
  /** Módulos a marcar mesmo sem itens (os dos itens enviados são marcados sozinhos). */
  modules: z.array(z.string()).default([]),
  percents: percentsInput,
};

/** Título curto da versão: aparece no seletor de versões; detalhes vão no documento. */
const versionDescription = z.string().trim().min(1).max(120);

/** simulate_estimate: só calcula. O projeto é opcional (dá para simular antes de criá-lo). */
export const simulateInput = z.object({
  ...estimateFields,
  projectId: z.number().int().optional(),
});

/** create_estimate_version: grava uma versão nova. */
export const estimateInput = z.object({
  ...estimateFields,
  projectId: z.number().int(),
  description: versionDescription,
  technicalScopeLink: z.string().optional(),
  zohoLink: z.string().optional(),
  /**
   * Legado: a simulação virou simulate_estimate. Um cliente com a lista de
   * ferramentas antiga que mande dryRun=true recebe erro em vez de GRAVAR.
   */
  dryRun: z.boolean().optional(),
});

export type EstimateContent = z.infer<typeof simulateInput>;
type EstimateInput = z.infer<typeof estimateInput>;

/** Monta o JSON `data` da versão no formato do editor e lista o que não vai contar. */
export function buildVersionData(catalog: FrameworkCatalog, input: EstimateContent) {
  const warnings: string[] = [];
  const data: Record<string, any> = {
    __skuType: input.sku ?? 'CS',
    __planTier: input.plan ?? 'professional',
    __deploymentType: input.deploymentType ?? 'new',
    [TRAINING_TIER_KEY]: input.trainingTier ?? DEFAULT_TRAINING_TIER,
  };
  // Região: Brasil grava o % de buffer do Admin, como o editor faz ao salvar.
  const region = input.region ?? DEFAULT_NEW_REGION;
  data[REGION_KEY] = region;
  data[REGION_BUFFER_PCT_KEY] = region === 'BR' ? adminRegionBufferPct(catalog.variables) : null;
  (['admin', 'agent'] as const).forEach((audience) => {
    const hours = input.handoverHours?.[audience];
    if (hours === undefined) return;
    data[handoverOverrideCheckKey(audience)] = 'on';
    data[handoverOverrideValKey(audience)] = String(hours);
  });
  const rules = frameworkRules(catalog, data);
  const seen = new Set<number>();
  const modules = new Set<string>(input.modules);
  // Handover pedido explicitamente: marca a categoria de treinamento (as linhas fixas só contam com ela).
  if (input.trainingTier === 'handover') trainingCategoriesOf(catalog).slice(0, 1).forEach((c) => modules.add(c));

  for (const item of input.items) {
    if (seen.has(item.id)) {
      warnings.push(`Item ${item.id} veio mais de uma vez; vale a primeira ocorrência.`);
      continue;
    }
    seen.add(item.id);
    const pkg = rules.packageById[String(item.id)];
    if (!pkg) {
      warnings.push(`Item ${item.id} não existe no catálogo ativo e foi ignorado.`);
      continue;
    }
    if (item.quantity <= 0 && item.hours === undefined) continue;
    data[`item_${item.id}_qty`] = String(item.quantity);
    if (item.hours !== undefined) {
      data[`item_override_check_${item.id}`] = 'on';
      data[`item_override_val_${item.id}`] = String(item.hours);
    }
    modules.add(rules.packageRootCategoryById[String(item.id)]);
  }

  input.customItems.forEach((c, i) => {
    if (!catalog.categories.includes(c.module)) {
      warnings.push(`Item personalizado "${c.name}": módulo "${c.module}" não existe e o item foi ignorado.`);
      return;
    }
    const index = Date.now() + i;
    const set = (field: string, value: unknown) => { data[customPackageKey(c.module, index, field)] = value; };
    set('name', c.name);
    set('hours', c.unitHours);
    set('qty', c.quantity);
    set('skill', c.skill || SKILL_IMPL);
    set('scopeIn', c.scopeIncluded || '');
    set('scopeOut', c.scopeExcluded || '');
    set('overrideCheck', 'off');
    set('overrideVal', '');
    modules.add(c.module);
  });

  if (input.marketplaceApps.length) {
    data.marketplace_apps = JSON.stringify(
      input.marketplaceApps.map((a, i) => ({ id: Date.now() + i, name: a.name, link: a.link || '' })),
    );
    modules.add(MARKETPLACE_CATEGORY);
  } else {
    data.marketplace_apps = '[]';
  }

  applyPhases(catalog, input, data, warnings);

  modules.forEach((m) => {
    if (!m) return;
    if (!catalog.categories.includes(m)) {
      warnings.push(`Módulo "${m}" não existe e foi ignorado.`);
      return;
    }
    data[`check_area_${m}`] = 'on';
    if (!rules.isCategoryOnPlan(m)) warnings.push(`Módulo "${m}" não está disponível no plano ${data.__planTier} (${data.__skuType}): nada nele conta.`);
  });

  // O que foi enviado mas não vai contar (plano ou dependência).
  const rulesWithData = frameworkRules(catalog, data);
  seen.forEach((id) => {
    const pkg = rulesWithData.packageById[String(id)];
    if (!pkg || !data[`item_${id}_qty`]) return;
    if (!rulesWithData.isAvailable(pkg)) {
      warnings.push(`Item ${id} (${pkg.name}) não está disponível no plano ${data.__planTier} (${data.__skuType}) e não conta.`);
    } else if (rulesWithData.trainingTier && rulesWithData.isTrainingCategory(rulesWithData.packageRootCategoryById[String(id)])
      && isHiddenByTier(rulesWithData.trainingConfig, id, rulesWithData.trainingTier)) {
      warnings.push(rulesWithData.trainingTier === 'handover'
        ? `Item ${id} (${pkg.name}) não conta: no nível Handover os itens de treinamento dão lugar às duas linhas fixas.`
        : `Item ${id} (${pkg.name}) não é oferecido no nível ${rulesWithData.trainingTier} e não conta.`);
    } else if (!rulesWithData.isPackageVisible(pkg)) {
      warnings.push(`Item ${id} (${pkg.name}) depende do item ${pkg.dependsOnItemId}, que não tem quantidade, e não conta.`);
    }
  });

  return { data, warnings };
}

const foldName = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

/**
 * Faseamento (lib/delivery-phases.ts): grava `__phaseCount` e a fase de cada
 * linha no mesmo formato do editor. Fase 1 não é gravada (é o padrão).
 */
function applyPhases(catalog: FrameworkCatalog, input: EstimateContent, data: Record<string, any>, warnings: string[]) {
  const asked = [
    ...input.items.map((i) => i.phase),
    ...input.customItems.map((c) => c.phase),
    ...input.marketplaceApps.map((a) => a.phase),
    ...input.phaseDefaults.map((d) => d.phase),
    ...input.items.flatMap((i) => (i.phaseQuantities || []).map((q) => q.phase)),
    ...input.customItems.flatMap((c) => (c.phaseQuantities || []).map((q) => q.phase)),
  ].filter((p): p is number => typeof p === 'number');
  const askedAll = [...input.items, ...input.customItems, ...input.marketplaceApps, ...input.phaseDefaults]
    .some((x: any) => x.phase === PHASE_ALL || (x.phaseQuantities || []).length > 0);
  const maxAsked = asked.length ? Math.max(...asked) : 1;
  const count = normalizePhaseCount(input.phaseCount ?? maxAsked);
  if (input.phaseCount === undefined && maxAsked > MAX_DELIVERY_PHASES) {
    warnings.push(`O máximo é ${MAX_DELIVERY_PHASES} fases.`);
  }
  if (count <= 1) {
    if (asked.some((p) => p > 1) || askedAll) warnings.push('phaseCount = 1: as fases informadas foram ignoradas (tudo na Fase 1).');
    return;
  }
  data[PHASE_COUNT_KEY] = count;

  /** Valor a gravar (formato do editor), ou undefined quando nada foi pedido. */
  const valid = (
    phase: number | 'all' | undefined,
    what: string,
    quantities?: Array<{ phase?: number; quantity?: number }>,
  ): string | undefined => {
    if (quantities && quantities.length) {
      const parts: Array<{ phase: number; qty: number }> = [];
      quantities.forEach((q) => {
        const phase = Number(q.phase) || 1;
        if (phase > count) warnings.push(`${what}: fase ${phase} maior que phaseCount (${count}); quantidade ignorada.`);
        else parts.push({ phase, qty: Number(q.quantity) || 0 });
      });
      if (parts.length) {
        const a: PhaseAssignment = {
          kind: 'split',
          parts: Array.from({ length: count }, (_, i) => ({
            phase: i + 1,
            qty: parts.filter((p) => p.phase === i + 1).reduce((acc, p) => acc + p.qty, 0),
          })),
        };
        return encodePhaseAssignment(a);
      }
    }
    if (phase === undefined) return undefined;
    if (phase === PHASE_ALL) return PHASE_ALL;
    if (phase > count) {
      warnings.push(`${what}: fase ${phase} maior que phaseCount (${count}); ficou na Fase 1.`);
      return '';
    }
    return encodePhaseAssignment({ kind: 'single', phase });
  };
  const store = (key: string, stored: string) => {
    if (stored) data[key] = stored;
    else delete data[key];
  };

  // 1) módulo inteiro, 2) subcategoria — a mais específica vence.
  const moduleDefault: Record<string, string> = {};
  const sorted = [...input.phaseDefaults].sort((a, b) => Number(Boolean(a.subcategory)) - Number(Boolean(b.subcategory)));
  sorted.forEach((d) => {
    if (!catalog.categories.includes(d.module)) {
      warnings.push(`phaseDefaults: módulo "${d.module}" não existe e foi ignorado.`);
      return;
    }
    const phase = valid(d.phase, `phaseDefaults ${d.module}${d.subcategory ? ` / ${d.subcategory}` : ''}`);
    if (phase === undefined) return;
    let pkgs = (catalog.packagesByCategory[d.module] || []) as any[];
    if (d.subcategory) {
      const wanted = foldName(d.subcategory);
      pkgs = pkgs.filter((p) => p.__subcategory && (
        foldName(p.__subcategory) === wanted || foldName(catalog.categoryRecords[p.__subcategory]?.displayName) === wanted
      ));
      if (!pkgs.length) {
        warnings.push(`phaseDefaults: subcategoria "${d.subcategory}" não encontrada em "${d.module}" e foi ignorada.`);
        return;
      }
    } else {
      moduleDefault[d.module] = phase;
    }
    pkgs.forEach((p) => store(itemPhaseKey(p.id), phase));
  });

  // 3) fase do próprio item.
  input.items.forEach((item) => {
    const phase = valid(item.phase, `Item ${item.id}`, item.phaseQuantities);
    if (phase !== undefined) store(itemPhaseKey(item.id), phase);
    const asked = (item.phaseQuantities || []).reduce((acc, q) => acc + (Number(q.quantity) || 0), 0);
    if (item.phaseQuantities?.length && Math.abs(asked - item.quantity) > 1e-9) {
      warnings.push(`Item ${item.id}: a soma de phaseQuantities (${asked}) não bate com quantity (${item.quantity}); as horas seguem a proporção informada.`);
    }
  });

  // Personalizados e apps: fase própria ou a do módulo.
  parseCustomPackages(data).forEach((cp) => {
    const ownItem = input.customItems.find((c) => c.module === cp.category && c.name === cp.name);
    const phase = valid(ownItem?.phase, `Item personalizado "${cp.name}"`, ownItem?.phaseQuantities) ?? moduleDefault[cp.category];
    if (phase !== undefined) store(customPackageKey(cp.category, cp.index, 'phase'), phase);
  });
  const apps = parseMarketplaceApps(data);
  if (apps.length) {
    data.marketplace_apps = JSON.stringify(apps.map((app: any, i: number) => {
      const phase = valid(input.marketplaceApps[i]?.phase, `App "${app.name}"`) ?? moduleDefault[MARKETPLACE_CATEGORY];
      return phase ? { ...app, phase } : app;
    }));
  }
}

/** Itens que o usuário escondeu no editor: lá eles não contam, então aqui também não. */
async function hiddenItemsOf(ctx: ToolCenterContext): Promise<number[]> {
  const pref = await prisma.userPreference.findUnique({ where: { userId: userId(ctx) } }).catch(() => null);
  const raw = safeJsonParse<any>(pref?.hiddenItems, []);
  return Array.isArray(raw) ? raw.map(Number).filter(Number.isFinite) : [];
}

/** Resumo legível de uma estimativa: totais por skill e por módulo, e as linhas. */
function summarize(catalog: FrameworkCatalog, totals: ReturnType<typeof estimateVersion>, data: Record<string, any> = {}) {
  const label = (cat: string) =>
    cat === REMOVED_CATEGORY ? 'Itens fora da biblioteca atual' : (catalog.categoryRecords[cat]?.displayName || cat);
  // Faseamento: fase de cada linha e horas por fase (com Discovery, Validação,
  // GP e DRN rateados pela mesma regra do detalhamento do editor).
  const phaseCount = normalizePhaseCount(data[PHASE_COUNT_KEY]);
  const phaseSources = {
    data, customPackages: parseCustomPackages(data), marketplaceApps: parseMarketplaceApps(data), phaseCount,
  };
  const phaseOf = (line: (typeof totals.lines)[number]) => deliveryPhaseAssignmentOfLine(line, phaseSources);
  /** Fase de uma linha no resumo: número, "todas" ou a quantidade por fase. */
  const phaseInfo = (line: (typeof totals.lines)[number]) => {
    const a = phaseOf(line);
    if (a.kind === 'all') return { phase: 'todas', phaseSplit: true };
    if (a.kind === 'split') return { phase: 'dividido', phaseQuantities: a.parts.filter((p) => p.qty > 0).map((p) => ({ phase: p.phase, quantity: p.qty })) };
    return { phase: a.phase };
  };
  const byPhase = phaseCount > 1
    ? phaseBreakdownOf(totals, phaseOf, phaseCount, label).phases.map((p) => ({
        phase: p.phase,
        itemHours: round1(p.total),
        totalHours: round1(p.totalWithVariables),
        variables: { discovery: round1(p.contrib.discovery), validation: round1(p.contrib.validation), gp: round1(p.contrib.gp), drn: round1(p.contrib.drn) },
        modules: p.rows.map((r) => ({
          module: r.cat, label: label(r.cat), itemHours: round1(r.total), totalHours: round1(r.totalWithVariables),
          variables: { discovery: round1(r.contrib.discovery), validation: round1(r.contrib.validation), gp: round1(r.contrib.gp), drn: round1(r.contrib.drn) },
        })),
      }))
    : null;
  return {
    phaseCount,
    ...(byPhase ? { byPhase } : {}),
    region: normalizeRegion(data[REGION_KEY]),
    // Buffer de região (Brasil): % sobre o total do projeto inteiro, já somado em grandTotal.
    ...(totals.bufferVal > 0
      ? { regionBuffer: { percent: totals.bufferPct, hours: totals.bufferVal }, totalBeforeBuffer: totals.totalBeforeBuffer }
      : {}),
    grandTotal: totals.grandTotal,
    bySkill: Object.fromEntries(Object.entries(totals.skillTotals).filter(([, v]) => v > 0)),
    byModule: Object.entries(totals.catTotals)
      .map(([module, hours]) => ({ module, label: label(module), itemHours: round1(hours) }))
      .sort((a, b) => b.itemHours - a.itemHours),
    variables: {
      discovery: totals.discVal,
      validation: totals.validVal,
      gp: totals.gpVal,
      drn: totals.drnVal,
      discoveryMode: totals.discoveryMode,
    },
    lines: totals.lines.map((l) => ({
      ...(l.packageId != null ? { itemId: l.packageId } : {}),
      kind: l.kind,
      name: l.label,
      module: label(l.category),
      quantity: l.quantity,
      unitHours: l.unitHours,
      hours: round1(l.hours),
      skill: l.skill,
      // Go-Live não tem fase: as horas são divididas igualmente entre as fases.
      ...(phaseCount > 1 ? phaseInfo(l) : {}),
    })),
  };
}

/** Monta e calcula a estimativa (sem gravar): o mesmo resultado para simular e para salvar. */
async function computeEstimate(ctx: ToolCenterContext, input: EstimateContent) {
  const catalog = await loadFrameworkCatalog();
  const hiddenIds = await hiddenItemsOf(ctx);

  const { data, warnings } = buildVersionData(catalog, input);
  hiddenIds.forEach((id) => {
    delete data[itemPhaseKey(id)];
    if (data[`item_${id}_qty`]) {
      warnings.push(`Item ${id} está oculto no seu editor e não conta (no editor ele também não apareceria). Mostre o item no editor ou remova-o da estimativa.`);
      delete data[`item_${id}_qty`];
      delete data[`item_override_check_${id}`];
      delete data[`item_override_val_${id}`];
    }
  });
  data.__priceSnapshot = buildPriceSnapshot(catalog, data);

  const defaults = defaultPercents(catalog.variables);
  const version = {
    data,
    gpPercent: input.percents?.gp ?? defaults.gp,
    discoveryPercent: input.percents?.discovery ?? defaults.discovery,
    validationPercent: input.percents?.validation ?? defaults.validation,
    gpOverride: null,
    discoveryOverride: null,
    validationOverride: null,
  };
  const totals = estimateVersion(catalog, version, { hiddenIds, priceMode: 'current' });
  return { data, version, totals, warnings, summary: summarize(catalog, totals, data) };
}

export async function simulateEstimate(ctx: ToolCenterContext, input: EstimateContent) {
  assertCanUse(ctx);
  const project = input.projectId !== undefined ? await findVisibleProject(ctx, input.projectId) : null;
  const { warnings, summary } = await computeEstimate(ctx, input);
  return {
    saved: false,
    ...(project ? { project: { id: project.id, name: project.name } } : {}),
    warnings,
    ...summary,
  };
}

export async function createEstimateVersion(ctx: ToolCenterContext, input: EstimateInput) {
  assertCanUse(ctx, 'write');
  if (input.dryRun) {
    throw new ToolCenterError('Para só calcular, use a ferramenta simulate_estimate. create_estimate_version sempre grava uma versão nova.');
  }
  const project = await findVisibleProject(ctx, input.projectId);
  if (!canEditProject(project, ctx.user)) {
    throw new ToolCenterError(
      `O projeto ${project.id} é público só para consulta: apenas o dono grava versões. Crie um projeto seu (create_project) e grave a versão nele.`,
      'forbidden',
    );
  }
  const { data, version, totals, warnings, summary } = await computeEstimate(ctx, input);

  const existing = await prisma.projectVersion.findMany({ where: { projectId: project.id }, select: { versionName: true } });
  const created = await prisma.projectVersion.create({
    data: {
      projectId: project.id,
      versionName: versionNameFor(nextVersionNumber(existing.map((v) => v.versionName))),
      description: input.description,
      data: JSON.stringify(data),
      technicalScopeLink: input.technicalScopeLink || null,
      zohoLink: input.zohoLink || null,
      gpPercent: version.gpPercent,
      discoveryPercent: version.discoveryPercent,
      validationPercent: version.validationPercent,
      safetyHours: null,
      totalHours: totals.grandTotal,
      createdBy: userId(ctx),
    },
  });
  await prisma.project.update({ where: { id: project.id }, data: { updatedAt: new Date() } });

  return {
    saved: true,
    project: { id: project.id, name: project.name },
    version: { id: created.id, name: created.versionName, url: editorUrl(ctx, project.id, created.id) },
    warnings,
    ...summary,
  };
}

export const getVersionInput = z.object({ versionId: z.number().int() });

export async function getVersion(ctx: ToolCenterContext, input: z.infer<typeof getVersionInput>) {
  assertCanUse(ctx);
  const version = await prisma.projectVersion.findUnique({ where: { id: input.versionId } });
  if (!version || version.deletedAt) throw new ToolCenterError(`Versão ${input.versionId} não encontrada.`, 'not_found');
  const project = await findVisibleProject(ctx, version.projectId);
  const catalog = await loadFrameworkCatalog();
  const data = safeJsonParse<Record<string, any>>(version.data, {});
  const totals = estimateVersion(catalog, version);
  return {
    project: { id: project.id, name: project.name },
    version: {
      id: version.id,
      name: version.versionName,
      description: version.description,
      savedTotalHours: (version as any).totalHours ?? null,
      plan: data.__planTier ?? null,
      sku: data.__skuType ?? null,
      deploymentType: data.__deploymentType ?? null,
      trainingTier: trainingTierOf(data),
      phaseCount: normalizePhaseCount(data[PHASE_COUNT_KEY]),
      region: normalizeRegion(data[REGION_KEY]),
      technicalScopeLink: version.technicalScopeLink,
      zohoLink: version.zohoLink,
      createdAt: version.createdAt.toISOString(),
      url: editorUrl(ctx, project.id, version.id),
    },
    customItems: parseCustomPackages(data).map((c) => ({ module: c.category, name: c.name, scopeIncluded: c.scopeIn || null, scopeExcluded: c.scopeOut || null })),
    marketplaceApps: parseMarketplaceApps(data).map((a: any) => a?.name).filter(Boolean),
    ...summarize(catalog, totals, data),
  };
}
