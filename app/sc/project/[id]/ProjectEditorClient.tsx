'use client';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/components/LanguageProvider';
import { formatHoursMinutes } from '@/lib/format-hours';
import {
  ZENDESK_PLANS, PLAN_LABEL, DEFAULT_PLAN, DEFAULT_SKU,
  normalizePlanTier, normalizeSkuType, isPackageAvailable,
  isCategoryAvailable,
  type ZendeskPlanTier, type ZendeskSku,
} from '@/lib/zendesk-plans';
import {
  packageName, packageTooltip, categoryName as categoryNameOf,
  packageHaystack, categoryHaystack, matchesQuery,
} from '@/lib/localized-names';
import { buildScopePrompt } from '@/lib/scope-export';
import { buildFrameworkScopeInput } from '@/lib/scope-framework';
import {
  MAX_DELIVERY_PHASES, PHASE_ALL, PHASE_COUNT_KEY, defaultSplit, deliveryPhaseAssignmentOfLine, describePhaseAssignment,
  encodePhaseAssignment, itemPhaseKey, parsePhaseAssignment, splitQuantityOf, type PhaseAssignment,
  normalizePhaseCount, phaseBreakdownOf, sortBreakdownRows,
} from '@/lib/delivery-phases';
import { zohoSectionFor } from '@/lib/zoho-section';
import {
  computeFrameworkTotals, lineEligibility, normalizePhase, roundHalfUp,
  CORE_SKILLS, SKILL_IMPL, SKILL_SD, SKILL_DEV, SKILL_DESIGN, SKILL_GP, SKILL_NONE, VARIABLE_KEYS,
  type CalcLine, type ShareKey,
} from '@/lib/framework-calc';
import { useUnsavedChangesGuard } from '@/lib/use-unsaved-changes';
import {
  DEFAULT_NEW_REGION, PROJECT_REGIONS, REGION_BUFFER_PCT_KEY, REGION_KEY, normalizeRegion, regionBufferPct,
  type ProjectRegion,
} from '@/lib/project-region';
import NumericInput from '@/components/NumericInput';
import ExportPreview from '@/components/ExportPreview';
import { EDITOR_VIEW_COOKIE, serializeEditorView, type EditorView } from '@/lib/editor-view';
import {
  exportCsv, exportXlsx, exportPdf, exportPng, safeFileBase,
  type ExportDocument, type ExportFormat,
} from '@/lib/project-export';

import { Fragment, useState, useMemo, useEffect, useTransition, useRef, useCallback } from 'react';
import {
  Save, Copy, Download, Link as LinkIcon, Box, Check, ChevronDown, Plus, Trash2, Search, Zap, Layout, Settings, Users, Loader2,
  CheckSquare, MessageSquare, AlertTriangle, ShieldCheck, CheckCircle2, RotateCcw, EyeOff, Eye, X, ChevronRight,
  ArrowUp, ArrowDown, Pencil, Rows3, Columns2, LayoutGrid, ChevronsUpDown, History
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { saveProjectVersionAction, cloneProjectVersionAction } from './actions';
import { nextVersionNumber, versionNameFor } from '@/lib/version-utils';
import { renameProjectAction, updateProjectVisibilityAction } from '../../actions';
import CloneProjectDialog, { visibilityOf, useVisibilityOptions } from '../../CloneProjectDialog';
import VersionsDialog from './VersionsDialog';
import { deleteProjectVersionAction, updateVersionDescriptionAction } from './actions';
import { useSession } from 'next-auth/react';
import MigrationSummary from '@/components/MigrationSummary';
import { isMigrationHoursMissing, MIGRATION_SCOPE_ITEMS, readAeMigrationCopy } from '@/lib/migration';
import {
  appliedCount, reconcileShortcuts, shortcutFlagKey, shortcutName, turnOffShortcut, type EditorShortcut,
} from '@/lib/editor-shortcuts';
import { updateUserPreferenceAction, savePresetAction, deletePresetAction } from '@/lib/preferences';
import {
  DEFAULT_TRAINING_TIER, TRAINING_AUDIENCES, TRAINING_TIERS, TRAINING_TIER_KEY, carryTierSelection, handoverHours,
  handoverLabel, handoverLineId, handoverOverrideCheckKey, handoverOverrideValKey, isHiddenByTier, normalizeTrainingTier,
  normalizeTrainingTiers, resolveCatalogTrainingTiers, tierHoursOf, trainingCategoriesOf, trainingTierOf,
  type TrainingAudience, type TrainingTier, type TrainingTiersConfig,
} from '@/lib/training-tiers';
import { handoverCalcLines } from '@/lib/framework-estimate';

/**
 * Preferência de exibição de cada usuário: SÓ a ordem. O agrupamento (categoria
 * → subcategoria → item) vem exclusivamente do painel Admin.
 */
type LayoutConfig = {
  categoryOrder: string[];
  subcategoryOrder: Record<string, string[]>;
  itemOrder: Record<string, string[]>;
};

/** Itens cadastrados direto na categoria raiz (sem subcategoria no Admin). */
const ROOT_SUBCATEGORY = '';
/** Agrupadores das linhas que não são itens da biblioteca. */
const CUSTOM_SUBCATEGORY = '__custom__';
const MARKETPLACE_SUBCATEGORY = '__marketplace__';
/** Categoria do Admin que recebe a seção de apps de Marketplace. */
const MARKETPLACE_CATEGORY = 'Marketplace';
const MARKETPLACE_APP_HOURS = 5;
/**
 * Agrupador das linhas que só existem no retrato de preços da versão (item
 * removido da biblioteca ou sem categoria ativa) quando ela é exibida com os
 * valores originais.
 */
const REMOVED_CATEGORY = '__removed__';

function safeJsonParse<T>(value: string | null | undefined, fallback: T): T {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function moveItem<T>(list: T[], fromIndex: number, toIndex: number) {
  const next = [...list];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

/** Ids de itens ocultos sempre como número (presets antigos gravavam texto). */
function normalizeIdList(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.map((v) => Number(v)).filter((v) => Number.isFinite(v))));
}

function parseIdList(raw: unknown): string[] {
  const parsed = typeof raw === 'string' ? safeJsonParse<any>(raw, []) : raw;
  return Array.isArray(parsed) ? parsed.map(String) : [];
}

function getVariableNumber(variables: any[] | null | undefined, keys: string[], fallback: number) {
  const hit = variables?.find((v: any) => keys.includes(v.key));
  const parsed = parseFloat(hit?.value ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

const SKILL_BREAKDOWN_SUBITEMS: Record<string, { key: string; label: string; source: string }[]> = {
  'Implantação': [
    { key: 'implantacao.workshop', label: 'Workshop', source: 'implantacao_workshop' },
    { key: 'implantacao.discovery', label: 'Discovery', source: 'implantacao_discovery' },
    { key: 'implantacao.setup', label: 'Setup', source: 'implantacao_setup' },
    { key: 'implantacao.validacao', label: 'Validação', source: 'implantacao_validacao' },
    { key: 'implantacao.treinamento', label: 'Treinamento', source: 'implantacao_treinamento' },
    { key: 'implantacao.golive', label: 'Go-Live e Pós Go-live', source: 'implantacao_golive' },
  ],
  'GP': [],
  'Solution Design': [
    { key: 'sd.discovery', label: 'Discovery', source: 'sd_discovery' },
    { key: 'sd.desenvolvimento', label: 'DRN - Desenvolvimento', source: 'sd_desenvolvimento' },
  ],
  'Desenvolvimento': [],
  'Design': [],
};


type TFunc = (key: string, params?: Record<string, any>) => string;

/**
 * Colunas das variáveis proporcionais no Detalhamento por Categoria.
 *
 * Existe como tabela porque a cor sozinha não identificava nada: as três
 * parcelas apareciam como números coloridos empilhados à direita e o leitor
 * tinha de subir até a legenda do toggle para descobrir qual era qual. Agora
 * cada uma tem um cabeçalho de coluna, um rótulo curto repetido no mobile e a
 * mesma cor — a cor virou reforço, não a única pista.
 */
const BREAKDOWN_VARIABLE_COLUMNS = [
  {
    key: 'discovery' as const,
    labelKey: 'ae.discovery',
    shortKey: 'ae.discovery',
    textClass: 'text-brand-dark',
    dotClass: 'bg-[#a9e29a]',
    chipClass:
      'border-slate-200 dark:border-[color:var(--border-main)] bg-slate-100 dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)]',
  },
  {
    key: 'validation' as const,
    labelKey: 'ae.validation',
    shortKey: 'ae.validation',
    textClass: 'text-brand-dark',
    dotClass: 'bg-[#2f7a2a]',
    chipClass:
      'border-slate-200 dark:border-[color:var(--border-main)] bg-slate-100 dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)]',
  },
  {
    key: 'gp' as const,
    labelKey: 'editor.skillGP',
    shortKey: 'editor.skillGP',
    textClass: 'text-brand-secondary dark:text-[color:var(--secondary)]',
    dotClass: 'bg-brand-secondary',
    chipClass:
      'border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50 dark:bg-[color:var(--bg-input-solid)] text-brand-secondary dark:text-[color:var(--secondary)]',
  },
  {
    // DRN (SD > Desenvolvimento): % sobre as horas de Dev, repartido entre os itens de Dev.
    key: 'drn' as const,
    labelKey: 'editor.breakdownColDrn',
    shortKey: 'editor.breakdownColDrn',
    textClass: 'text-brand-dark',
    dotClass: 'bg-cyan-500',
    chipClass:
      'border-slate-200 dark:border-[color:var(--border-main)] bg-slate-100 dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)]',
  },
];

/**
 * Uma célula numérica do detalhamento.
 *
 * No desktop entra numa coluna que já tem cabeçalho; no mobile, onde o grid
 * colapsa, ela imprime o próprio rótulo — do contrário o número voltaria a ser
 * um valor solto sem identificação, que era exatamente o problema.
 */
function BreakdownCell({
  value,
  labelKey,
  prefix = '',
  className = '',
  muted = false,
  small = false,
}: {
  value: number;
  labelKey: string;
  prefix?: string;
  className?: string;
  muted?: boolean;
  small?: boolean;
}) {
  const { t } = useTranslation();
  const tone = muted ? 'text-slate-400 dark:text-[color:var(--text-muted)]' : className;
  return (
    <span className="flex items-baseline justify-end gap-1 shrink-0">
      <span className="md:hidden text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
        {t(labelKey)}
      </span>
      <span className={`${small ? 'text-caption' : 'text-label'} font-medium tabular-nums ${tone}`}>
        {prefix}{Number(value || 0).toFixed(1)}
      </span>
    </span>
  );
}

const SUBITEM_LABEL_KEYS: Record<string, string> = {
  'implantacao.workshop': 'editor.subitemWorkshop',
  'implantacao.discovery': 'editor.subitemDiscovery',
  'implantacao.setup': 'editor.subitemSetup',
  'implantacao.validacao': 'editor.subitemValidation',
  'implantacao.treinamento': 'editor.subitemTraining',
  'implantacao.golive': 'editor.subitemGoLive',
  'sd.discovery': 'editor.subitemDiscovery',
  'sd.desenvolvimento': 'editor.subitemDev',
};

function subitemLabel(t: TFunc, subitemKey: string, fallback: string): string {
  const key = SUBITEM_LABEL_KEYS[subitemKey];
  return key ? t(key) : fallback;
}

/** Nomes de skill vêm do banco; traduzimos apenas os cinco padrão. */
const SKILL_LABEL_KEYS: Record<string, string> = {
  'Implantação': 'editor.skillImplementation',
  'GP': 'editor.skillGP',
  'Solution Design': 'editor.skillSolutionDesign',
  'Desenvolvimento': 'editor.skillDevelopment',
  'Design': 'editor.skillDesign',
  [SKILL_NONE]: 'editor.skillNone',
};

/** Ordem das skills no resumo lateral. */
const LIVE_SUMMARY_SKILLS = ['Implantação', 'Solution Design', 'Desenvolvimento', 'Design', 'GP'];

/** Horas com uma casa no resumo lateral: 47,5h. */
function fmtLiveHours(value: unknown): string {
  const n = Number(value) || 0;
  return `${(Math.round(n * 10) / 10).toFixed(1).replace('.', ',')}h`;
}

/** Horas inteiras no cabeçalho das categorias: 18h. */
function fmtWholeHours(value: unknown): string {
  return `${Math.round(Number(value) || 0)}h`;
}

function skillLabel(t: TFunc, name: string): string {
  const key = SKILL_LABEL_KEYS[name];
  return key ? t(key) : name;
}

function domSafeId(value: string) {
  return String(value).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function subcategoryKey(category: string, subcategory: string) {
  return `${category}::${subcategory}`;
}

/** Subcategoria (no Admin) de um item já carregado pela página. */
function subcategoryOf(pkg: any): string {
  return String(pkg?.__subcategory || ROOT_SUBCATEGORY);
}

/**
 * Monta a ordem de exibição a partir da estrutura do Admin.
 *
 * Da preferência salva do usuário aproveitamos SÓ a ordem (de categorias,
 * subcategorias e itens) e apenas para nomes que ainda existem — categoria
 * removida no Admin não volta como "fantasma", e agrupamentos pessoais antigos
 * (itemSubcategories) são ignorados.
 */
function normalizeLayoutConfig(
  rawLayout: any,
  categories: string[],
  packagesByCategory: Record<string, any[]>,
  subcategoriesByCategory: Record<string, string[]>,
): LayoutConfig {
  const known = new Set(categories);
  const savedCategoryOrder: string[] = Array.isArray(rawLayout?.categoryOrder) ? rawLayout.categoryOrder : [];
  const categoryOrder = uniqueStrings([...savedCategoryOrder.filter((c) => known.has(c)), ...categories]);
  const subcategoryOrder: Record<string, string[]> = {};
  const itemOrder: Record<string, string[]> = {};

  categories.forEach((category) => {
    const pkgs = packagesByCategory[category] || [];
    const withItems = new Set(pkgs.map(subcategoryOf));
    const adminSubs = (subcategoriesByCategory?.[category] || []).filter((s) => withItems.has(s));
    const savedSubs: string[] = (rawLayout?.subcategoryOrder?.[category] || []).filter((s: string) => adminSubs.includes(s));
    const orderedSubs = uniqueStrings([...savedSubs, ...adminSubs]);
    // Itens da própria raiz vêm sempre primeiro, sem cabeçalho de subcategoria.
    subcategoryOrder[category] = withItems.has(ROOT_SUBCATEGORY) ? [ROOT_SUBCATEGORY, ...orderedSubs] : orderedSubs;

    subcategoryOrder[category].forEach((subcategory) => {
      const key = subcategoryKey(category, subcategory);
      const ids = pkgs.filter((p) => subcategoryOf(p) === subcategory).map((p) => String(p.id));
      const saved: string[] = rawLayout?.itemOrder?.[key] || [];
      itemOrder[key] = uniqueStrings([...saved.filter((id) => ids.includes(id)), ...ids]);
    });
  });

  return { categoryOrder, subcategoryOrder, itemOrder };
}

export default function ProjectEditorClient({ project, categories, categoryLabels, categoryRecords, packagesByCategory, subcategoriesByCategory, orphanPackages, currentVersion, allVersions, variables, preferences, initialView, shortcuts, trainingTiers, readOnly = false, ownerLocked = false, canClone = false, canManage = false }: any) {
  const { t } = useTranslation();
  const { language, dateLocale } = useLanguage();

  // Modo de exibição (ultracompacto / duas colunas): vale para todas as
  // estimativas e fica lembrado num cookie — ver lib/editor-view.ts.
  const [editorView, setEditorView] = useState<EditorView>(() => ({
    ultra: Boolean(initialView?.ultra),
    twoColumns: Boolean(initialView?.twoColumns),
    moduleChips: Boolean(initialView?.moduleChips),
    hideEmpty: Boolean(initialView?.hideEmpty),
  }));
  const ultraCompact = editorView.ultra;
  const twoColumns = editorView.ultra && editorView.twoColumns;
  // Linhas vazias = quantidade 0 ou em branco (um ajuste manual com horas conta
  // como preenchido, para nunca esconder horas que estão no total).
  const hideEmptyLines = editorView.hideEmpty;
  const isLineFilled = (id: number | string) =>
    (parseFloat(formData?.[`item_${id}_qty`] || 0) || 0) > 0 || formData?.[`item_override_check_${id}`] === 'on';
  const updateEditorView = (patch: Partial<EditorView>) => {
    const next = { ...editorView, ...patch };
    setEditorView(next);
    document.cookie = `${EDITOR_VIEW_COOKIE}=${serializeEditorView(next)}; path=/; max-age=31536000; SameSite=Lax`;
  };

  // Rótulo de categoria no idioma ativo, caindo no rótulo PT se não houver tradução.
  const catLabelOf = useCallback(
    (cat: string) => {
      if (cat === REMOVED_CATEGORY) return t('editor.removedItemsCategory');
      const record = categoryRecords?.[cat];
      return record ? categoryNameOf(record, language) : String(categoryLabels?.[cat] || cat);
    },
    [categoryRecords, categoryLabels, language, t],
  );
  /** Rótulo canônico em português (o prompt do escopo é sempre pt-BR). */
  const catLabelPt = useCallback(
    (cat: string) => cat === REMOVED_CATEGORY
      ? 'Itens fora da biblioteca atual'
      : String(categoryRecords?.[cat]?.displayName || categoryLabels?.[cat] || cat),
    [categoryRecords, categoryLabels],
  );
  /** Rótulo de um agrupador de linhas (subcategoria do Admin ou agrupador especial). */
  const subLabelOf = useCallback(
    (sub: string) => {
      if (sub === ROOT_SUBCATEGORY) return t('editor.noSubcategory');
      if (sub === CUSTOM_SUBCATEGORY) return t('common.manual');
      if (sub === MARKETPLACE_SUBCATEGORY) return t('editor.marketplaceApps');
      return catLabelOf(sub);
    },
    [t, catLabelOf],
  );
  const subLabelPt = useCallback(
    (sub: string) => {
      if (sub === ROOT_SUBCATEGORY) return '';
      if (sub === CUSTOM_SUBCATEGORY) return 'Itens personalizados';
      if (sub === MARKETPLACE_SUBCATEGORY) return 'Apps de Marketplace';
      return catLabelPt(sub);
    },
    [catLabelPt],
  );
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [hiddenItems, setHiddenItems] = useState<number[]>(() => normalizeIdList(safeJsonParse(preferences?.hiddenItems, [])));
  const [presetName, setPresetName] = useState('');
  const [showPresets, setShowPresets] = useState(false);
  const [showHiddenTab, setShowHiddenTab] = useState(false);
  const [isModuleSelectOpen, setIsModuleSelectOpen] = useState(false);
  const moduleSelectRef = useRef<HTMLDivElement>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [layoutConfig, setLayoutConfig] = useState<LayoutConfig>(() =>
    normalizeLayoutConfig(safeJsonParse(preferences?.layoutConfig, {}), categories, packagesByCategory, subcategoriesByCategory)
  );

  const presets = safeJsonParse(preferences?.presets, []);

  const orderedCategories = useMemo(() => {
    const known = new Set(categories);
    return uniqueStrings([...(layoutConfig.categoryOrder || []).filter((c: string) => known.has(c)), ...categories]);
  }, [layoutConfig.categoryOrder, categories]);
  const handleSavePreset = async () => {
    if (!presetName) return;
    await savePresetAction(presetName, hiddenItems.map(String), layoutConfig);
    setPresetName('');
    alert(t('editor.presetSaved'));
  };

  // Initial state from currentVersion.data. O retrato de preços (`__priceSnapshot`)
  // fica FORA do formData: é gerado no salvar, não é algo que o usuário edita.
  const initialParsedData = useMemo<any>(() => {
    try {
      return currentVersion?.data ? JSON.parse(currentVersion.data) : {};
    } catch (e) {
      return {};
    }
  }, [currentVersion?.data]);
  const [formData, setFormData] = useState<any>(() => {
    const { __priceSnapshot, ...rest } = initialParsedData || {};
    // Projeto sem versão: a primeira já nasce com nível de treinamento. Versão
    // salva antes dos níveis continua sem (itens com a hora da biblioteca).
    if (!currentVersion) return { ...rest, [TRAINING_TIER_KEY]: DEFAULT_TRAINING_TIER };
    return rest;
  });

  /** Tem hora lançada neste projeto (quantidade ou ajuste manual)? */
  const itemHasHours = (id: number, data: any = formData) =>
    (parseFloat(data?.[`item_${id}_qty`] || 0) || 0) > 0 || data?.[`item_override_check_${id}`] === 'on';

  /** Zera quantidade e ajuste manual dos itens informados. */
  const clearItemHours = (ids: number[]) => {
    if (!ids.length) return;
    setFormData((prev: any) => {
      const next = { ...prev };
      ids.forEach((id) => {
        delete next[`item_${id}_qty`];
        delete next[`item_override_check_${id}`];
        delete next[`item_override_val_${id}`];
      });
      return next;
    });
  };

  const packageNameById = (id: number) => {
    const pkg = (Object.values(packagesByCategory || {}).flat() as any[]).find((p: any) => Number(p.id) === Number(id));
    return pkg ? packageName(pkg, language) : `#${id}`;
  };

  /**
   * Ocultar um item que tem horas neste projeto zera essas horas (depois de
   * confirmar). Item oculto nunca conta hora — e, zerando no projeto, todos os
   * usuários continuam vendo o mesmo total.
   */
  const confirmHidingClearsHours = (ids: number[]): boolean => {
    const withHours = ids.filter((id) => itemHasHours(id));
    if (!withHours.length) return true;
    const names = withHours.map(packageNameById).join(', ');
    if (!confirm(t('editor.hideClearsHoursConfirm', { count: withHours.length, names }))) return false;
    clearItemHours(withHours);
    return true;
  };

  const applyPreset = async (preset: any) => {
    const presetHiddenItems = normalizeIdList(preset?.hiddenItems);
    const newlyHidden = presetHiddenItems.filter((id) => !hiddenItems.includes(id));
    if (!confirmHidingClearsHours(newlyHidden)) return;
    setHiddenItems(presetHiddenItems);
    const nextLayout = normalizeLayoutConfig(preset.layoutConfig || layoutConfig, categories, packagesByCategory, subcategoriesByCategory);
    setLayoutConfig(nextLayout);
    await updateUserPreferenceAction({
      hiddenItems: JSON.stringify(presetHiddenItems),
      layoutConfig: JSON.stringify(nextLayout)
    });
  };

  const handleDeletePreset = async (name: string) => {
    if (confirm(t('editor.confirmDeletePreset', { name }))) {
      await deletePresetAction(name);
      alert(t('editor.presetDeleted'));
    }
  };

  const toggleHideItem = async (id: number) => {
    const isHidden = hiddenItems.includes(id);
    if (!isHidden && !confirmHidingClearsHours([id])) return;
    const newHidden = isHidden
      ? hiddenItems.filter(i => i !== id)
      : [...hiddenItems, id];
    setHiddenItems(newHidden);
    await updateUserPreferenceAction({ hiddenItems: JSON.stringify(newHidden) });
  };

  /** "Mostrar" todos os itens ocultos que têm horas neste projeto (banner de aviso). */
  const unhideItems = async (ids: number[]) => {
    const newHidden = hiddenItems.filter((i) => !ids.includes(i));
    setHiddenItems(newHidden);
    await updateUserPreferenceAction({ hiddenItems: JSON.stringify(newHidden) });
  };

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (!isModuleSelectOpen) return;
      if (moduleSelectRef.current && !moduleSelectRef.current.contains(event.target as Node)) {
        setIsModuleSelectOpen(false);
      }
    };

    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [isModuleSelectOpen]);

  // Nome do projeto editável no próprio título (clique → campo; Enter/fora salva, Esc cancela).
  const [projectName, setProjectName] = useState<string>(project?.name || '');
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);

  const startEditingName = () => {
    setNameDraft(projectName);
    setIsEditingName(true);
  };

  const commitProjectName = async () => {
    const next = nameDraft.trim();
    setIsEditingName(false);
    if (!next || next === projectName) return;
    const previous = projectName;
    setProjectName(next); // otimista: o título já mostra o nome novo
    setIsRenaming(true);
    try {
      const result = await renameProjectAction(project.id, next);
      setProjectName(result.name);
    } catch (e) {
      console.error(e);
      setProjectName(previous);
      alert(t('editor.projectRenameError'));
    } finally {
      setIsRenaming(false);
    }
  };

  // Numeração automática: o nome da versão é sempre definido pelo servidor
  // (V1, V2...). Aqui só calculamos o próximo número para exibir na janela de salvar.
  const versionName: string = currentVersion?.versionName || '';
  const nextVersionLabel = versionNameFor(
    nextVersionNumber((allVersions || []).map((v: any) => v.versionName)),
  );
  // No seletor a descrição vai encurtada: o <select> nativo cresce até caber a
  // opção mais longa e empurrava os botões do cabeçalho para fora da tela.
  // A descrição inteira continua no title do seletor e no card da versão.
  const VERSION_LABEL_MAX = 70;

  // Identificação (descrição) da versão aberta: editável a qualquer momento,
  // sem criar versão nova — ver updateVersionDescriptionAction.
  const [versionDescription, setVersionDescription] = useState<string>(currentVersion?.description || '');
  const [isEditingDescription, setIsEditingDescription] = useState(false);
  const [descriptionDraft, setDescriptionDraft] = useState('');
  const [isSavingDescription, setIsSavingDescription] = useState(false);
  const descriptionOf = (v: any) => (currentVersion && v?.id === currentVersion.id ? versionDescription : v?.description) || '';

  const commitVersionDescription = async () => {
    const next = descriptionDraft.trim();
    if (!currentVersion) return;
    if (!next) { alert(t('editor.versionDescriptionRequired')); return; }
    setIsEditingDescription(false);
    if (next === versionDescription) return;
    const previous = versionDescription;
    setVersionDescription(next);
    setIsSavingDescription(true);
    try {
      const result = await updateVersionDescriptionAction(project.id, currentVersion.id, next);
      setVersionDescription(result.description);
    } catch (e) {
      console.error(e);
      setVersionDescription(previous);
      alert(t('editor.versionDescriptionError'));
    } finally {
      setIsSavingDescription(false);
    }
  };

  const versionFullLabel = (v: any) =>
    descriptionOf(v) ? `${v.versionName} — ${descriptionOf(v)}` : v.versionName;
  const versionOptionLabel = (v: any) => {
    const desc = String(descriptionOf(v)).trim();
    if (!desc) return v.versionName;
    return `${v.versionName} — ${desc.length > VERSION_LABEL_MAX ? `${desc.slice(0, VERSION_LABEL_MAX - 1).trimEnd()}…` : desc}`;
  };
  // Janela de salvar: atualizar a versão atual ou criar uma nova (com descrição).
  const [isSaveDialogOpen, setIsSaveDialogOpen] = useState(false);
  const [saveMode, setSaveMode] = useState<'update' | 'new'>(currentVersion ? 'update' : 'new');
  const [newVersionDescription, setNewVersionDescription] = useState('');
  const [techLink, setTechLink] = useState(currentVersion?.technicalScopeLink || '');
  const [zohoLink, setZohoLink] = useState(currentVersion?.zohoLink || '');
  
  const [percents, setPercents] = useState(() => ({
    gp: currentVersion?.gpPercent ?? getVariableNumber(variables, ['GP_STANDARD', 'GP_PERCENTAGE'], 25),
    discovery: currentVersion?.discoveryPercent ?? getVariableNumber(variables, ['DISCOVERY_STANDARD'], 0),
    validation: currentVersion?.validationPercent ?? getVariableNumber(variables, ['VALIDATION_STANDARD'], 0),
  }));

  const [overrides, setOverrides] = useState({
    gp: currentVersion?.gpOverride ?? null,
    discovery: currentVersion?.discoveryOverride ?? null,
    validation: currentVersion?.validationOverride ?? null,
  });

  // UI States
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  // Subcategorias recolhidas, por chave categoria + subcategoria.
  const [collapsedSubcats, setCollapsedSubcats] = useState<Record<string, boolean>>({});
  // Detalhamento por categoria: começa recolhido para não empurrar o resumo para baixo.
  const [categoryBreakdownOpen, setCategoryBreakdownOpen] = useState(false);
  // Detalhamento por categoria por fase: acordeão, também recolhido por padrão.
  const [phaseBreakdownOpen, setPhaseBreakdownOpen] = useState(false);
  /**
   * Somar Discovery, Validação, GP e DRN proporcionais aos totais do detalhamento.
   * Ligado por padrão: é a visão que fecha com o total geral do projeto.
   * Desligado = só horas de itens.
   */
  const [breakdownWithVariables, setBreakdownWithVariables] = useState(true);
  // SKU e tier do Zendesk: definem quais itens da biblioteca estão disponíveis.
  // Persistidos dentro do JSON `data` da versão, então não exigem coluna nova.
  const [skuType, setSkuType] = useState<ZendeskSku>(() => {
    try {
      const saved = currentVersion?.data ? JSON.parse(currentVersion.data) : {};
      return normalizeSkuType(saved.__skuType ?? DEFAULT_SKU);
    } catch {
      return DEFAULT_SKU;
    }
  });
  const [planTier, setPlanTier] = useState<ZendeskPlanTier>(() => {
    try {
      const saved = currentVersion?.data ? JSON.parse(currentVersion.data) : {};
      return normalizePlanTier(saved.__planTier ?? DEFAULT_PLAN);
    } catch {
      return DEFAULT_PLAN;
    }
  });
  /**
   * Nova implantação × Otimização de instância existente.
   *
   * Mesmo controle que já existe na Calculadora AE. Hoje é informativo: não
   * altera cálculo nenhum, apenas viaja no prompt do Escopo Técnico para que a
   * skill saiba se o documento fala de uma implantação do zero ou de um ajuste
   * sobre um Zendesk já em produção. Fica no JSON `data`, como SKU e plano, e
   * portanto não exige coluna nova.
   */
  /**
   * Região do projeto. Brasil leva o buffer de região (% do Admin, variável
   * REGION_BUFFER_BR) sobre o total do projeto inteiro. Estimativa nova
   * começa em Brasil; versão antiga sem região abre como "não informada" (sem
   * buffer, total igual ao salvo). Ver lib/project-region.ts.
   */
  const [projectRegion, setProjectRegion] = useState<ProjectRegion | ''>(() => {
    try {
      const saved = currentVersion?.data ? JSON.parse(currentVersion.data) : {};
      const region = normalizeRegion(saved[REGION_KEY]);
      if (region) return region;
      return currentVersion ? '' : DEFAULT_NEW_REGION;
    } catch {
      return currentVersion ? '' : DEFAULT_NEW_REGION;
    }
  });
  /** % de buffer gravado na versão (mudanças no Admin não alteram versões salvas). */
  const savedRegionBufferPct = useMemo(() => {
    try {
      const saved = currentVersion?.data ? JSON.parse(currentVersion.data) : {};
      return saved[REGION_BUFFER_PCT_KEY];
    } catch {
      return undefined;
    }
  }, [currentVersion]);
  const bufferPct = regionBufferPct(projectRegion || null, savedRegionBufferPct, variables);
  const fmtPct = (value: unknown) => String(Math.round((Number(value) || 0) * 100) / 100).replace('.', language === 'en' ? '.' : ',');
  const [deploymentType, setDeploymentType] = useState<'new' | 'optimization'>(() => {
    try {
      const saved = currentVersion?.data ? JSON.parse(currentVersion.data) : {};
      return saved.__deploymentType === 'optimization' ? 'optimization' : 'new';
    } catch {
      return 'new';
    }
  });
  /**
   * Faseamento: em quantas fases o projeto será entregue (padrão 1). Fica no
   * JSON `data` (`__phaseCount`), como SKU e plano; a fase de cada item
   * também (ver lib/delivery-phases.ts). Não altera o cálculo: só agrupa.
   */
  const [phaseCount, setPhaseCount] = useState<number>(() => {
    try {
      const saved = currentVersion?.data ? JSON.parse(currentVersion.data) : {};
      return normalizePhaseCount(saved[PHASE_COUNT_KEY]);
    } catch {
      return 1;
    }
  });
  const isPhased = phaseCount > 1;
  const [openBreakdownCats, setOpenBreakdownCats] = useState<Record<string, boolean>>({});

  // Flatten packages for easy lookup
  const allPackages = useMemo<any[]>(() => {
    return Object.values(packagesByCategory).flat() as any[];
  }, [packagesByCategory]);

  // Migração vinda da Calculadora AE: o discovery (cópia gravada no "Criar
  // estimativa") e o aviso enquanto a estimativa técnica não tem horas.
  const aeMigration = useMemo(() => readAeMigrationCopy(formData), [formData]);
  const migrationTechnicalItemId = useMemo<number | null>(
    () => allPackages.find((p: any) => p.name === MIGRATION_SCOPE_ITEMS.technical)?.id ?? null,
    [allPackages],
  );
  const migrationHoursMissing = isMigrationHoursMissing(formData || {}, migrationTechnicalItemId);

  const packageRootCategoryById = useMemo<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    Object.entries(packagesByCategory || {}).forEach(([rootCat, pkgs]) => {
      (pkgs || []).forEach((p: any) => {
        map[String(p.id)] = rootCat;
      });
    });
    return map;
  }, [packagesByCategory]);

  /**
   * A categoria passou na porteira de plano dela?
   *
   * Vale para categorias raiz E subcategorias, porque `categoryRecords` traz
   * todas. É uma porteira INDEPENDENTE da restrição do item: a categoria pode
   * cair inteira mesmo que nenhum item dentro dela tenha restrição própria —
   * é assim que "ADPP" desaparece fora do Suite Enterprise em vez de aparecer
   * como uma seção vazia.
   */
  const isCategoryOnPlan = useCallback(
    (catName: string) => {
      const record = categoryRecords?.[catName];
      // Categoria sem registro (não deveria acontecer) não é escondida — o
      // default do sistema todo é inclusivo.
      if (!record) return true;
      return isCategoryAvailable(record, skuType, planTier);
    },
    [categoryRecords, skuType, planTier],
  );

  /**
   * Um item está no escopo quando as DUAS porteiras passam: a do próprio item e
   * a da categoria de origem dele (que pode ser uma subcategoria mesclada na
   * raiz durante o carregamento da página).
   */
  const isAvailable = useCallback(
    (pkg: any) => {
      if (!isPackageAvailable(pkg, skuType, planTier)) return false;
      // Porteira de plano da categoria de origem e de todos os pais dela.
      let sourceCat = pkg?.categoryName;
      const seen = new Set<string>();
      while (sourceCat && !seen.has(sourceCat)) {
        if (!isCategoryOnPlan(sourceCat)) return false;
        seen.add(sourceCat);
        sourceCat = categoryRecords?.[sourceCat]?.parentName;
      }
      return true;
    },
    [skuType, planTier, isCategoryOnPlan, categoryRecords],
  );

  /** Quantos itens da biblioteca o filtro de plano está excluindo agora. */
  const planExcludedCount = useMemo(() => {
    return (allPackages || []).filter((pkg: any) => !isAvailable(pkg)).length;
  }, [allPackages, isAvailable]);

  /** Categorias raiz escondidas pela porteira de plano — mostradas como aviso. */
  const planExcludedCategories = useMemo(() => {
    return (categories || []).filter((cat: string) => !isCategoryOnPlan(cat));
  }, [categories, isCategoryOnPlan]);

  /**
   * Ordem de exibição já filtrada pelo plano.
   *
   * `orderedCategories` continua completo de propósito: é ele que a reordenação
   * usa, para que uma categoria escondida pelo plano não perca a posição dela
   * quando o usuário trocar o tier de volta.
   */
  const visibleCategories = useMemo(() => {
    return orderedCategories.filter((cat: string) => isCategoryOnPlan(cat));
  }, [orderedCategories, isCategoryOnPlan]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const results: any[] = [];
    const pushUnique = (key: string, item: any) => {
      if (results.some((r) => r.__key === key)) return;
      results.push({ ...item, __key: key });
    };

    visibleCategories.forEach((cat: string) => {
      const label = catLabelOf(cat);
      // Busca nos dois idiomas: um usuário em PT encontra digitando em EN e vice-versa.
      const catHay = categoryHaystack(categoryRecords?.[cat] || { name: cat, displayName: categoryLabels?.[cat] });
      if (matchesQuery(catHay, q)) {
        pushUnique(`cat:${cat}`, { type: 'category', cat, label });
      }

      const subcats = layoutConfig.subcategoryOrder?.[cat] || [];
      subcats.forEach((subcategory: string) => {
        if (subcategory === ROOT_SUBCATEGORY) return;
        const subHay = categoryHaystack(categoryRecords?.[subcategory] || { name: subcategory, displayName: categoryLabels?.[subcategory] });
        if (matchesQuery(subHay, q)) {
          pushUnique(`subcat:${cat}:${subcategory}`, {
            type: 'subcategory',
            cat,
            subcategory,
            label: subLabelOf(subcategory),
            subtitle: label
          });
        }
      });
    });

    allPackages.forEach((p: any) => {
      // Itens fora do plano não devem aparecer na busca — clicar num resultado
      // levaria a uma seção que não existe na tela.
      if (!isAvailable(p)) return;
      // packageHaystack cobre nome e tooltip em PT, EN e ES.
      if (!matchesQuery(packageHaystack(p), q)) return;

      const itemId = String(p.id);
      const cat = packageRootCategoryById[itemId] || p.categoryName;
      if (!cat) return;

      const catLabel = catLabelOf(cat);
      const subcategory = subcategoryOf(p);

      pushUnique(`item:${itemId}`, {
        type: 'item',
        cat,
        subcategory,
        itemId,
        label: packageName(p, language),
        subtitle: subcategory === ROOT_SUBCATEGORY ? catLabel : `${catLabel} • ${subLabelOf(subcategory)}`,
        isHidden: hiddenItems.includes(Number(p.id))
      });
    });

    return results.slice(0, 20);
  }, [
    searchQuery,
    visibleCategories,
    isAvailable,
    categoryLabels,
    categoryRecords,
    catLabelOf,
    language,
    t,
    layoutConfig.subcategoryOrder,
    subLabelOf,
    allPackages,
    packageRootCategoryById,
    hiddenItems
  ]);




  const goToSearchResult = async (result: any) => {
    const cat = result?.cat;
    if (!cat) return;

    setShowHiddenTab(false);
    setFormData((prev: any) => ({
      ...prev,
      [`check_area_${cat}`]: 'on'
    }));
    setCollapsedSections((prev) => ({
      ...prev,
      [cat]: false
    }));

    if (result?.type === 'item' && result?.isHidden) {
      await toggleHideItem(parseInt(result.itemId));
    }

    const targetId =
      result?.type === 'subcategory'
        ? `subcat_${domSafeId(cat)}_${domSafeId(result.subcategory)}`
        : `cat_section_${domSafeId(cat)}`;

    requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      if (result?.type === 'item' && result?.itemId) {
        const qtyKey = `item_${result.itemId}_qty`;
        setFormData((prev: any) => {
          const currentQty = parseFloat(prev?.[qtyKey] || 0);
          if (currentQty > 0) return prev;
          return { ...prev, [qtyKey]: 1 };
        });

        requestAnimationFrame(() => {
          const input = document.querySelector(`input[name="item_${result.itemId}_qty"]`) as HTMLInputElement | null;
          if (input) {
            input.scrollIntoView({ behavior: 'smooth', block: 'center' });
            input.focus();
            input.select();
          }
        });
      }
    });

    setSearchQuery('');
    setIsSearchOpen(false);
  };

  useEffect(() => {
    setLayoutConfig((current) => normalizeLayoutConfig(current, categories, packagesByCategory, subcategoriesByCategory));
  }, [categories, packagesByCategory, subcategoriesByCategory]);

  const persistLayoutConfig = async (nextLayout: LayoutConfig) => {
    const normalized = normalizeLayoutConfig(nextLayout, categories, packagesByCategory, subcategoriesByCategory);
    setLayoutConfig(normalized);
    await updateUserPreferenceAction({ layoutConfig: JSON.stringify(normalized) });
  };

  const reorderCategory = async (category: string, direction: 'up' | 'down') => {
    // Troca de lugar com a categoria VISÍVEL vizinha (as escondidas pelo plano
    // mantêm a posição delas na lista completa).
    const visibleIndex = visibleCategories.indexOf(category);
    if (visibleIndex === -1) return;
    const neighbour = visibleCategories[direction === 'up' ? visibleIndex - 1 : visibleIndex + 1];
    if (!neighbour) return;

    const currentIndex = orderedCategories.indexOf(category);
    const nextIndex = orderedCategories.indexOf(neighbour);
    if (currentIndex === -1 || nextIndex === -1) return;

    await persistLayoutConfig({
      ...layoutConfig,
      categoryOrder: moveItem(orderedCategories, currentIndex, nextIndex)
    });
  };

  const setCategoryChecked = (category: string, checked: boolean) => {
    setFormData((prev: any) => {
      // Atalhos ligados acompanham a seleção de módulos pelo efeito de
      // reconciliação (ver lib/editor-shortcuts.ts).
      return { ...prev, [`check_area_${category}`]: checked ? 'on' : 'off' };
    });
  };

  /* ------------------------------------------------------------------------ */
  /*      ATALHOS (Admin › Biblioteca › Atalhos) — ver lib/editor-shortcuts.ts  */
  /* ------------------------------------------------------------------------ */
  // Cada atalho ligado preenche os itens das regras que valem agora e desfaz
  // (se intocado) o que deixou de valer. Só preenchem quantidades, que
  // continuam editáveis como qualquer outra.
  const activeShortcuts: EditorShortcut[] = useMemo(
    () => ((shortcuts || []) as EditorShortcut[]).filter((sc) => sc.isActive),
    [shortcuts],
  );
  const shortcutCatalog = useMemo(
    () => ({ categories, categoryRecords: categoryRecords || {}, packagesByCategory: packagesByCategory || {} }),
    [categories, categoryRecords, packagesByCategory],
  );
  /** Avalia os atalhos com plano, SKU e tipo de projeto atuais (que ficam em estados próprios). */
  const reconcileWithMeta = (data: any) => {
    const meta = { __skuType: skuType, __planTier: planTier, __deploymentType: deploymentType };
    const result = reconcileShortcuts({ ...data, ...meta }, activeShortcuts, shortcutCatalog, { hiddenIds: hiddenItems.map(Number) });
    (Object.keys(meta) as Array<keyof typeof meta>).forEach((key) => {
      if (key in data) result[key] = data[key];
      else delete result[key];
    });
    return result;
  };
  const toggleShortcut = (sc: EditorShortcut, on: boolean) => {
    setFormData((prev: any) => (on
      ? reconcileWithMeta({ ...prev, [shortcutFlagKey(sc.key)]: 'on' })
      : turnOffShortcut(prev, sc)));
  };
  // Reação a qualquer mudança da estimativa (módulos, itens, plano, tipo de
  // projeto). A primeira renderização não reconcilia: abrir uma versão não
  // pode marcá-la como alterada.
  const shortcutBaselineRef = useRef<string | null>(null);
  useEffect(() => {
    const signature = JSON.stringify([formData, skuType, planTier, deploymentType, hiddenItems]);
    if (shortcutBaselineRef.current === null) { shortcutBaselineRef.current = signature; return; }
    if (shortcutBaselineRef.current === signature) return;
    shortcutBaselineRef.current = signature;
    if (!activeShortcuts.some((sc) => formData?.[shortcutFlagKey(sc.key)] === 'on')) return;
    const next = reconcileWithMeta(formData);
    if (JSON.stringify(next) !== JSON.stringify(formData)) setFormData(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formData, skuType, planTier, deploymentType, hiddenItems, activeShortcuts]);

  const reorderSubcategory = async (category: string, subcategory: string, direction: 'up' | 'down') => {
    // Os itens da raiz ficam sempre no topo; só as subcategorias do Admin trocam de lugar.
    const currentOrder = (layoutConfig.subcategoryOrder[category] || []).filter((s) => s !== ROOT_SUBCATEGORY);
    const currentIndex = currentOrder.indexOf(subcategory);
    if (currentIndex === -1) return;

    const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= currentOrder.length) return;

    await persistLayoutConfig({
      ...layoutConfig,
      subcategoryOrder: {
        ...layoutConfig.subcategoryOrder,
        [category]: moveItem(currentOrder, currentIndex, nextIndex)
      }
    });
  };

  const reorderItemInSubcategory = async (category: string, subcategory: string, itemId: string, direction: 'up' | 'down') => {
    const key = subcategoryKey(category, subcategory);
    const currentOrder = layoutConfig.itemOrder[key] || [];
    const currentIndex = currentOrder.indexOf(itemId);
    if (currentIndex === -1) return;

    const nextIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (nextIndex < 0 || nextIndex >= currentOrder.length) return;

    await persistLayoutConfig({
      ...layoutConfig,
      itemOrder: {
        ...layoutConfig.itemOrder,
        [key]: moveItem(currentOrder, currentIndex, nextIndex)
      }
    });
  };

  const [customPackages, setCustomPackages] = useState<any[]>(() => {
    try {
      // ✅ Parser via REGEX: extrai corretamente categoria / index / field,
      // mesmo com categorias que contenham underscore, acentos ou espaços.
      //   custom_pkg_{CATEGORY}_{INDEX}_{FIELD}
      const PKG_NAME_RE = /^custom_pkg_(.+)_(\d+)_name$/;
      const snake: Record<string, string> = {
        overrideCheck: 'override_check',
        overrideVal:  'override_val',
        scopeIn:      'scope_in',
        scopeOut:     'scope_out'
      };
      const buildKey = (category: string, index: string | number, field: string) =>
        `custom_pkg_${category}_${index}_${snake[field] ?? field}`;

      const safeFormData = formData && typeof formData === 'object' ? formData : {};
      const extracted: any[] = [];
      Object.keys(safeFormData).forEach(key => {
        const m = typeof key === 'string' ? key.match(PKG_NAME_RE) : null;
        if (!m) return;
        const [, category, index] = m;
        try {
          extracted.push({
            id: `${category}_${index}`,
            category,
            index: Number(index),
            name: safeFormData[buildKey(category, index, 'name')],
            hours: safeFormData[buildKey(category, index, 'hours')],
            qty: safeFormData[buildKey(category, index, 'qty')],
            skill: safeFormData[buildKey(category, index, 'skill')] || 'Implantação',
            scopeIn: safeFormData[buildKey(category, index, 'scopeIn')],
            scopeOut: safeFormData[buildKey(category, index, 'scopeOut')],
            overrideCheck: safeFormData[buildKey(category, index, 'overrideCheck')] === 'on',
            overrideVal: safeFormData[buildKey(category, index, 'overrideVal')],
            phase: safeFormData[buildKey(category, index, 'phase')]
          });
        } catch {
          /* ignora pacote com campos quebrados */
        }
      });

      return extracted;
    } catch (e) {
      console.error('[editor] pacotes personalizados ilegíveis (usando lista vazia):', e);
      return [];
    }
  });

  const [marketplaceApps, setMarketplaceApps] = useState<any[]>(() => {
    try {
      return formData.marketplace_apps ? JSON.parse(formData.marketplace_apps) : [];
    } catch (e) {
      return [];
    }
  });

  // ---------------------------------------------------------------------------
  // Retrato de preços da versão: horas, skill e tags de cada item no momento em
  // que a versão foi salva. Permite reabrir a versão com os valores ORIGINAIS
  // mesmo depois de a biblioteca mudar, e avisar quando algo mudou.
  // ---------------------------------------------------------------------------
  type PriceSnapshot = {
    v: number;
    savedAt?: string;
    drnPct?: number;
    /** h = horas unitárias, s = skill, x = tags de não incidência, n = nome, c = categoria raiz. */
    items: Record<string, { h: number; s?: string; x?: string[]; n?: string; c?: string }>;
    /** Níveis de treinamento quando a versão foi salva (só versões com nível). */
    tr?: TrainingTiersConfig;
  };
  type PriceChange = { id: string; name: string; kind: 'hours' | 'skill' | 'exclusions' | 'removed' | 'orphaned'; from?: string; to?: string };

  const packageById = useMemo<Record<string, any>>(() => {
    const map: Record<string, any> = {};
    allPackages.forEach((p: any) => { map[String(p.id)] = p; });
    return map;
  }, [allPackages]);
  /** Itens ativos na biblioteca mas sem categoria ativa no Admin. */
  const orphanById = useMemo<Record<string, any>>(() => {
    const map: Record<string, any> = {};
    (orphanPackages || []).forEach((p: any) => { map[String(p.id)] = p; });
    return map;
  }, [orphanPackages]);

  const currentDrnPct = getVariableNumber(variables, [VARIABLE_KEYS.drn], 15);

  const currentPriceOf = useCallback((pkg: any) => ({
    hours: Number(pkg?.hours) || 0,
    skill: String(pkg?.skillName || pkg?.skill || ''),
    excluded: parseIdList(pkg?.excludedFromVariables),
  }), []);

  // ---------------------------------------------------------------------------
  // Níveis de treinamento (Handover, Enablement, Ownership) — lib/training-tiers.ts.
  // Com nível na versão, os itens da categoria de treinamento usam a hora do
  // nível; sem nível (versão anterior), a da biblioteca, como sempre foi.
  // ---------------------------------------------------------------------------
  const currentTrainingTiers = useMemo<TrainingTiersConfig>(
    () => trainingTiers || resolveCatalogTrainingTiers({ categories, categoryRecords, packagesByCategory }),
    [trainingTiers, categories, categoryRecords, packagesByCategory],
  );
  const trainingCategorySet = useMemo(
    () => new Set(trainingCategoriesOf({ categories, categoryRecords, packagesByCategory })),
    [categories, categoryRecords, packagesByCategory],
  );
  const trainingTier = trainingTierOf(formData);
  const isTrainingPackage = useCallback(
    (pkg: any) => trainingCategorySet.has(packageRootCategoryById[String(pkg?.id)]),
    [trainingCategorySet, packageRootCategoryById],
  );

  /** Diferenças entre o retrato salvo e a biblioteca atual (só itens com quantidade). */
  const computePriceChanges = (snapshot: PriceSnapshot | null, data: any) => {
    const changes: PriceChange[] = [];
    if (!snapshot) return { changes, drn: null as null | { from: number; to: number } };
    const tier = trainingTierOf(data);
    const savedTiers = (snapshot.tr ? normalizeTrainingTiers(snapshot.tr) : null) || currentTrainingTiers;
    if (tier === 'handover' && snapshot.tr) {
      TRAINING_AUDIENCES.forEach((audience) => {
        const from = Number(savedTiers.handover[audience]) || 0;
        const to = Number(currentTrainingTiers.handover[audience]) || 0;
        if (Math.abs(from - to) > 1e-9) changes.push({ id: handoverLineId(audience), name: handoverLabel(audience, language), kind: 'hours', from: String(from), to: String(to) });
      });
    }
    Object.entries(snapshot.items || {}).forEach(([id, snap]) => {
      const qty = parseFloat(data?.[`item_${id}_qty`] || 0) || 0;
      if (qty <= 0) return;
      const pkg = packageById[id];
      const name = pkg ? packageName(pkg, language) : String(snap.n || `#${id}`);
      // Item de treinamento numa versão com nível: compara a hora do nível.
      if (pkg && tier && isTrainingPackage(pkg)) {
        if (tier === 'handover') return;
        const from = tierHoursOf(savedTiers, id, tier);
        const to = tierHoursOf(currentTrainingTiers, id, tier);
        if (from !== null && to !== null && Math.abs(from - to) > 1e-9) changes.push({ id, name, kind: 'hours', from: String(from), to: String(to) });
        if (from !== null && to === null) changes.push({ id, name, kind: 'removed' });
        return;
      }
      if (!pkg) {
        // Saiu do framework: ou foi removido da biblioteca, ou a categoria
        // dele foi desativada no Admin.
        changes.push({ id, name, kind: orphanById[id] ? 'orphaned' : 'removed' });
        return;
      }
      const cur = currentPriceOf(pkg);
      if (Math.abs((Number(snap.h) || 0) - cur.hours) > 1e-9) {
        changes.push({ id, name, kind: 'hours', from: String(Number(snap.h) || 0), to: String(cur.hours) });
      }
      if (snap.s !== undefined && String(snap.s || '') !== cur.skill) {
        changes.push({ id, name, kind: 'skill', from: snap.s || '—', to: cur.skill || '—' });
      }
      if (snap.x !== undefined && [...(snap.x || [])].map(String).sort().join('|') !== [...cur.excluded].sort().join('|')) {
        changes.push({ id, name, kind: 'exclusions' });
      }
    });
    const drn = snapshot.drnPct !== undefined && Math.abs(Number(snapshot.drnPct) - currentDrnPct) > 1e-9
      ? { from: Number(snapshot.drnPct), to: currentDrnPct }
      : null;
    return { changes, drn };
  };

  const [priceSnapshot, setPriceSnapshot] = useState<PriceSnapshot | null>(() => {
    const raw = initialParsedData?.__priceSnapshot;
    const parsed = typeof raw === 'string' ? safeJsonParse<any>(raw, null) : raw;
    return parsed && typeof parsed === 'object' && parsed.items ? parsed : null;
  });

  /**
   * Valores usados no cálculo: os ORIGINAIS da versão (padrão ao abrir uma
   * versão cujos itens mudaram desde que foi salva) ou os ATUAIS da biblioteca.
   */
  const [priceMode, setPriceMode] = useState<'original' | 'current'>(() => {
    const { changes, drn } = computePriceChanges(priceSnapshot, initialParsedData);
    return changes.length || drn ? 'original' : 'current';
  });

  const priceChanges = useMemo(
    () => computePriceChanges(priceSnapshot, formData),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [priceSnapshot, formData, packageById, orphanById, language, currentPriceOf, currentDrnPct],
  );
  const hasPriceChanges = priceChanges.changes.length > 0 || Boolean(priceChanges.drn);

  /** Valores do item sem o nível de treinamento (vão para o retrato da versão). */
  const basePriceOf = useCallback((pkg: any) => {
    const cur = currentPriceOf(pkg);
    if (priceMode !== 'original' || !priceSnapshot) return cur;
    const snap = priceSnapshot.items?.[String(pkg?.id)];
    if (!snap) return cur;
    return {
      hours: Number(snap.h) || 0,
      skill: snap.s !== undefined ? String(snap.s || '') : cur.skill,
      excluded: snap.x !== undefined ? (snap.x || []).map(String) : cur.excluded,
    };
  }, [priceMode, priceSnapshot, currentPriceOf]);

  /** Níveis que valem agora: os do retrato (valores originais) ou os atuais. */
  const effectiveTrainingTiers = useMemo<TrainingTiersConfig>(
    () => (priceMode === 'original' && priceSnapshot?.tr ? normalizeTrainingTiers(priceSnapshot.tr) : null) || currentTrainingTiers,
    [priceMode, priceSnapshot, currentTrainingTiers],
  );

  /** Valores que o cálculo usa: item de treinamento com nível leva a hora do nível. */
  const priceOf = useCallback((pkg: any) => {
    const base = basePriceOf(pkg);
    if (trainingTier && isTrainingPackage(pkg)) {
      return { ...base, hours: tierHoursOf(effectiveTrainingTiers, pkg?.id, trainingTier) ?? 0 };
    }
    return base;
  }, [basePriceOf, trainingTier, isTrainingPackage, effectiveTrainingTiers]);

  const effectiveDrnPct = priceMode === 'original' && priceSnapshot?.drnPct !== undefined
    ? Number(priceSnapshot.drnPct)
    : currentDrnPct;

  // ---------------------------------------------------------------------------
  // Visibilidade: o que não aparece na tela NUNCA conta hora.
  // ---------------------------------------------------------------------------
  const hiddenSet = useMemo(() => new Set(hiddenItems.map(Number)), [hiddenItems]);

  /** Módulo existe no Admin, passa no plano e está marcado neste projeto. */
  const isCategoryActive = useCallback(
    (cat: string) => Boolean(cat) && categories.includes(cat) && isCategoryOnPlan(cat) && formData[`check_area_${cat}`] === 'on',
    [categories, isCategoryOnPlan, formData],
  );

  /** Item aparece na tela? (plano, oculto e dependência atendida). */
  const isPackageVisible = useCallback((pkg: any): boolean => {
    const visit = (p: any, depth: number): boolean => {
      if (!p || depth > 20) return false;
      if (!isAvailable(p)) return false;
      if (hiddenSet.has(Number(p.id))) return false;
      // Nível de treinamento: item sem hora no nível (ou o Handover) não aparece.
      if (trainingTier && isTrainingPackage(p) && isHiddenByTier(effectiveTrainingTiers, p.id, trainingTier)) return false;
      if (p.dependsOnItemId) {
        const dep = packageById[String(p.dependsOnItemId)];
        if (!dep) return false;
        const depQty = parseFloat(formData[`item_${dep.id}_qty`] || 0) || 0;
        if (depQty <= 0) return false;
        if (!isCategoryActive(packageRootCategoryById[String(dep.id)])) return false;
        if (!visit(dep, depth + 1)) return false;
      }
      return true;
    };
    return visit(pkg, 0);
  }, [isAvailable, hiddenSet, packageById, formData, isCategoryActive, packageRootCategoryById, trainingTier, isTrainingPackage, effectiveTrainingTiers]);

  const phaseOf = useCallback(
    (cat: string) => normalizePhase(categoryRecords?.[cat]?.implementationPhase),
    [categoryRecords],
  );
  const marketplaceActive = isCategoryActive(MARKETPLACE_CATEGORY);

  // Calculation Engine
  /**
   * Linhas que contam hora: itens visíveis com quantidade (override aplicado),
   * pacotes personalizados de módulos ativos e apps de Marketplace (só com o
   * módulo Marketplace ativo). Tudo o mais (resumo, detalhamento, exportação e
   * prompt) sai destas linhas.
   */
  const calcLines = useMemo<CalcLine[]>(() => {
    const out: CalcLine[] = [];
    categories.forEach((cat: string) => {
      if (!isCategoryActive(cat)) return;
      (packagesByCategory[cat] || []).forEach((pkg: any) => {
        const qty = parseFloat(formData[`item_${pkg.id}_qty`] || 0) || 0;
        if (qty <= 0) return;
        if (!isPackageVisible(pkg)) return;
        const price = priceOf(pkg);
        let hours = qty * price.hours;
        if (formData[`item_override_check_${pkg.id}`] === 'on') {
          const overrideVal = parseFloat(formData[`item_override_val_${pkg.id}`]);
          if (!isNaN(overrideVal)) hours = overrideVal;
        }
        out.push({
          key: `pkg:${pkg.id}`,
          kind: 'package',
          packageId: Number(pkg.id),
          category: cat,
          subcategory: subcategoryOf(pkg),
          label: String(pkg.name || ''),
          quantity: qty,
          unitHours: price.hours,
          hours,
          skill: price.skill,
          phase: phaseOf(cat),
          excluded: price.excluded,
        });
      });
    });

    customPackages.forEach((pkg: any, idx: number) => {
      if (!isCategoryActive(pkg.category)) return;
      const qty = parseFloat(pkg.qty || 0) || 0;
      const unit = parseFloat(pkg.hours || 0) || 0;
      let hours = qty * unit;
      if (pkg.overrideCheck) {
        const val = parseFloat(pkg.overrideVal);
        if (!isNaN(val)) hours = val;
      }
      out.push({
        key: `custom:${idx}`,
        kind: 'custom',
        customIndex: idx,
        category: pkg.category,
        subcategory: CUSTOM_SUBCATEGORY,
        label: String(pkg.name || ''),
        quantity: qty,
        unitHours: unit,
        hours,
        skill: String(pkg.skill || SKILL_IMPL),
        phase: phaseOf(pkg.category),
        excluded: [],
      });
    });

    if (marketplaceActive) {
      marketplaceApps.forEach((app: any, idx: number) => {
        out.push({
          key: `marketplace:${idx}`,
          kind: 'marketplace',
          category: MARKETPLACE_CATEGORY,
          subcategory: MARKETPLACE_SUBCATEGORY,
          label: String(app?.name || '').trim(),
          quantity: 1,
          unitHours: MARKETPLACE_APP_HOURS,
          hours: MARKETPLACE_APP_HOURS,
          skill: SKILL_IMPL,
          phase: phaseOf(MARKETPLACE_CATEGORY),
          excluded: [],
        });
      });
    }

    // Nível Handover: as duas linhas fixas (admin e agente) no lugar dos itens.
    out.push(...handoverCalcLines(
      { categories, categoryRecords, packagesByCategory } as any,
      formData,
      effectiveTrainingTiers,
      { trainingTier, isCategoryActive, phaseOf },
    ));

    // Valores ORIGINAIS: itens que só existem no retrato da versão (removidos
    // da biblioteca, ou sem categoria ativa) contam com os valores salvos, para
    // a versão fechar com o total com que foi salva. Ficam listados no aviso de
    // preços (são as únicas linhas sem lugar na tabela de itens).
    if (priceMode === 'original' && priceSnapshot) {
      Object.entries(priceSnapshot.items || {}).forEach(([id, snap]) => {
        if (packageById[id]) return;
        const qty = parseFloat(formData[`item_${id}_qty`] || 0) || 0;
        if (qty <= 0) return;
        if (trainingTier && snap.c && trainingCategorySet.has(snap.c)) return;
        let hours = qty * (Number(snap.h) || 0);
        if (formData[`item_override_check_${id}`] === 'on') {
          const overrideVal = parseFloat(formData[`item_override_val_${id}`]);
          if (!isNaN(overrideVal)) hours = overrideVal;
        }
        const category = snap.c && categories.includes(snap.c) ? snap.c : REMOVED_CATEGORY;
        out.push({
          key: `snapshot:${id}`,
          kind: 'package',
          packageId: Number(id),
          category,
          subcategory: ROOT_SUBCATEGORY,
          label: String(snap.n || `#${id}`),
          quantity: qty,
          unitHours: Number(snap.h) || 0,
          hours,
          skill: String(snap.s || ''),
          phase: category === REMOVED_CATEGORY ? 'SETUP' : phaseOf(category),
          excluded: (snap.x || []).map(String),
        });
      });
    }
    return out;
  }, [categories, isCategoryActive, packagesByCategory, formData, isPackageVisible, priceOf, phaseOf, customPackages, marketplaceActive, marketplaceApps, priceMode, priceSnapshot, packageById, categoryRecords, effectiveTrainingTiers, trainingTier, trainingCategorySet]);

  /** Linhas que só existem no retrato da versão (contam apenas com valores originais). */
  const snapshotOnlyLines = useMemo(() => calcLines.filter((l) => l.key.startsWith('snapshot:')), [calcLines]);

  const totals = useMemo(() => {
    const defOf = (key: string) => (variables || []).find((v: any) => v.key === key) || null;
    return computeFrameworkTotals({
      lines: calcLines,
      percents,
      drnPct: effectiveDrnPct,
      overrides,
      variableDefs: {
        discovery: defOf(VARIABLE_KEYS.discovery),
        validation: defOf(VARIABLE_KEYS.validation),
        gp: defOf(VARIABLE_KEYS.gp),
      },
      bufferPct,
    });
  }, [calcLines, percents, effectiveDrnPct, overrides, variables, bufferPct]);

  /** Skills além das cinco padrão (cadastradas no Admin, ou item sem skill). */
  const extraSkills = useMemo(
    () => Object.keys(totals.skillTotals).filter((s) => !CORE_SKILLS.includes(s) && totals.skillTotals[s] > 0),
    [totals.skillTotals],
  );

  /** Itens ocultos (para este usuário) que têm horas neste projeto. */
  const hiddenWithHours = useMemo(
    () => hiddenItems.filter((id) => itemHasHours(id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hiddenItems, formData],
  );

  /** Itens com horas neste projeto que não estão em nenhuma categoria ativa do Admin. */
  const orphansWithHours = useMemo(
    () => {
      // Os que estão contando pelos valores originais já aparecem no aviso de preços.
      const countedFromSnapshot = new Set(snapshotOnlyLines.map((l) => String(l.packageId)));
      return (orphanPackages || []).filter((p: any) => itemHasHours(Number(p.id)) && !countedFromSnapshot.has(String(p.id)));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [orphanPackages, formData, snapshotOnlyLines],
  );

  /**
   * Pacotes personalizados com horas em módulos que não existem mais como
   * categoria raiz no Admin (desativados ou transformados em subcategoria):
   * não aparecem na tela, então não contam — e o aviso diz isso.
   */
  const customOrphansWithHours = useMemo(
    () => customPackages.filter((pkg: any) => {
      if (categories.includes(pkg.category)) return false;
      const total = pkg.overrideCheck ? parseFloat(pkg.overrideVal) : (parseFloat(pkg.qty) || 0) * (parseFloat(pkg.hours) || 0);
      return (Number(total) || 0) > 0;
    }),
    [customPackages, categories],
  );

  /**
   * Detalhamento por categoria e, dentro dela, por subcategoria.
   * Sai das mesmas linhas do resumo, então reflete exatamente o que está sendo
   * contado; as parcelas de Discovery, Validação, GP e DRN são os valores já
   * calculados, repartidos na proporção das horas elegíveis de cada linha.
   */
  const categoryBreakdown = useMemo(() => {
    type Elig = Record<ShareKey, number>;
    type Bucket = {
      total: number;
      elig: Elig;
      subs: Map<string, { hours: number; elig: Elig }>;
    };
    const VAR_KEYS: ShareKey[] = ['discovery', 'validation', 'gp', 'drn'];
    const zero = (): Elig => ({ discovery: 0, validation: 0, gp: 0, drn: 0 });
    const byCategory = new Map<string, Bucket>();

    totals.lines.forEach((line) => {
      const hours = Number(line.hours) || 0;
      if (!hours) return;
      const elig = lineEligibility(line, totals);
      if (!byCategory.has(line.category)) {
        byCategory.set(line.category, { total: 0, elig: zero(), subs: new Map() });
      }
      const entry = byCategory.get(line.category)!;
      entry.total += hours;
      if (!entry.subs.has(line.subcategory)) entry.subs.set(line.subcategory, { hours: 0, elig: zero() });
      const subEntry = entry.subs.get(line.subcategory)!;
      subEntry.hours += hours;
      VAR_KEYS.forEach((key) => {
        if (!elig[key]) return;
        entry.elig[key] += hours;
        subEntry.elig[key] += hours;
      });
    });

    const varTotals: Record<ShareKey, number> = {
      discovery: Number(totals.discVal) || 0,
      validation: Number(totals.validVal) || 0,
      gp: Number(totals.gpVal) || 0,
      drn: Number(totals.drnVal) || 0,
    };

    const eligibleGrand = zero();
    byCategory.forEach((entry) => {
      VAR_KEYS.forEach((key) => { eligibleGrand[key] += entry.elig[key]; });
    });

    const share = (eligible: number, key: ShareKey) => {
      const denominator = eligibleGrand[key];
      if (!denominator) return 0;
      return varTotals[key] * (eligible / denominator);
    };
    const contribOf = (elig: Elig): Record<ShareKey, number> => ({
      discovery: share(elig.discovery, 'discovery'),
      validation: share(elig.validation, 'validation'),
      gp: share(elig.gp, 'gp'),
      drn: share(elig.drn, 'drn'),
    });
    const sumOf = (c: Record<ShareKey, number>) => VAR_KEYS.reduce((acc, key) => acc + c[key], 0);

    const unsortedRows = Array.from(byCategory.entries())
      .map(([cat, entry]) => {
        const contrib = contribOf(entry.elig);
        return {
          cat,
          total: entry.total,
          contrib,
          totalWithVariables: entry.total + sumOf(contrib),
          subs: Array.from(entry.subs.entries())
            .map(([sub, subEntry]) => {
              const subContrib = contribOf(subEntry.elig);
              return {
                sub,
                hours: subEntry.hours,
                contrib: subContrib,
                hoursWithVariables: subEntry.hours + sumOf(subContrib),
              };
            })
            .sort((a, b) => b.hours - a.hours),
        };
      });
    // Ordem fixa: Workshop, Solution Design, demais (maior → menor), Treinamento, Go-Live.
    const rows = sortBreakdownRows(unsortedRows, phaseOf, catLabelOf);

    const grand = rows.reduce((acc, r) => acc + r.total, 0);
    const grandWithVariables = rows.reduce((acc, r) => acc + r.totalWithVariables, 0);

    return { rows, grand, grandWithVariables, varTotals };
  }, [totals, phaseOf, catLabelOf]);

  /** Total do detalhamento conforme o toggle das horas proporcionais. */
  const breakdownGrand = breakdownWithVariables
    ? categoryBreakdown.grandWithVariables
    : categoryBreakdown.grand;

  /** Distribuição de uma linha entre as fases: uma fase, todas ou dividida por quantidade. */
  const lineDeliveryPhase = useCallback(
    (line: CalcLine) => deliveryPhaseAssignmentOfLine(line, { data: formData, customPackages, marketplaceApps, phaseCount }),
    [formData, customPackages, marketplaceApps, phaseCount],
  );
  /**
   * Detalhamento por categoria por fase (só com 2+ fases). Discovery,
   * Validação, GP e DRN seguem a regra do detalhamento por categoria: cada
   * linha leva a parcela proporcional às suas horas elegíveis, então a soma
   * das fases fecha com o total de cada categoria e com o total geral.
   */
  const phaseBreakdown = useMemo(
    () => (isPhased ? phaseBreakdownOf(totals, lineDeliveryPhase, phaseCount, catLabelOf) : null),
    [isPhased, totals, lineDeliveryPhase, phaseCount, catLabelOf],
  );
  /** Aba do detalhamento por fase: 0 = todas as fases; N = só a Fase N. */
  const [phaseView, setPhaseView] = useState(0);
  const selectedPhaseBucket = phaseBreakdown?.phases.find((p) => p.phase === phaseView) || null;
  /** Valor de fase gravado de um item da biblioteca (vazio = Fase 1). */
  const itemPhaseOf = (id: number | string) => formData[itemPhaseKey(id)];
  /** Fase 1 não é gravada: item sem fase já vale Fase 1. */
  const setItemPhase = (id: number | string, stored: string) => setFormValue(itemPhaseKey(id), stored);
  /** Chave do seletor: "1"…"N", "all" ou "split". */
  const phaseChoiceOf = (a: PhaseAssignment) => (a.kind === 'single' ? String(a.phase) : a.kind);
  const fmtQty = (n: number) => String(Math.round(n * 100) / 100).replace('.', language === 'en' ? '.' : ',');
  /** Texto curto da distribuição ("Fase 2", "Todas", "F1: 3 · F2: 2"). */
  const describePhase = (a: PhaseAssignment) => describePhaseAssignment(a, {
    phase: (n) => t('editor.phaseLabel', { n }),
    all: t('editor.phaseSplitShort'),
    part: (n, qty) => `${t('editor.phaseShort', { n })}: ${qty.replace('.', language === 'en' ? '.' : ',')}`,
  });
  /**
   * Fase de uma linha: Fase 1…N, "Todas as fases" (horas divididas em partes
   * iguais) ou, para itens com quantidade, "Dividir por fase" (a quantidade
   * de cada fase; as horas seguem a proporção). `quantity` ausente = sem a
   * opção de dividir.
   */
  const renderPhaseSelect = (raw: unknown, onChange: (stored: string) => void, quantity?: number) => {
    const a = parsePhaseAssignment(raw, phaseCount);
    const qty = Number(quantity) || 0;
    const splitSum = splitQuantityOf(a);
    return (
      <div className="inline-flex flex-col items-center gap-1.5">
        <select disabled={readOnly}
          value={phaseChoiceOf(a)}
          onChange={(e) => {
            const v = e.target.value;
            if (v === PHASE_ALL) onChange(PHASE_ALL);
            else if (v === 'split') onChange(encodePhaseAssignment(defaultSplit(qty, phaseCount)));
            else onChange(encodePhaseAssignment({ kind: 'single', phase: Number(v) || 1 }));
          }}
          aria-label={t('editor.phaseSelectAria')}
          className="bg-white dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-300 rounded-lg px-2 py-1.5 text-caption font-medium focus:ring-2 focus:ring-brand-primary outline-none"
        >
          {Array.from({ length: phaseCount }, (_, i) => i + 1).map((n) => (
            <option key={n} value={String(n)}>{t('editor.phaseLabel', { n })}</option>
          ))}
          <option value={PHASE_ALL}>{t('editor.phaseAllOption')}</option>
          {(quantity !== undefined || a.kind === 'split') && <option value="split">{t('editor.phaseSplitOption')}</option>}
        </select>
        {a.kind === 'split' && (
          <div className="flex flex-col items-end gap-1">
            {a.parts.map((part) => (
              <label key={part.phase} className="flex items-center gap-1.5 text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)]">
                <span>{t('editor.phaseShort', { n: part.phase })}</span>
                <input disabled={readOnly}
                  type="number"
                  min={0}
                  step="any"
                  value={part.qty}
                  onChange={(e) => {
                    const next = Math.max(0, parseFloat(e.target.value) || 0);
                    onChange(encodePhaseAssignment({
                      kind: 'split',
                      parts: a.parts.map((p) => (p.phase === part.phase ? { ...p, qty: next } : p)),
                    }));
                  }}
                  aria-label={t('editor.phaseSplitQtyAria', { n: part.phase })}
                  className="w-14 bg-white dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-300 rounded-md px-1.5 py-0.5 text-caption text-center focus:ring-2 focus:ring-brand-primary outline-none"
                />
              </label>
            ))}
            {quantity !== undefined && Math.abs(splitSum - qty) > 1e-9 && (
              <span className="text-caption font-medium text-amber-600 dark:text-amber-300" title={t('editor.phaseSplitMismatchHint')}>
                {t('editor.phaseSplitMismatch', { sum: fmtQty(splitSum), qty: fmtQty(qty) })}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  /**
   * Fase em lote: itens da biblioteca do módulo (ou só de uma subcategoria) e,
   * no módulo inteiro, também os personalizados e os apps de Marketplace.
   * Vale para todos os itens do grupo, com ou sem quantidade, para que um
   * item preenchido depois já entre na fase escolhida.
   */
  const phaseGroupPackages = (cat: string, subcategory: string | null) =>
    ((packagesByCategory[cat] || []) as any[]).filter((p) => subcategory === null || subcategoryOf(p) === subcategory);
  /** Escolha comum do grupo ("1"…"N" ou "all"), ou "" quando há itens diferentes ou divididos. */
  const groupPhaseOf = (cat: string, subcategory: string | null): string => {
    const choiceOf = (raw: unknown) => phaseChoiceOf(parsePhaseAssignment(raw, phaseCount));
    const choices = new Set<string>(phaseGroupPackages(cat, subcategory).map((p) => choiceOf(itemPhaseOf(p.id))));
    if (subcategory === null) {
      customPackages.filter((cp) => cp.category === cat).forEach((cp) => choices.add(choiceOf(cp.phase)));
      if (cat === MARKETPLACE_CATEGORY) marketplaceApps.forEach((app) => choices.add(choiceOf(app.phase)));
    }
    if (choices.size === 0) return '1';
    const only = Array.from(choices)[0];
    return choices.size === 1 && only !== 'split' ? only : '';
  };
  /** `stored`: valor a gravar em todos ("" = Fase 1, "2", "all"). */
  const applyGroupPhase = (cat: string, subcategory: string | null, stored: string) => {
    const pkgs = phaseGroupPackages(cat, subcategory);
    const customs = subcategory === null ? customPackages.filter((cp) => cp.category === cat) : [];
    setFormData((prev: any) => {
      const next = { ...prev };
      pkgs.forEach((p) => {
        if (stored) next[itemPhaseKey(p.id)] = stored;
        else delete next[itemPhaseKey(p.id)];
      });
      customs.forEach((cp) => { next[formKeyForField(cp.category, cp.index, 'phase')] = stored; });
      if (subcategory === null && trainingCategorySet.has(cat)) {
        TRAINING_AUDIENCES.forEach((audience) => {
          if (stored) next[itemPhaseKey(handoverLineId(audience))] = stored;
          else delete next[itemPhaseKey(handoverLineId(audience))];
        });
      }
      return next;
    });
    if (customs.length) {
      setCustomPackages((prev) => prev.map((cp) => (cp.category === cat ? { ...cp, phase: stored } : cp)));
    }
    if (subcategory === null && cat === MARKETPLACE_CATEGORY && marketplaceApps.length) {
      setMarketplaceApps((prev) => prev.map((app) => ({ ...app, phase: stored })));
    }
  };
  /**
   * Nível de treinamento da versão (seletor no cabeçalho da categoria de
   * treinamento). Trocar leva o que estava escolhido para o item do mesmo
   * módulo e público no novo nível (ver carryTierSelection).
   */
  const setTrainingTier = (tier: TrainingTier) => {
    setFormData((prev: any) => {
      const from = trainingTierOf(prev);
      if (from === tier) return prev;
      return { ...prev, ...carryTierSelection(effectiveTrainingTiers, prev, from, tier), [TRAINING_TIER_KEY]: tier };
    });
  };
  const renderTrainingTierSelect = (compact = false) => (
    <span
      className="inline-flex items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {!compact && (
        <span className="hidden md:inline text-caption font-medium text-brand-dark whitespace-nowrap">{t('editor.trainingTierLabel')}</span>
      )}
      <select disabled={readOnly}
        value={trainingTier || ''}
        onChange={(e) => { const next = normalizeTrainingTier(e.target.value); if (next) setTrainingTier(next); }}
        aria-label={t('editor.trainingTierAria')}
        title={t('editor.trainingTierAria')}
        className="bg-white dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-lg px-2 py-1 text-caption font-medium focus:ring-2 focus:ring-brand-primary outline-none"
      >
        {!trainingTier && <option value="" disabled>{t('editor.trainingTierLegacy')}</option>}
        {TRAINING_TIERS.map((tier) => (
          <option key={tier} value={tier}>{t(`trainingTiers.tier_${tier}`)}</option>
        ))}
      </select>
    </span>
  );

  /** Linhas fixas do Handover na tabela da categoria de treinamento. */
  const renderHandoverRows = () => TRAINING_AUDIENCES.map((audience: TrainingAudience) => {
    const lineId = handoverLineId(audience);
    const line = totals.lines.find((l) => l.key === `training:${lineId}`);
    const info = handoverHours(effectiveTrainingTiers, formData, audience);
    const checkKey = handoverOverrideCheckKey(audience);
    const valKey = handoverOverrideValKey(audience);
    const manualOn = formData[checkKey] === 'on';
    const rowTotal = Number(line?.hours) || 0;
    return (
      <tr key={`handover_${audience}`} className="hover:bg-slate-50/20 dark:hover:bg-[color:var(--bg-input)] transition-colors">
        <td className="py-4 pr-4">
          <div className="font-medium text-brand-dark dark:text-[color:var(--text-main)] text-label mb-0.5 tracking-tight">{handoverLabel(audience, language)}</div>
          <span className={`text-caption bg-slate-100 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-muted)] text-slate-500 px-2 ${ultraCompact ? 'py-0.5' : 'py-1'} rounded-lg font-medium`}>{line?.skill || SKILL_IMPL}</span>
        </td>
        <td className="py-4 text-center text-label font-medium text-slate-400 dark:text-[color:var(--text-main)]">
          <div>{info.standard}</div>
          {!ultraCompact && (
            <div className="text-caption font-bold text-slate-300 dark:text-[color:var(--text-muted)] tracking-normal normal-case mt-0.5">{formatHoursMinutes(info.standard)}</div>
          )}
        </td>
        <td className="py-4 px-4 text-center text-label font-medium text-slate-400 dark:text-[color:var(--text-muted)]">1</td>
        {isPhased && (
          <td className="py-4 px-2 text-center">
            {renderPhaseSelect(itemPhaseOf(lineId), (stored) => setItemPhase(lineId, stored))}
          </td>
        )}
        {!ultraCompact && <td className="py-4" />}
        <td className="py-4 text-right">
          <div className="flex items-center justify-end space-x-2">
            <label className="flex items-center cursor-pointer group/toggle" title={t('editor.manualAdjustment')}>
              <input disabled={readOnly} type="checkbox" name={checkKey} checked={manualOn} onChange={handleInputChange} className="sr-only" />
              <div className={`w-6 h-3 rounded-full relative shadow-inner transition-all ${manualOn ? 'bg-brand-secondary dark:bg-[color:var(--secondary)]' : 'bg-slate-100 dark:bg-[color:var(--bg-input)] dark:border dark:border-[color:var(--border-main)]'}`}>
                <div className={`absolute top-[1px] left-[1px] bg-white dark:bg-[color:var(--bg-card)] rounded-full h-2.5 w-2.5 transition-all ${manualOn ? 'translate-x-3' : ''}`} />
              </div>
              {!ultraCompact && <span className="ml-1.5 text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] group-hover/toggle:text-brand-secondary dark:group-hover/toggle:text-[color:var(--secondary)] transition-colors">{t('common.manual')}</span>}
            </label>
            {manualOn && (
              <NumericInput disabled={readOnly}
                mode="decimal"
                name={valKey}
                value={formData[valKey] || ''}
                onValueChange={(v) => setFormValue(valKey, v)}
                placeholder={String(info.standard)}
                className="w-16 bg-slate-100 dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-lg px-2 py-1 text-label font-medium text-right focus:ring-2 focus:ring-brand-secondary outline-none"
              />
            )}
          </div>
        </td>
        <td className="py-4 text-right font-medium text-brand-dark dark:text-[color:var(--text-main)] text-label">
          <div>{rowTotal.toFixed(1)}</div>
          {!ultraCompact && (
            <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] tracking-normal normal-case mt-0.5">{formatHoursMinutes(rowTotal)}</div>
          )}
        </td>
      </tr>
    );
  });

  /** Seletor "Fase de todos" dos cabeçalhos de módulo e de subcategoria. */
  const renderGroupPhaseSelect = (cat: string, subcategory: string | null, compact = false) => {
    const current = groupPhaseOf(cat, subcategory);
    return (
      <span
        className="inline-flex items-center gap-1.5"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {!compact && (
          <span className="hidden md:inline text-caption font-medium text-brand-dark whitespace-nowrap">{t('editor.phaseBulkLabel')}</span>
        )}
        <select disabled={readOnly}
          value={current}
          onChange={(e) => {
            const v = e.target.value;
            if (v === PHASE_ALL) applyGroupPhase(cat, subcategory, PHASE_ALL);
            else if (Number(v) >= 1) applyGroupPhase(cat, subcategory, encodePhaseAssignment({ kind: 'single', phase: Number(v) }));
          }}
          aria-label={subcategory === null ? t('editor.phaseBulkModuleAria') : t('editor.phaseBulkSubAria')}
          title={subcategory === null ? t('editor.phaseBulkModuleAria') : t('editor.phaseBulkSubAria')}
          className="bg-white dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-lg px-2 py-1 text-caption font-medium focus:ring-2 focus:ring-brand-primary outline-none"
        >
          {current === '' && <option value="" disabled>{t('editor.phaseMixed')}</option>}
          {Array.from({ length: phaseCount }, (_, i) => i + 1).map((n) => (
            <option key={n} value={String(n)}>{t('editor.phaseLabel', { n })}</option>
          ))}
          <option value={PHASE_ALL}>{t('editor.phaseAllOption')}</option>
        </select>
      </span>
    );
  };

  /**
   * Módulos do resumo lateral: os que têm horas (do maior para o menor) e, em
   * seguida, os selecionados ainda sem horas — todos clicáveis, para navegar
   * direto ao cabeçalho do módulo na página.
   */
  const liveSummaryModules = (() => {
    const withHours = categoryBreakdown.rows.map((row) => ({
      cat: row.cat,
      value: breakdownWithVariables ? row.totalWithVariables : row.total,
    }));
    const listed = new Set(withHours.map((r) => r.cat));
    const withoutHours = visibleCategories
      .filter((cat: string) => formData[`check_area_${cat}`] === 'on' && !listed.has(cat))
      .map((cat: string) => ({ cat, value: 0 }));
    return [...withHours, ...withoutHours];
  })();

  /**
   * AI Agents na estimativa (módulo selecionado ou com horas) exige o serviço
   * gerenciado na proposta: o alerta acima do Resumo de Horas aparece sempre.
   */
  const temAiAgents = liveSummaryModules.some(
    (m) => /ai\s*agents?/i.test(String(m.cat)) || /ai\s*agents?/i.test(catLabelOf(m.cat)),
  );

  /** Rola até o cabeçalho do módulo (expandindo-o, se estiver recolhido). */
  const jumpToCategory = (cat: string) => {
    if (cat === REMOVED_CATEGORY) return;
    setShowHiddenTab(false);
    setCollapsedSections((prev) => ({ ...prev, [cat]: false }));
    requestAnimationFrame(() => {
      document.getElementById(`cat_section_${domSafeId(cat)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  /**
   * Grade de colunas do detalhamento, compartilhada por cabeçalho, linhas de
   * categoria, linhas de subcategoria e rodapé — é isso que faz os números
   * ficarem ALINHADOS em coluna em vez de amontoados à direita.
   *
   * A coluna 2 (participação) é elástica e absorve a sobra de largura, que
   * antes ficava simplesmente vazia. Com o toggle ligado entram três colunas
   * de largura fixa para as parcelas; desligado, a linha respira.
   *
   * Classes ESCRITAS POR EXTENSO de propósito: o Tailwind varre o código-fonte
   * em busca de nomes de classe literais, então uma string montada por
   * concatenação não geraria CSS nenhum.
   */
  const breakdownGridClass = breakdownWithVariables
    ? 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_4.5rem_4.5rem_4.5rem_4.5rem_4.5rem_6rem]'
    : 'md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_6rem]';

  /* ------------------------------------------------------------------------ */
  /*        EXPORTAÇÃO DO ESCOPO COMO PROMPT PARA A SKILL scope-creator        */
  /* ------------------------------------------------------------------------ */

  /**
   * Entrada do prompt: montada por lib/scope-framework.ts a partir das MESMAS
   * linhas do resumo (`totals`), no idioma da interface. Canais, integrações,
   * módulos e flags saem dessas linhas — uma seção não contradiz outra.
   */
  const scopePromptInput = useMemo(() => {
    const defOf = (key: string) => (variables || []).find((v: any) => v.key === key) || null;
    return buildFrameworkScopeInput({
      locale: language,
      catalog: { categories, categoryRecords, packagesByCategory, trainingTiers: effectiveTrainingTiers },
      data: formData,
      totals,
      percents,
      overrides,
      gpDefault: getVariableNumber(variables, ['GP_STANDARD', 'GP_PERCENTAGE'], 25),
      variableDefs: {
        discovery: defOf(VARIABLE_KEYS.discovery),
        validation: defOf(VARIABLE_KEYS.validation),
        gp: defOf(VARIABLE_KEYS.gp),
      },
      customPackages,
      marketplaceApps,
      hiddenIds: hiddenItems.map(Number),
      planTier,
      sku: skuType,
      deploymentType,
      phaseCount,
      region: projectRegion || null,
      project: { id: Number(project?.id), name: projectName, ownerName: project?.owner?.name || null },
      version: currentVersion
        ? {
            id: Number(currentVersion.id),
            name: versionName || currentVersion.versionName || 'V1',
            description: versionDescription || null,
            createdAt: currentVersion.createdAt || null,
            technicalScopeLink: techLink,
            zohoLink,
          }
        : null,
      versions: (allVersions || []).map((v: any) => ({
        id: Number(v.id),
        name: String(v.versionName || ''),
        description: v.id === currentVersion?.id ? versionDescription : v.description,
        totalHours: Number(v.totalHours) || 0,
        createdAt: v.createdAt || null,
      })),
      baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
    });
  }, [
    language, categories, categoryRecords, packagesByCategory, formData, totals, percents, overrides,
    variables, customPackages, marketplaceApps, hiddenItems, planTier, skuType, deploymentType, phaseCount, projectRegion, effectiveTrainingTiers,
    project, projectName, currentVersion, versionName, versionDescription, techLink, zohoLink, allVersions,
  ]);

  const scopePrompt = useMemo(() => buildScopePrompt(scopePromptInput), [scopePromptInput]);

  const [scopePromptCopied, setScopePromptCopied] = useState(false);
  const [scopePromptLoading, setScopePromptLoading] = useState(false);

  const handleCopyScopePrompt = async () => {
    // O escopo exportado descreve a versão SALVA: com alterações pendentes, o
    // número e o rótulo da versão não bateriam com o que foi salvo.
    if (!currentVersion) {
      alert(t('editor.scopePromptNeedsSave'));
      return;
    }
    if (isDirty) {
      alert(t('editor.scopePromptNeedsSaveChanges'));
      return;
    }
    setScopePromptLoading(true);
    const zohoSection = await zohoSectionFor(zohoLink, language);
    setScopePromptLoading(false);
    const text = buildScopePrompt({ ...scopePromptInput, zohoSection });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (_) {}
      document.body.removeChild(ta);
    }
    setScopePromptCopied(true);
    setTimeout(() => setScopePromptCopied(false), 2500);
  };

  /* ------------------------------------------------------------------------ */
  /*                      ALTERAÇÕES NÃO SALVAS (guarda)                       */
  /* ------------------------------------------------------------------------ */

  /** Tudo o que o salvar grava, num texto comparável. */
  const serializedState = useMemo(() => JSON.stringify({
    formData, customPackages, marketplaceApps, percents, overrides,
    techLink, zohoLink, skuType, planTier, deploymentType, priceMode, phaseCount, projectRegion,
  }), [formData, customPackages, marketplaceApps, percents, overrides, techLink, zohoLink, skuType, planTier, deploymentType, priceMode, phaseCount, projectRegion]);
  const savedStateRef = useRef<string | null>(null);
  if (savedStateRef.current === null) savedStateRef.current = serializedState;
  const isDirty = serializedState !== savedStateRef.current;
  const { confirmLeave } = useUnsavedChangesGuard(isDirty && !isPending, t('common.unsavedChangesConfirm'));

  /** Trocar de versão pelo seletor: confirma antes de descartar alterações. */
  const goToVersion = (versionId: string) => {
    if (!versionId || String(versionId) === String(currentVersion?.id || '')) return;
    if (!confirmLeave()) return;
    savedStateRef.current = serializedState; // a guarda não pergunta de novo
    router.push(`/sc/project/${project.id}?version_id=${versionId}`);
  };

  /* ------------------------------------------------------------------------ */
  /*                    EXPORTAÇÃO (CSV, XLSX, PDF, PNG)                       */
  /* ------------------------------------------------------------------------ */

  const exportPreviewRef = useRef<HTMLDivElement>(null);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  // Clonar projeto (vira um projeto novo do usuário) e visibilidade (só dono/admin).
  const [isCloneProjectOpen, setIsCloneProjectOpen] = useState(false);
  const visibilityOptions = useVisibilityOptions();
  const [visibility, setVisibility] = useState(() => visibilityOf(project));
  const [isSavingVisibility, startSavingVisibility] = useTransition();
  const changeVisibility = (next: string) => {
    const previous = visibility;
    setVisibility(next as any);
    startSavingVisibility(async () => {
      try {
        await updateProjectVisibilityAction(project.id, next as any);
      } catch (e) {
        console.error(e);
        setVisibility(previous);
        alert(t('visibility.saveFailed'));
      }
    });
  };
  const currentVersionOrdinal = (() => {
    const i = allVersions.findIndex((v: any) => v.id === currentVersion?.id);
    return i >= 0 ? allVersions.length - i : allVersions.length || 1;
  })();
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);

  /** Linhas do resumo de horas, na mesma ordem e com os mesmos valores da tela. */
  const summaryLines = useMemo(() => {
    const out: ExportDocument['summary'] = [];
    const impl = totals.skillBreakdownBySkill[SKILL_IMPL] || {};
    const sd = totals.skillBreakdownBySkill[SKILL_SD] || {};
    out.push({ label: skillLabel(t, SKILL_IMPL), hours: totals.skillTotals[SKILL_IMPL] || 0, level: 0 });
    SKILL_BREAKDOWN_SUBITEMS[SKILL_IMPL].forEach((sub) => {
      if (sub.source === 'implantacao_discovery' && totals.discoveryMode !== 'implementation') {
        out.push({ label: subitemLabel(t, sub.key, sub.label), hours: null, note: t('editor.discoveryHandledBySD'), level: 1 });
        return;
      }
      out.push({ label: subitemLabel(t, sub.key, sub.label), hours: Number(impl[sub.source] || 0), level: 1 });
    });
    out.push({ label: skillLabel(t, SKILL_SD), hours: totals.skillTotals[SKILL_SD] || 0, level: 0 });
    SKILL_BREAKDOWN_SUBITEMS[SKILL_SD].forEach((sub) => {
      out.push({ label: subitemLabel(t, sub.key, sub.label), hours: Number(sd[sub.source] || 0), level: 1 });
    });
    [SKILL_DEV, SKILL_DESIGN, ...extraSkills].forEach((skill) => {
      out.push({ label: skillLabel(t, skill), hours: totals.skillTotals[skill] || 0, level: 0 });
    });
    out.push({ label: `${skillLabel(t, SKILL_GP)} (${percents.gp}%)`, hours: totals.skillTotals[SKILL_GP] || 0, level: 0 });
    // Buffer de região (Brasil): linha própria, já incluída no total geral.
    if (totals.bufferVal > 0) {
      out.push({ label: t('editor.regionBufferLine', { pct: fmtPct(totals.bufferPct) }), hours: totals.bufferVal, level: 0 });
    }
    // Faseamento: total de cada fase, já com as horas proporcionais rateadas.
    if (phaseBreakdown) {
      out.push({ label: t('editor.phaseExportTitle'), hours: null, note: t('editor.phaseExportNote'), level: 0 });
      phaseBreakdown.phases.forEach((p) => {
        out.push({ label: t('editor.phaseLabel', { n: p.phase }), hours: p.totalWithVariables, level: 1 });
      });
    }
    return out;
  }, [totals, extraSkills, percents.gp, phaseBreakdown, t, language]);

  const exportDocument = useMemo<ExportDocument>(() => {
    const versionLabel = versionName
      ? `${versionName}${versionDescription ? ` — ${versionDescription}` : ''}`
      : t('editor.versionNotSaved', { name: nextVersionLabel });
    const meta = [
      { label: t('export.version'), value: isDirty ? `${versionLabel} (${t('export.unsavedChanges')})` : versionLabel },
      { label: t('plans.tier'), value: `${PLAN_LABEL[planTier]} · ${skuType === 'ES' ? t('plans.employeeService') : t('plans.customerService')}` },
      ...(projectRegion ? [{ label: t('editor.projectRegion'), value: t(`editor.region${projectRegion}`) }] : []),
      { label: t('export.generatedAt'), value: new Date().toLocaleString(dateLocale) },
    ];
    if (priceMode === 'original' && hasPriceChanges) {
      meta.push({ label: t('editor.priceModeLabel'), value: t('editor.priceModeOriginal') });
    }
    const rows = [...totals.lines]
      .sort((a, b) =>
        catLabelOf(a.category).localeCompare(catLabelOf(b.category)) ||
        subLabelOf(a.subcategory).localeCompare(subLabelOf(b.subcategory)) ||
        a.label.localeCompare(b.label))
      .map((line) => {
        const pkg = line.packageId != null ? packageById[String(line.packageId)] : null;
        return {
          category: catLabelOf(line.category),
          subcategory: line.subcategory === ROOT_SUBCATEGORY ? '' : subLabelOf(line.subcategory),
          item: pkg ? packageName(pkg, language)
            : line.kind === 'training' ? handoverLabel(line.key.endsWith('agent') ? 'agent' : 'admin', language)
            : line.label || (line.kind === 'marketplace' ? t('editor.marketplaceAppUnnamed') : t('common.custom')),
          skill: skillLabel(t, line.skill || SKILL_NONE),
          quantity: line.quantity,
          unitHours: line.unitHours,
          total: line.hours,
          ...(isPhased ? { phase: describePhase(lineDeliveryPhase(line)) } : {}),
        };
      });
    return {
      locale: language,
      fileBase: safeFileBase(`${projectName}-${versionName || 'rascunho'}`),
      title: projectName,
      meta,
      columns: [
        { key: 'category', label: t('common.category'), width: 28 },
        { key: 'subcategory', label: t('editor.subcategory'), width: 26 },
        { key: 'item', label: t('common.item'), width: 48 },
        ...(isPhased ? [{ key: 'phase', label: t('editor.phaseColumn'), width: 10 }] : []),
        { key: 'skill', label: t('export.skill'), width: 18 },
        { key: 'quantity', label: t('common.quantity'), numeric: true, width: 10 },
        { key: 'unitHours', label: t('editor.unitHours'), numeric: true, width: 12 },
        { key: 'total', label: t('common.subtotal'), numeric: true, width: 12 },
      ],
      rows,
      summaryTitle: `${t('editor.summaryOf')} ${t('editor.summaryOfHours')}`,
      summary: summaryLines,
      grandTotalLabel: t('editor.grandTotal'),
      grandTotal: totals.grandTotal,
      hoursUnit: t('common.hours'),
    };
  }, [totals, summaryLines, versionName, currentVersion, nextVersionLabel, isDirty, planTier, skuType, language, dateLocale, priceMode, hasPriceChanges, projectName, catLabelOf, subLabelOf, packageById, isPhased, lineDeliveryPhase, projectRegion, t]);

  const handleExport = async (format: ExportFormat) => {
    setIsExportMenuOpen(false);
    setExportingFormat(format);
    try {
      if (format === 'csv') exportCsv(exportDocument);
      else if (format === 'xlsx') await exportXlsx(exportDocument);
      else if (format === 'pdf') await exportPdf(exportDocument);
      else {
        // O PNG fotografa uma prévia montada fora da tela (ver render).
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        if (exportPreviewRef.current) await exportPng(exportPreviewRef.current, exportDocument.fileBase);
      }
    } catch (e: any) {
      console.error('[export]', e);
      alert(`${t('export.failed')}\n\n${e?.message || String(e)}`);
    } finally {
      setExportingFormat(null);
    }
  };

  /** Grava (ou remove, quando vazio) um campo numérico já validado pelo NumericInput. */
  const setFormValue = (key: string, value: string) => {
    setFormData((prev: any) => {
      const next = { ...prev };
      if (value === '') delete next[key];
      else next[key] = value;
      return next;
    });
  };

  const handleInputChange = (e: any) => {
    const { name, value, type, checked } = e.target;
    let finalValue = type === 'checkbox' ? (checked ? 'on' : 'off') : value;

    // Prevent negative numbers for numeric inputs
    if (type === 'number') {
      finalValue = Math.max(0, parseFloat(value) || 0).toString();
    }

    setFormData((prev: any) => {
      const newData = {
        ...prev,
        [name]: finalValue
      };
      return newData;
    });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      const form = e.currentTarget.form;
      if (!form) return;

      // Get all quantity inputs in the form
      const qtyInputs = Array.from(form.querySelectorAll('input[name^="item_"][name$="_qty"]')) as HTMLInputElement[];
      const currentIndex = qtyInputs.indexOf(e.currentTarget);
      // Shift+Tab volta para a quantidade anterior; Tab e Enter avançam.
      const step = e.key === 'Tab' && e.shiftKey ? -1 : 1;
      const targetIndex = currentIndex + step;

      if (currentIndex !== -1 && targetIndex >= 0 && targetIndex < qtyInputs.length) {
        // Focus and select the neighbouring quantity input
        const nextInput = qtyInputs[targetIndex];
        nextInput.focus();
        nextInput.select();
      } else {
        // If it's the last one (or the first, going back), just blur
        e.currentTarget.blur();
      }
    }
  };

  /** Botão Salvar: valida e abre a janela de escolha (atualizar x nova versão). */
  const handleSave = () => {
    if (!techLink) {
      alert(t('editor.versionFieldsRequired'));
      return;
    }
    setSaveMode(currentVersion ? 'update' : 'new');
    setNewVersionDescription('');
    setIsSaveDialogOpen(true);
  };

  const handleConfirmSave = () => {
    const description = newVersionDescription.trim();
    if (saveMode === 'new' && !description) {
      alert(t('editor.versionDescriptionRequired'));
      return;
    }
    if (saveMode === 'update' && !currentVersion) return;
    setIsSaveDialogOpen(false);

    startTransition(async () => {
      try {
        // ✅ Sempre reconstruímos as flat keys de customPackages a partir do array
        // que o usuário VÊ NA TELA (fonte da verdade). Isso elimina qualquer risco
        // de os campos terem ficado para trás no formData devido a batching.
        const mergedFormData: any = { ...formData };

        // 1. Remove TODAS as flat keys antigas de custom_pkg_* previamente salvas
        //    (evita restos de pacotes deletados voltarem na próxima carga)
        Object.keys(mergedFormData).forEach(k => {
          if (k.startsWith('custom_pkg_')) delete mergedFormData[k];
        });

        // Itens ocultos não contam hora: a versão salva também não os carrega,
        // para que o total gravado seja o mesmo para qualquer usuário.
        hiddenItems.forEach((id) => {
          delete mergedFormData[`item_${id}_qty`];
          delete mergedFormData[`item_override_check_${id}`];
          delete mergedFormData[`item_override_val_${id}`];
          delete mergedFormData[itemPhaseKey(id)];
        });

        // 2. Escreve as flat keys a partir do estado atual customPackages
        customPackages.forEach(pkg => {
          const fields = [
            'name', 'hours', 'qty', 'skill', 'scopeIn', 'scopeOut',
            'overrideCheck', 'overrideVal', 'phase'
          ] as const;
          fields.forEach(field => {
            const key = formKeyForField(pkg.category, pkg.index, field);
            const rawVal = pkg[field];
            mergedFormData[key] =
              rawVal === true ? 'on' :
              rawVal === false ? 'off' :
              rawVal ?? '';
          });
        });

        const payload = {
          saveMode,
          versionId: saveMode === 'update' ? currentVersion?.id : null,
          description: saveMode === 'new' ? description : null,
          technicalScopeLink: techLink,
          zohoLink,
          gpPercent: percents.gp,
          discoveryPercent: percents.discovery,
          validationPercent: percents.validation,
          gpOverride: overrides.gp,
          discoveryOverride: overrides.discovery,
          validationOverride: overrides.validation,
          // Horas de safety foram removidas do cálculo: a versão deixa de carregá-las.
          safetyHours: null,
          totalHours: Number(totals.grandTotal) || 0,
          data: {
            ...mergedFormData,
            marketplace_apps: JSON.stringify(marketplaceApps),
            __skuType: skuType,
            __planTier: planTier,
            __deploymentType: deploymentType,
            [PHASE_COUNT_KEY]: phaseCount,
            [REGION_KEY]: projectRegion || null,
            [REGION_BUFFER_PCT_KEY]: projectRegion === 'BR' ? bufferPct : null,
            __priceSnapshot: buildPriceSnapshot(mergedFormData),
          }
        };
        const result = await saveProjectVersionAction(project.id, payload);

        // A tela passa a refletir exatamente o que foi gravado, e a guarda de
        // alterações não salvas recomeça a partir daqui.
        const { __priceSnapshot: savedSnapshot, ...savedData } = payload.data as any;
        setFormData(savedData);
        setPriceSnapshot(savedSnapshot);
        savedStateRef.current = null;

        router.push(`/sc/project/${project.id}?version_id=${result.id}`);
        // Ao atualizar, a URL não muda: força a releitura da versão salva.
        router.refresh();
        alert(saveMode === 'update'
          ? t('editor.versionUpdated', { name: result.versionName })
          : t('editor.versionCreated', { name: result.versionName }));
      } catch (e: any) {
        console.error('[editor] erro ao salvar versão:', e);
        alert(`${t('editor.versionSaveError')}\n\n${e?.message || String(e)}`);
      }
    });
  };

  /**
   * Retrato de preços gravado junto com a versão: horas, skill e tags de
   * não incidência de cada item com quantidade, com os valores usados agora
   * (originais ou atuais, conforme o modo escolhido), mais o % de DRN.
   */
  const buildPriceSnapshot = (data: any): PriceSnapshot => {
    const items: PriceSnapshot['items'] = {};
    allPackages.forEach((pkg: any) => {
      if ((parseFloat(data?.[`item_${pkg.id}_qty`] || 0) || 0) <= 0) return;
      const price = basePriceOf(pkg);
      items[String(pkg.id)] = { h: price.hours, s: price.skill, x: price.excluded, n: String(pkg.name || ''), c: packageRootCategoryById[String(pkg.id)] };
    });
    // Item que saiu da biblioteca mas ainda tem quantidade: mantém o retrato antigo.
    Object.entries(priceSnapshot?.items || {}).forEach(([id, snap]) => {
      if (items[id] || packageById[id]) return;
      if ((parseFloat(data?.[`item_${id}_qty`] || 0) || 0) > 0) items[id] = snap;
    });
    // Com nível de treinamento, guarda os níveis em vigor (reabre com as mesmas horas).
    const tier = trainingTierOf(data);
    return { v: 1, savedAt: new Date().toISOString(), drnPct: effectiveDrnPct, items, ...(tier ? { tr: effectiveTrainingTiers } : {}) };
  };

  // Excluir a versão aberta (só na tela): dono do projeto, quem criou a versão ou admin.
  const { data: session } = useSession();
  const sessionUser = (session?.user || {}) as any;
  const canDeleteVersion = Boolean(currentVersion) && !currentVersion?.deletedAt && (
    Boolean(sessionUser.isAdmin)
    || Number(project?.ownerId) === Number(sessionUser.id)
    || Number(currentVersion?.createdBy) === Number(sessionUser.id)
  );
  // Janela "Versões": lista todas e exclui as marcadas.
  const [isVersionsOpen, setIsVersionsOpen] = useState(false);
  const handleVersionsDeleted = (ids: number[]) => {
    setIsVersionsOpen(false);
    if (currentVersion && ids.includes(currentVersion.id)) {
      // A versão aberta saiu: abre a mais recente que sobrou.
      savedStateRef.current = serializedState; // a guarda não pergunta de novo
      router.push(`/sc/project/${project.id}`);
    } else {
      router.refresh();
    }
  };
  const handleDeleteVersion = () => {
    if (!currentVersion) return;
    if (!confirm(t('editor.deleteVersionConfirm', { name: versionName }))) return;
    startTransition(async () => {
      try {
        const result = await deleteProjectVersionAction(project.id, currentVersion.id);
        if (!result.ok) {
          alert(t('editor.deleteVersionLast'));
          return;
        }
        savedStateRef.current = serializedState; // a guarda não pergunta de novo
        router.push(`/sc/project/${project.id}`);
      } catch (e) {
        console.error(e);
        alert(t('editor.deleteVersionError'));
      }
    });
  };

  const handleClone = async () => {
    if (!currentVersion) {
      alert(t('editor.selectVersionToClone'));
      return;
    }
    // A cópia parte da versão SALVA: alterações pendentes seriam descartadas.
    if (!confirmLeave()) return;

    // A cópia vira uma NOVA versão com número automático; só a descrição é pedida.
    const description = (prompt(
      t('editor.promptCloneDescription', { name: nextVersionLabel }),
      t('editor.copyOf', { name: versionName }),
    ) || '').trim();
    if (!description) return;

    const newLink = prompt(t('editor.promptCloneLink'), "");
    if (!newLink) {
      alert(t('editor.cloneLinkRequired'));
      return;
    }

    startTransition(async () => {
      try {
        const result = await cloneProjectVersionAction(project.id, currentVersion.id, description, newLink);
        savedStateRef.current = serializedState; // a guarda não pergunta de novo
        router.push(`/sc/project/${project.id}?version_id=${result.id}`);
        alert(t('editor.versionCloned'));
      } catch (e) {
        console.error(e);
        alert(t('editor.versionCloneError'));
      }
    });
  };

  const formKeyForField = (category: string, index: number | string, field: string): string => {
    // Mapeia nomes dos campos do objeto (camelCase / Pascal) para o flat key usado
    // no JSON de `data`. IMPORTANTE: precisa ser o inverso EXATO do parser do
    // `useState customPackages`, senão categoria com espaço/underscore quebra.
    const snake: Record<string, string> = {
      overrideCheck: 'override_check',
      overrideVal:  'override_val',
      scopeIn:      'scope_in',
      scopeOut:     'scope_out'
    };
    return `custom_pkg_${category}_${index}_${snake[field] ?? field}`;
  };

  const addCustomPackage = (category: string) => {
    const index = Date.now();
    const newPkg = {
      id: `${category}_${index}`,
      category,
      index,
      name: '',
      hours: 0,
      qty: 1,
      skill: 'Implantação',
      scopeIn: '',
      scopeOut: '',
      overrideCheck: false,
      overrideVal: ''
    };
    setCustomPackages(prev => [...prev, newPkg]);

    // Also update formData for the new fields (TODOS os campos, não só 4)
    setFormData((prev: any) => ({
      ...prev,
      [formKeyForField(category, index, 'name')]: '',
      [formKeyForField(category, index, 'hours')]: 0,
      [formKeyForField(category, index, 'qty')]: 1,
      [formKeyForField(category, index, 'skill')]: 'Implantação',
      [formKeyForField(category, index, 'scopeIn')]: '',
      [formKeyForField(category, index, 'scopeOut')]: '',
      [formKeyForField(category, index, 'overrideCheck')]: 'off',
      [formKeyForField(category, index, 'overrideVal')]: ''
    }));
  };

  const updateCustomPackage = (id: string, field: string, value: any) => {
    // ✅ SetState FORA do functional updater do outro hook (evita stale batching do React 18)
    const pkg = customPackages.find(p => p.id === id);
    if (!pkg) return;

    let finalValue = value;
    if (['hours', 'qty'].includes(field)) {
      finalValue = Math.max(0, parseFloat(value) || 0);
    }
    // Ajuste manual vazio = sem ajuste (o item volta a valer quantidade × horas),
    // igual aos itens da biblioteca.
    if (field === 'overrideVal') {
      finalValue = value === '' ? '' : Math.max(0, parseFloat(value) || 0);
    }

    setCustomPackages(prev =>
      prev.map(p => (p.id === id ? { ...p, [field]: finalValue } : p))
    );

    const formKey = formKeyForField(pkg.category, pkg.index, field);
    setFormData((f: any) => ({
      ...f,
      [formKey]: finalValue === true ? 'on' : finalValue === false ? 'off' : finalValue
    }));
  };

  const removeCustomPackage = (id: string) => {
    const pkg = customPackages.find(p => p.id === id);
    setCustomPackages(prev => prev.filter(p => p.id !== id));
    if (pkg) {
      // Limpa também as flat keys do formData para não "ressuscitar" o pacote no próximo load
      setFormData((prev: any) => {
        const next = { ...prev };
        [
          'name', 'hours', 'qty', 'skill', 'scopeIn', 'scopeOut',
          'overrideCheck', 'overrideVal', 'phase'
        ].forEach(f => delete next[formKeyForField(pkg.category, pkg.index, f)]);
        return next;
      });
    }
  };

  const toggleSection = (cat: string) => {
    setCollapsedSections(prev => ({ ...prev, [cat]: !prev[cat] }));
  };

  const toggleSubcategory = (cat: string, subcategory: string) => {
    const key = subcategoryKey(cat, subcategory);
    setCollapsedSubcats(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const addMarketplaceApp = () => {
    setMarketplaceApps([...marketplaceApps, { id: Date.now(), name: '', link: '' }]);
  };

  const updateMarketplaceApp = (id: number, field: string, value: string) => {
    setMarketplaceApps(prev => prev.map(app => app.id === id ? { ...app, [field]: value } : app));
  };

  const removeMarketplaceApp = (id: number) => {
    setMarketplaceApps(prev => prev.filter(app => app.id !== id));
  };

  const getOrderedPackagesForSubcategory = (category: string, subcategory: string) => {
    const key = subcategoryKey(category, subcategory);
    const orderedIds = layoutConfig.itemOrder[key] || [];
    const visiblePackages = (packagesByCategory[category] || [])
      .filter((pkg: any) => !hiddenSet.has(Number(pkg.id)))
      .filter((pkg: any) => subcategoryOf(pkg) === subcategory);

    return [...visiblePackages].sort((a: any, b: any) => {
      const indexA = orderedIds.indexOf(String(a.id));
      const indexB = orderedIds.indexOf(String(b.id));

      if (indexA === -1 && indexB === -1) return a.name.localeCompare(b.name);
      if (indexA === -1) return 1;
      if (indexB === -1) return -1;
      return indexA - indexB;
    });
  };

  const isAEEstimate = formData?.type === 'AE_ESTIMATE';

  // A barra fixa do rodapé só existe no editor de escopo (não na visão AE):
  // reserva espaço no fim da página para ela não cobrir conteúdo.
  useEffect(() => {
    if (isAEEstimate) return;
    document.body.classList.add('has-editor-bar');
    return () => document.body.classList.remove('has-editor-bar');
  }, [isAEEstimate]);

  // Navegação rápida (barra do rodapé): sabe se a página está no topo ou no
  // fim para desabilitar o botão que não teria efeito.
  const [scrollEdges, setScrollEdges] = useState({ atTop: true, atBottom: false });
  useEffect(() => {
    if (isAEEstimate) return;
    const EDGE = 120;
    let frame = 0;
    const update = () => {
      frame = 0;
      const doc = document.documentElement;
      const next = {
        atTop: window.scrollY <= EDGE,
        atBottom: window.scrollY + window.innerHeight >= doc.scrollHeight - EDGE,
      };
      setScrollEdges((prev) =>
        prev.atTop === next.atTop && prev.atBottom === next.atBottom ? prev : next,
      );
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    // A altura muda quando seções abrem/fecham, não só no scroll.
    const observer = new ResizeObserver(schedule);
    observer.observe(document.body);
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    update();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [isAEEstimate]);

  const scrollPageTo = (where: 'top' | 'bottom') => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({
      top: where === 'top' ? 0 : document.documentElement.scrollHeight,
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  if (isAEEstimate) {
    const aeData = formData.formData || {};
    return (
      <div className="space-y-8 pb-12 animate-in fade-in duration-500">
        {/* Header AE */}
        <div className="bg-white p-8 rounded-3xl border border-slate-300 shadow-sm">
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
            <div className="space-y-3">
              <div className="flex items-center space-x-4">
                <div className="bg-brand-soft text-brand-soft-fg p-2 rounded-xl">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h1 className="text-brand-dark font-heading text-section ">{project.name}</h1>
                  <p className="text-label font-medium text-slate-400 ">{t('editor.clientFolder')}</p>
                </div>
              </div>
              
              <div className="flex items-center space-x-3 bg-white p-1.5 rounded-xl border border-slate-300 w-fit max-w-full">
                <span className="text-caption font-medium text-slate-400 pl-2 shrink-0">{t('editor.selectedSimulation')}</span>
                <div className="relative min-w-0">
                  <select
                    value={currentVersion?.id || ''}
                    onChange={(e) => goToVersion(e.target.value)}
                    title={currentVersion ? versionFullLabel(currentVersion) : undefined}
                    className="max-w-full truncate bg-white border border-slate-200 rounded-lg text-caption font-medium p-2 pr-8 focus:ring-2 focus:ring-brand-primary outline-none appearance-none cursor-pointer shadow-sm transition-all"
                  >
                    {allVersions.map((v: any) => (
                      <option key={v.id} value={v.id}>{versionOptionLabel(v)}</option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                </div>
                {canDeleteVersion && (
                  <button data-ro-hide
                    type="button"
                    onClick={handleDeleteVersion}
                    disabled={isPending}
                    title={t('editor.deleteVersion')}
                    aria-label={t('editor.deleteVersion')}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50 shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 w-full lg:w-auto">
              <Link 
                href={`/ae?client=${encodeURIComponent(project.name)}`}
                className="flex-1 lg:flex-none bg-brand-primary text-brand-ink px-8 py-4 rounded-2xl font-medium hover:opacity-90 shadow-lg shadow-green-900/10 transition-all flex items-center justify-center space-x-3 text-label "
              >
                <Plus className="w-4 h-4" />
                <span>{t('editor.newEstimate')}</span>
              </Link>
            </div>
          </div>
        </div>

        {/* AE Summary Content */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-8">
            <div className="bg-white p-10 rounded-3xl border border-slate-200 shadow-xl shadow-slate-200/50 space-y-10">
              <div className="flex items-center space-x-4 border-b border-slate-50 pb-6">
                <div className="bg-slate-100 p-3 rounded-2xl text-slate-400">
                  <Layout className="w-6 h-6" />
                </div>
                <h3 className="text-xl font-bold text-brand-dark tracking-tight">{t('editor.configSummary')}</h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-10">
                <div className="space-y-2">
                  <span className="text-label font-medium text-slate-400 block">{t('editor.agents')}</span>
                  <div className="text-3xl font-bold text-brand-dark ">{aeData.agents || 0}</div>
                </div>
                <div className="space-y-2">
                  <span className="text-label font-medium text-slate-400 block">{t('editor.brands')}</span>
                  <div className="text-3xl font-bold text-brand-dark ">{aeData.brands || 0}</div>
                </div>
                <div className="space-y-2">
                  <span className="text-label font-medium text-slate-400 block">{t('editor.clientAreas')}</span>
                  <div className="text-3xl font-bold text-brand-dark ">{aeData.areas || 0}</div>
                </div>
              </div>

              <div className="space-y-4">
                <span className="text-label font-medium text-slate-400 block">{t('editor.activeChannels')}</span>
                <div className="flex flex-wrap gap-2">
                  {aeData.channels?.length > 0 ? aeData.channels.map((c: string) => (
                    <span key={c} className="bg-brand-primary/10 text-brand-primary px-4 py-2 rounded-xl text-label font-medium border border-brand-primary/20">
                      {c}
                    </span>
                  )) : <span className="text-slate-300 italic text-label">{t('editor.noChannelSelected')}</span>}
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Integração', active: aeData.hasIntegration, icon: Settings },
                  { label: 'QA', active: aeData.hasQA, icon: CheckSquare },
                  { label: 'WFM', active: aeData.hasWFM, icon: Users }
                  // O chip de AI Agents saiu: este painel resume uma estimativa
                  // da Calculadora AE, que não dimensiona mais esse módulo — a
                  // etiqueta seria sempre falsa.
                ].map((feat) => (
                  <div key={feat.label} className={`p-4 rounded-2xl border flex items-center space-x-3 ${feat.active ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-slate-50 border-slate-100 text-slate-300'}`}>
                    <feat.icon className="w-4 h-4" />
                    <span className="text-caption font-medium ">{feat.label}</span>
                  </div>
                ))}
              </div>

              {aeData.hasCopilot && (
                <div className="bg-slate-100 border border-slate-200 p-6 rounded-3xl flex items-center justify-between">
                  <div className="flex items-center space-x-4">
                    <div className="bg-brand-soft text-brand-soft-fg p-2.5 rounded-xl">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <div>
                      <span className="text-label font-medium text-brand-dark block">{t('editor.zendeskCopilot')}</span>
                      <span className="text-label font-medium text-brand-dark ">
                        {aeData.copilotType === 'with_api' ? t('editor.withExternalConnection') : t('editor.withoutExternalConnection')}
                      </span>
                    </div>
                  </div>
                  <CheckCircle2 className="w-6 h-6 text-brand-dark" />
                </div>
              )}
            </div>
          </div>

          <div className="space-y-8">
            <div className={`p-10 rounded-3xl shadow-2xl relative overflow-hidden text-center space-y-8 ${
              formData.needsSC ? 'bg-amber-50 border-4 border-amber-200' : 'bg-brand-dark text-[color:var(--bg-main)]'
            }`}>
              <div className="absolute top-0 right-0 p-8 opacity-5 pointer-events-none">
                {formData.needsSC ? <AlertTriangle className="w-32 h-32 text-amber-500" /> : <ShieldCheck className="w-32 h-32 text-white" />}
              </div>

              <div className="relative z-10 space-y-6">
                <div className="flex flex-col items-center space-y-3">
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center shadow-xl ${
                    formData.needsSC ? 'bg-amber-200 text-amber-700' : 'brand-bg-primary text-brand-ink'
                  }`}>
                    {formData.needsSC ? <AlertTriangle className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
                  </div>
                  <h3 className={`text-label font-medium ${formData.needsSC ? 'text-amber-600' : 'text-slate-400'}`}>
                    {t('editor.calculatedEffort')}
                  </h3>
                </div>

                <div className="space-y-1">
                  <div className={`text-6xl font-bold ${formData.needsSC ? 'text-amber-700' : 'text-brand-accent'}`}>
                    {formData.needsSC ? t('editor.consultSC') : `${(formData.resultHours || 0).toFixed(0)}H`}
                  </div>
                  <p className={`text-label font-medium ${formData.needsSC ? 'text-amber-600' : 'text-slate-400'}`}>
                    {formData.needsSC ? t('editor.needsSCSupport') : t('editor.totalEstimated')}
                  </p>
                </div>

                {!formData.needsSC && (
                  <div className="pt-6 border-t border-white/10 flex items-center justify-center space-x-3 text-label font-medium text-slate-400">
                    <span>{t('editor.includesGp', { pct: ((variables?.find((v:any)=>v.key==='AE_GP_PERCENTAGE')?.value || 0.15)*100).toFixed(0) })}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Módulos marcados. Com ultracompacto + 2 colunas (em telas a partir de
  // 1400px), eles se dividem em duas colunas equilibradas pela quantidade de
  // itens; abaixo disso voltam a uma coluna, na ordem original (CSS order).
  const checkedCategories: string[] = visibleCategories.filter((cat: string) => formData[`check_area_${cat}`] === 'on');
  const categoryColumns: string[][] = twoColumns ? [[], []] : [checkedCategories];
  if (twoColumns) {
    const weight = [0, 0];
    checkedCategories.forEach((cat) => {
      const items = (packagesByCategory[cat] || []).filter((p: any) => isPackageVisible(p)).length
        + customPackages.filter((cp: any) => cp.category === cat).length;
      const column = weight[0] <= weight[1] ? 0 : 1;
      categoryColumns[column].push(cat);
      weight[column] += 2 + items;
    });
  }

  return (
    <form className={`${ultraCompact ? 'editor-ultra space-y-3' : 'space-y-8'} pb-12 xl:mx-[calc((100%_-_min(100vw_-_80px,1680px))/2)]${readOnly ? ' tc-readonly' : ''}`} onSubmit={(e) => e.preventDefault()}>
      {ownerLocked && canClone
        ? <OwnerLockedNotice owner={project.owner?.name} onClone={() => setIsCloneProjectOpen(true)} />
        : readOnly && <ReadOnlyNotice />}
      {isVersionsOpen && (
        <VersionsDialog
          projectId={project.id}
          versions={allVersions}
          currentVersionId={currentVersion?.id}
          userId={Number(sessionUser.id)}
          isOwnerOrAdmin={Boolean(sessionUser.isAdmin) || Number(project?.ownerId) === Number(sessionUser.id)}
          readOnly={readOnly}
          onClose={() => setIsVersionsOpen(false)}
          onDeleted={handleVersionsDeleted}
        />
      )}
      {isCloneProjectOpen && currentVersion && (
        <CloneProjectDialog
          project={{ id: project.id, name: projectName }}
          version={{ id: currentVersion.id, ordinal: currentVersionOrdinal }}
          onClose={() => setIsCloneProjectOpen(false)}
        />
      )}
      {/* Header: Project Controls */}
      <div className="bg-white p-8 rounded-3xl border border-slate-300 mb-8 shadow-sm">
        <div className="flex flex-col space-y-6">
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 border-b border-slate-50 pb-6">
            <div className="space-y-3 min-w-0 max-w-full">
              <div className="flex items-center space-x-4">
                <div className="brand-bg-primary p-2 rounded-xl shadow-lg shadow-green-900/10">
                  <Zap className="w-5 h-5 text-white" />
                </div>
                {isEditingName ? (
                  <input
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
                      if (e.key === 'Escape') { e.preventDefault(); setIsEditingName(false); }
                    }}
                    onBlur={commitProjectName}
                    onFocus={(e) => e.currentTarget.select()}
                    maxLength={120}
                    autoFocus
                    aria-label={t('editor.projectName')}
                    className="min-w-[16rem] max-w-full bg-white border-b-2 border-brand-primary text-brand-dark font-heading text-section outline-none px-1 -mx-1"
                  />
                ) : (
                  <h1 className="text-brand-dark font-heading text-section ">
                    <button disabled={readOnly}
                      type="button"
                      onClick={startEditingName}
                      title={t('editor.renameProject')}
                      className="group inline-flex items-center gap-2 text-left rounded-lg px-1 -mx-1 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-primary outline-none transition-colors"
                    >
                      <span>{projectName}</span>
                      {isRenaming
                        ? <Loader2 className="w-4 h-4 text-slate-400 animate-spin shrink-0" />
                        : !readOnly && <Pencil className="w-4 h-4 text-slate-400 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity shrink-0" />}
                    </button>
                  </h1>
                )}
              </div>
              
              <div className="flex items-center space-x-3 bg-white p-1.5 rounded-xl border border-slate-300 w-fit max-w-full">
                <span className="text-caption font-medium text-slate-400 pl-2 shrink-0">{t('editor.activeVersion')}</span>
                <div className="relative min-w-0">
                  <select
                    value={currentVersion?.id || ''}
                    onChange={(e) => goToVersion(e.target.value)}
                    title={currentVersion ? versionFullLabel(currentVersion) : undefined}
                    className="max-w-full truncate bg-white border border-slate-200 rounded-lg text-caption font-medium p-2 pr-8 focus:ring-2 focus:ring-brand-primary outline-none appearance-none cursor-pointer shadow-sm transition-all"
                  >
                    {!currentVersion && !allVersions.length && <option value="">{t('editor.initialDraft')}</option>}
                    {allVersions.map((v: any) => (
                      <option key={v.id} value={v.id}>{versionOptionLabel(v)}</option>
                    ))}
                  </select>
                  <ChevronDown className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                </div>
                {allVersions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsVersionsOpen(true)}
                    disabled={isPending}
                    title={t('versions.title')}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 bg-white text-caption font-medium text-brand-dark hover:border-slate-400 shadow-sm transition-colors disabled:opacity-50 shrink-0"
                  >
                    <History className="w-3.5 h-3.5" />
                    {t('versions.button')}
                    <span className="text-slate-400 tabular-nums">{allVersions.length}</span>
                  </button>
                )}
                {canManage && (
                  <>
                    <span className="text-caption font-medium text-slate-400 pl-2 shrink-0">{t('visibility.label')}</span>
                    <div className="relative min-w-0">
                      <select
                        value={visibility}
                        onChange={(e) => changeVisibility(e.target.value)}
                        disabled={isSavingVisibility}
                        aria-label={t('visibility.label')}
                        title={visibilityOptions.find((o) => o.value === visibility)?.hint}
                        className="max-w-full truncate bg-white border border-slate-200 rounded-lg text-caption font-medium p-2 pr-8 focus:ring-2 focus:ring-brand-primary outline-none appearance-none cursor-pointer shadow-sm transition-all disabled:opacity-60"
                      >
                        {visibilityOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                      {isSavingVisibility
                        ? <Loader2 className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 animate-spin" />
                        : <ChevronDown className="w-3 h-3 absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />}
                    </div>
                  </>
                )}
              </div>
            </div>
            
            <div className="flex items-center gap-3 w-full lg:w-auto min-w-0">
              {canClone && (
                <button
                  type="button"
                  onClick={() => setIsCloneProjectOpen(true)}
                  title={t('clone.subtitle', { name: projectName, version: `V${currentVersionOrdinal}` })}
                  className="shrink-1 min-w-0 lg:flex-none lg:shrink-0 border-2 border-brand-dark text-brand-dark px-4 lg:px-6 py-3.5 rounded-xl font-medium hover:bg-brand-dark hover:text-[color:var(--bg-main)] transition-all flex items-center justify-center gap-2 text-label overflow-hidden"
                >
                  <Copy className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t('clone.button')}</span>
                </button>
              )}
              <button data-ro-hide 
                type="button" 
                onClick={handleClone}
                disabled={isPending || !currentVersion}
                className="shrink-1 min-w-0 lg:flex-none lg:shrink-0 border-2 border-brand-primary text-brand-primary px-4 lg:px-6 py-3.5 rounded-xl font-medium hover:bg-brand-primary hover:text-brand-ink transition-all flex items-center justify-center gap-2 text-label disabled:opacity-50 overflow-hidden"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t('editor.clone')}</span>
              </button>
              {/* Copia o escopo como prompt pronto para a skill scope-creator.
                  A geração do documento é manual e proposital: nada aqui chama
                  a API da Claude. */}
              <button
                type="button"
                onClick={handleCopyScopePrompt}
                disabled={isPending || !currentVersion || scopePromptLoading}
                title={currentVersion ? t('editor.copyScopePromptHint') : t('editor.scopePromptNeedsSave')}
                className={`shrink-1 min-w-0 lg:flex-none lg:shrink-0 px-4 lg:px-6 py-3.5 rounded-xl font-medium transition-all flex items-center justify-center gap-2 text-label disabled:opacity-50 overflow-hidden ${
                  scopePromptCopied
                    ? 'bg-brand-primary text-brand-ink'
                    : 'border-2 border-brand-dark text-brand-dark hover:bg-brand-dark hover:text-[color:var(--bg-main)]'
                }`}
              >
                {scopePromptLoading ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : scopePromptCopied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <MessageSquare className="w-3.5 h-3.5 shrink-0" />}
                <span className="truncate">{scopePromptLoading ? t('editor.scopePromptLoadingZoho') : scopePromptCopied ? t('editor.scopePromptCopied') : t('editor.copyScopePrompt')}</span>
              </button>
              {/* Exportação: escolhe o formato; o arquivo sai do mesmo cálculo da tela. */}
              <div className="relative shrink-1 min-w-0 lg:flex-none lg:shrink-0">
                <button
                  type="button"
                  onClick={() => setIsExportMenuOpen((v) => !v)}
                  disabled={exportingFormat !== null}
                  aria-haspopup="menu"
                  aria-expanded={isExportMenuOpen}
                  className="w-full px-4 lg:px-6 py-3.5 rounded-xl font-medium transition-all flex items-center justify-center gap-2 text-label disabled:opacity-50 overflow-hidden border-2 border-brand-dark text-brand-dark hover:bg-brand-dark hover:text-[color:var(--bg-main)]"
                >
                  {exportingFormat ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Download className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{t('export.button')}</span>
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                </button>
                {isExportMenuOpen && (
                  <div role="menu" className="absolute right-0 mt-2 w-56 z-[60] bg-white dark:bg-[color:var(--bg-card-solid)] border border-slate-200 dark:border-[color:var(--border-main)] rounded-2xl shadow-2xl overflow-hidden">
                    {([
                      ['csv', t('export.formatCsv')],
                      ['xlsx', t('export.formatXlsx')],
                      ['pdf', t('export.formatPdf')],
                      ['png', t('export.formatPng')],
                    ] as Array<[ExportFormat, string]>).map(([format, label]) => (
                      <button
                        key={format}
                        type="button"
                        role="menuitem"
                        onClick={() => void handleExport(format)}
                        className="w-full text-left px-4 py-3 text-label font-medium text-brand-dark dark:text-[color:var(--text-main)] hover:bg-slate-50 dark:hover:bg-[color:var(--bg-input)] transition-colors"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mt-8 pt-8 border-t border-slate-200 dark:border-[color:var(--border-main)]">
            <div className="space-y-2">
              <label className="block text-caption font-medium text-slate-400 ml-1">{t('plans.sku')}</label>
              <select disabled={readOnly}
                value={skuType}
                onChange={(e) => setSkuType(normalizeSkuType(e.target.value))}
                className="w-full bg-white border border-slate-300 rounded-xl px-5 py-3 text-label font-medium tracking-tight focus:ring-2 focus:ring-brand-primary outline-none transition-all"
              >
                <option value="CS">{t('plans.customerService')}</option>
                <option value="ES">{t('plans.employeeService')}</option>
              </select>
            </div>
            <div className="space-y-2">
              <label className="block text-caption font-medium text-slate-400 ml-1">{t('plans.tier')}</label>
              <select disabled={readOnly}
                value={planTier}
                onChange={(e) => setPlanTier(normalizePlanTier(e.target.value))}
                className="w-full bg-white border border-slate-300 rounded-xl px-5 py-3 text-label font-medium tracking-tight focus:ring-2 focus:ring-brand-primary outline-none transition-all"
              >
                {ZENDESK_PLANS.map((plan) => (
                  <option key={plan} value={plan}>{PLAN_LABEL[plan]}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <label className="block text-caption font-medium text-slate-400 ml-1">{t('editor.deploymentType')}</label>
              <div className="flex bg-slate-100 dark:bg-[color:var(--bg-input)] p-1 rounded-xl max-w-md">
                <button disabled={readOnly}
                  type="button"
                  onClick={() => setDeploymentType('new')}
                  className={`flex-1 py-2.5 rounded-lg text-caption font-medium transition-all ${
                    deploymentType === 'new'
                      ? 'bg-brand-primary text-brand-ink shadow-sm'
                      : 'text-slate-400 dark:text-[color:var(--text-muted)] hover:text-slate-600'
                  }`}
                >
                  {t('editor.deploymentNew')}
                </button>
                <button disabled={readOnly}
                  type="button"
                  onClick={() => setDeploymentType('optimization')}
                  className={`flex-1 py-2.5 rounded-lg text-caption font-medium transition-all ${
                    deploymentType === 'optimization'
                      ? 'bg-brand-primary text-brand-ink shadow-sm'
                      : 'text-slate-400 dark:text-[color:var(--text-muted)] hover:text-slate-600'
                  }`}
                >
                  {t('editor.deploymentOptimization')}
                </button>
              </div>
            </div>
            <div className="space-y-2">
              <label htmlFor="editor-phase-count" className="block text-caption font-medium text-slate-400 ml-1">{t('editor.phaseCount')}</label>
              <select disabled={readOnly}
                id="editor-phase-count"
                value={phaseCount}
                onChange={(e) => setPhaseCount(normalizePhaseCount(e.target.value))}
                className="w-full max-w-md bg-white border border-slate-300 rounded-xl px-5 py-3 text-label font-medium tracking-tight focus:ring-2 focus:ring-brand-primary outline-none transition-all"
              >
                {Array.from({ length: MAX_DELIVERY_PHASES }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n === 1 ? t('editor.phaseCountSingle') : t('editor.phaseCountMany', { count: n })}</option>
                ))}
              </select>
              <p className="text-caption text-slate-400 dark:text-[color:var(--text-muted)] ml-1">{t('editor.phaseCountHint')}</p>
            </div>
            <div className="space-y-2">
              <label htmlFor="editor-project-region" className="block text-caption font-medium text-slate-400 ml-1">{t('editor.projectRegion')}</label>
              <select disabled={readOnly}
                id="editor-project-region"
                value={projectRegion}
                onChange={(e) => setProjectRegion(normalizeRegion(e.target.value) || '')}
                className="w-full max-w-md bg-white border border-slate-300 rounded-xl px-5 py-3 text-label font-medium tracking-tight focus:ring-2 focus:ring-brand-primary outline-none transition-all"
              >
                {projectRegion === '' && <option value="">{t('editor.regionNotSet')}</option>}
                {PROJECT_REGIONS.map((r) => (
                  <option key={r} value={r}>{t(`editor.region${r}`)}</option>
                ))}
              </select>
              <p className={`text-caption ml-1 ${projectRegion === 'BR' ? 'font-medium text-amber-700 dark:text-amber-300' : 'text-slate-400 dark:text-[color:var(--text-muted)]'}`}>
                {projectRegion === 'BR'
                  ? t('editor.regionBufferHint', { pct: fmtPct(bufferPct) })
                  : projectRegion === '' ? t('editor.regionNotSetHint') : t('editor.regionNoBufferHint')}
              </p>
            </div>
            {/* Os links do escopo e do Zoho ficam na barra fixa do rodapé, junto do Salvar. */}
            <div className="max-w-md space-y-2 md:col-start-2">
              <label className="block text-caption font-medium text-slate-400 ml-1">{t('editor.versionIdentification')}</label>
              {/* O número da versão é automático; a descrição pode ser editada (clique no lápis). */}
              <div className="w-full bg-slate-50 dark:bg-[color:var(--bg-input)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-xl px-5 py-3 text-label">
                <div className="flex items-start justify-between gap-3">
                  <span className="font-bold text-brand-dark dark:text-[color:var(--text-main)]">
                    {versionName || t('editor.versionNotSaved', { name: nextVersionLabel })}
                  </span>
                  {currentVersion && !isEditingDescription && (
                    <button data-ro-hide
                      type="button"
                      onClick={() => { setDescriptionDraft(versionDescription); setIsEditingDescription(true); }}
                      disabled={isSavingDescription}
                      title={t('editor.editVersionDescription')}
                      aria-label={t('editor.editVersionDescription')}
                      className="shrink-0 p-1 rounded-md text-slate-400 hover:text-brand-primary hover:bg-slate-100 dark:hover:bg-[color:var(--bg-hover)] transition-colors disabled:opacity-50"
                    >
                      {isSavingDescription ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Pencil className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>
                {isEditingDescription ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      autoFocus
                      rows={3}
                      value={descriptionDraft}
                      maxLength={2000}
                      onChange={(e) => setDescriptionDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') setIsEditingDescription(false);
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commitVersionDescription();
                      }}
                      className="w-full bg-white dark:bg-[color:var(--bg-input)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-lg px-3 py-2 text-label text-brand-dark dark:text-[color:var(--text-main)] outline-none focus:border-brand-primary"
                    />
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setIsEditingDescription(false)} className="h-8 px-3 rounded-full border border-slate-300 dark:border-[color:var(--border-main)] text-caption font-medium text-slate-600 dark:text-[color:var(--text-muted)]">
                        {t('common.cancel')}
                      </button>
                      <button type="button" onClick={commitVersionDescription} disabled={!descriptionDraft.trim()} className="h-8 px-3 rounded-full brand-bg-primary text-caption font-medium disabled:opacity-50">
                        {t('common.save')}
                      </button>
                    </div>
                  </div>
                ) : versionDescription ? (
                  <span className="block text-caption text-slate-500 dark:text-[color:var(--text-muted)] mt-0.5 whitespace-pre-line">
                    {versionDescription}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="md:col-span-2 flex flex-wrap items-center gap-3">
              <p className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)]">
                {t('plans.filterHint')}
              </p>
              {planExcludedCount > 0 && (
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-600 border border-amber-100 text-caption font-medium ">
                  {t('plans.excludedCount', { count: planExcludedCount })}
                </span>
              )}
              {planExcludedCategories.length > 0 && (
                <span
                  title={planExcludedCategories.map((cat: string) => catLabelOf(cat)).join(' · ')}
                  className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-600 border border-rose-100 text-caption font-medium "
                >
                  {t('plans.excludedCategories', {
                    count: planExcludedCategories.length,
                    list: planExcludedCategories.map((cat: string) => catLabelOf(cat)).join(', '),
                  })}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {(project?.deletedAt || currentVersion?.deletedAt) && (
        <div role="status" className="bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800 rounded-3xl p-5 flex items-start gap-3">
          <Trash2 className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          <p className="text-label text-red-800 dark:text-red-200">
            {project?.deletedAt ? t('editor.deletedProjectBanner') : t('editor.deletedVersionBanner')}
          </p>
        </div>
      )}

      {/* Avisos da versão aberta. */}
      {hasPriceChanges && (
        <div role="status" className="bg-amber-50 dark:bg-amber-900/20 border-2 border-amber-200 dark:border-amber-800 rounded-3xl p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-title font-bold text-amber-800 dark:text-amber-200">{t('editor.priceChangedTitle')}</h3>
                <p className="text-label text-amber-700 dark:text-amber-300 mt-1">
                  {priceMode === 'original' ? t('editor.priceChangedHintOriginal') : t('editor.priceChangedHintCurrent')}
                </p>
              </div>
            </div>
            <div className="flex bg-white dark:bg-[color:var(--bg-input)] p-1 rounded-xl border border-amber-200 dark:border-amber-800 shrink-0" role="group" aria-label={t('editor.priceModeLabel')}>
              {(['original', 'current'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setPriceMode(mode)}
                  aria-pressed={priceMode === mode}
                  className={`px-4 py-2 rounded-lg text-caption font-medium transition-all ${
                    priceMode === mode ? 'bg-amber-500 text-white shadow-sm' : 'text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/30'
                  }`}
                >
                  {mode === 'original' ? t('editor.priceModeOriginal') : t('editor.priceModeCurrent')}
                </button>
              ))}
            </div>
          </div>
          <ul className="text-label text-amber-800 dark:text-amber-200 space-y-1 pl-8 list-disc">
            {priceChanges.changes.map((change) => (
              <li key={`${change.id}-${change.kind}`}>
                <span className="font-medium">{change.name}</span>
                {': '}
                {change.kind === 'hours' && t('editor.priceChangeHours', { from: change.from, to: change.to })}
                {change.kind === 'skill' && t('editor.priceChangeSkill', { from: change.from, to: change.to })}
                {change.kind === 'exclusions' && t('editor.priceChangeExclusions')}
                {change.kind === 'removed' && (priceMode === 'original' ? t('editor.priceChangeRemovedOriginal') : t('editor.priceChangeRemoved'))}
                {change.kind === 'orphaned' && (priceMode === 'original' ? t('editor.priceChangeOrphanedOriginal') : t('editor.priceChangeOrphaned'))}
              </li>
            ))}
            {priceChanges.drn && (
              <li>
                <span className="font-medium">DRN</span>
                {': '}
                {t('editor.priceChangeDrn', { from: priceChanges.drn.from, to: priceChanges.drn.to })}
              </li>
            )}
          </ul>
          {/* Linhas que só existem no retrato (sem lugar na tabela de itens):
              mostradas aqui com as horas que estão contando. */}
          {priceMode === 'original' && snapshotOnlyLines.length > 0 && (
            <div className="pl-8">
              <p className="text-caption font-bold text-amber-800 dark:text-amber-200 mb-1">{t('editor.snapshotOnlyLinesTitle')}</p>
              <ul className="text-label text-amber-800 dark:text-amber-200 space-y-0.5">
                {snapshotOnlyLines.map((line) => (
                  <li key={line.key} className="tabular-nums">
                    {line.label} — {line.quantity} × {line.unitHours}h = <span className="font-bold">{roundHalfUp(line.hours, 2)}h</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {migrationHoursMissing && (
        <div role="status" className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-3xl px-6 py-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-label text-amber-800 dark:text-amber-200">{t('editor.migrationHoursMissing', { item: packageNameById(migrationTechnicalItemId) })}</p>
        </div>
      )}

      {aeMigration && (
        <MigrationSummary
          migration={aeMigration.discovery}
          subtitle={t('editor.migrationFromAE', { version: aeMigration.version, id: aeMigration.estimateId })}
        />
      )}

      {!priceSnapshot && currentVersion && Number(currentVersion.totalHours) > 0 && !isDirty
        && Math.abs(Number(totals.grandTotal) - Number(currentVersion.totalHours)) >= 0.5 && (
        <div role="status" className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-3xl px-6 py-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-label text-amber-800 dark:text-amber-200">
            {t('editor.legacyTotalMismatch', { saved: Math.round(Number(currentVersion.totalHours)), now: Math.round(Number(totals.grandTotal)) })}
          </p>
        </div>
      )}

      {hiddenWithHours.length > 0 && (
        <div role="status" className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-3xl px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-start gap-3">
            <EyeOff className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <p className="text-label text-rose-800 dark:text-rose-200">
              {t('editor.hiddenWithHoursWarning', { count: hiddenWithHours.length, names: hiddenWithHours.map(packageNameById).join(', ') })}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void unhideItems(hiddenWithHours)}
            className="shrink-0 inline-flex items-center gap-2 bg-white dark:bg-[color:var(--bg-card)] border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 px-4 py-2 rounded-xl text-caption font-medium hover:bg-rose-100 transition-colors"
          >
            <Eye className="w-3.5 h-3.5" />
            {t('editor.showHiddenItems')}
          </button>
        </div>
      )}

      {orphansWithHours.length > 0 && (
        <div role="status" className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-3xl px-6 py-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <p className="text-label text-rose-800 dark:text-rose-200">
            {t('editor.orphanItemsWarning', {
              count: orphansWithHours.length,
              names: orphansWithHours.map((p: any) => packageName(p, language)).join(', '),
            })}
          </p>
        </div>
      )}

      {customOrphansWithHours.length > 0 && (
        <div role="status" className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-3xl px-6 py-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <p className="text-label text-rose-800 dark:text-rose-200">
            {t('editor.customOrphanWarning', {
              count: customOrphansWithHours.length,
              names: customOrphansWithHours
                .map((pkg: any) => `${pkg.name || t('common.custom')} (${catLabelOf(pkg.category)})`)
                .join(', '),
            })}
          </p>
        </div>
      )}

      {/* Grade do editor: conteúdo à esquerda e, a partir de xl, o resumo de horas
          fixo à direita, atualizado a cada alteração da estimativa. */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-8">
      <div className="min-w-0 space-y-8">
      {/* Area Selection */}
      <div className="bg-white dark:bg-[color:var(--bg-card)] dark:border dark:border-[color:var(--border-main)] p-10 rounded-3xl border border-slate-300 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between mb-10 gap-4">
          <div className="flex items-center space-x-4">
            <div className="brand-bg-primary p-2.5 rounded-2xl shadow-lg shadow-green-900/10 text-brand-ink">
              <Layout className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-brand-dark dark:text-[color:var(--text-main)] font-heading text-section ">{t('editor.projectModules')}</h3>
              <p className="text-slate-400 dark:text-[color:var(--text-muted)] text-label font-medium mt-1">{t('editor.projectModulesHint')}</p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <div className="relative">
              <button 
                type="button"
                onClick={() => setShowPresets(!showPresets)}
                className="p-2 rounded-xl bg-slate-50 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] text-slate-400 border border-slate-200 hover:text-brand-primary transition-all"
                title={t('editor.viewPresets')}
              >
                <Settings className="w-4 h-4" />
              </button>
              {showPresets && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border border-slate-200 rounded-2xl shadow-2xl p-6 z-[60] space-y-4 animate-in fade-in slide-in-from-top-2 backdrop-blur-none">
                  <div className="flex items-center justify-between">
                    <h4 className="text-label font-medium text-slate-400 dark:text-[color:var(--text-muted)]">{t('editor.myPresets')}</h4>
                    <Users className="w-3 h-3 text-slate-300 dark:text-[color:var(--text-muted)]" />
                  </div>
                  
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {presets.length === 0 ? (
                      <div className="py-6 text-center">
                        <p className="text-caption font-medium text-slate-300 dark:text-[color:var(--text-muted)] leading-relaxed">{t('editor.noPresets')}</p>
                      </div>
                    ) : (
                      presets.map((p: any, i: number) => (
                        <div key={i} className="flex items-center gap-2 group/preset">
                          <button
                            onClick={() => applyPreset(p)}
                            className="flex-1 text-left p-3 rounded-xl hover:bg-[color:var(--bg-input)] dark:hover:bg-[color:var(--bg-input-solid)] border border-transparent hover:border-slate-100 dark:hover:border-[color:var(--border-main)] text-label font-medium text-brand-dark dark:text-[color:var(--text-main)] transition-all flex items-center justify-between"
                          >
                            <div className="flex flex-col">
                              <span>{packageName(p, language)}</span>
                              <span className="text-caption text-slate-300 dark:text-[color:var(--text-muted)] font-medium">{t('editor.presetHiddenCount', { count: Array.isArray(p.hiddenItems) ? p.hiddenItems.length : 0 })}</span>
                            </div>
                            <Check className="w-3 h-3 text-emerald-500 opacity-0 group-hover/preset:opacity-100 transition-opacity" />
                          </button>
                          <button 
                            onClick={() => handleDeletePreset(p.name)}
                            className="p-2 text-slate-300 dark:text-[color:var(--text-muted)] hover:text-red-500 transition-colors opacity-0 group-hover/preset:opacity-100"
                            title={t('editor.deletePreset')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="pt-4 border-t border-slate-100 dark:border-[color:var(--border-main)] space-y-3">
                    <div>
                      <label className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] mb-1.5 block ml-1">{t('editor.saveCurrentConfig')}</label>
                      <input 
                        type="text" 
                        value={presetName}
                        onChange={(e) => setPresetName(e.target.value)}
                        placeholder={t('editor.presetNamePlaceholder')}
                        className="w-full bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)]! dark:text-[color:var(--text-main)] dark:placeholder:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-xl px-4 py-2.5 text-label font-bold outline-none focus:ring-2 focus:ring-brand-primary/20 transition-all"
                      />
                    </div>
                    <button 
                      onClick={handleSavePreset}
                      className="w-full bg-brand-primary text-brand-ink py-3 rounded-xl text-caption font-medium shadow-lg shadow-green-900/10 hover:opacity-90 transition-all flex items-center justify-center space-x-2"
                    >
                      <Save className="w-3 h-3" />
                      <span>{t('editor.savePreset')}</span>
                    </button>
                    <p className="text-caption text-slate-400 dark:text-[color:var(--text-muted)] text-center font-medium ">{t('editor.presetsPrivateNote')}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        
        <div className="flex flex-col gap-4">
          {/* Seleção de módulos: lista suspensa ou todos visíveis (preferência lembrada). */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl border border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50 dark:bg-[color:var(--bg-input)] w-fit" role="group" aria-label={t('editor.moduleViewLabel')}>
            {([
              [false, t('editor.moduleViewDropdown'), ChevronsUpDown],
              [true, t('editor.moduleViewAll'), LayoutGrid],
            ] as Array<[boolean, string, any]>).map(([chips, text, Icon]) => (
              <button
                key={String(chips)}
                type="button"
                aria-pressed={editorView.moduleChips === chips}
                onClick={() => updateEditorView({ moduleChips: chips })}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-caption font-medium transition-colors ${
                  editorView.moduleChips === chips ? 'brand-bg-primary text-brand-ink shadow-sm' : 'text-slate-500 hover:text-brand-dark'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {text}
              </button>
            ))}
          </div>
          {editorView.moduleChips && (
            <div className="flex flex-wrap gap-2">
              {visibleCategories.map((cat: string) => {
                const isChecked = formData[`check_area_${cat}`] === 'on';
                return (
                  <button disabled={readOnly}
                    key={cat}
                    type="button"
                    aria-pressed={isChecked}
                    onClick={() => {
                      setCategoryChecked(cat, !isChecked);
                      setShowHiddenTab(false);
                    }}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-label font-medium border transition-all ${
                      isChecked
                        ? 'brand-bg-primary text-brand-ink border-transparent shadow-sm'
                        : 'bg-white dark:bg-[color:var(--bg-card-solid)] text-slate-500 dark:text-[color:var(--text-muted)] border-slate-200 dark:border-[color:var(--border-main)] hover:text-brand-dark hover:border-slate-400'
                    }`}
                  >
                    {isChecked && <Check className="w-3.5 h-3.5" />}
                    {catLabelOf(cat)}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            {!editorView.moduleChips && (
            <div className="relative w-full sm:max-w-xl" ref={moduleSelectRef}>
              <button
                type="button"
                onClick={() => setIsModuleSelectOpen((v) => !v)}
                className="w-full bg-white dark:bg-[color:var(--bg-card-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] px-5 py-4 rounded-3xl border border-slate-300 hover:border-brand-primary transition-all duration-500 shadow-sm hover:shadow-xl flex items-center justify-between gap-4"
              >
                <div className="flex flex-col items-start">
                  <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('editor.projectModules')}</span>
                  <span className="text-label font-medium text-brand-dark dark:text-[color:var(--text-main)] tracking-tight mt-1">
                    {t('editor.selectModules')}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                    {visibleCategories.filter((cat: string) => formData[`check_area_${cat}`] === 'on').length}
                  </span>
                  <ChevronDown className={`w-4 h-4 text-slate-400 dark:text-[color:var(--text-muted)] transition-transform ${isModuleSelectOpen ? 'rotate-180' : ''}`} />
                </div>
              </button>

              {isModuleSelectOpen && (
                <div className="absolute z-50 mt-2 w-full bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border border-slate-300 rounded-3xl shadow-2xl overflow-hidden backdrop-blur-none">
                  <div className="max-h-[360px] overflow-auto divide-y divide-slate-50 dark:divide-[color:var(--border-main)]">
                    {visibleCategories.map((cat: string, index: number) => {
                      const isChecked = formData[`check_area_${cat}`] === 'on';
                      return (
                        <button disabled={readOnly}
                          key={cat}
                          type="button"
                          onClick={() => {
                            setCategoryChecked(cat, !isChecked);
                            setShowHiddenTab(false);
                          }}
                          className="w-full px-4 py-3 hover:bg-[color:var(--bg-input)] dark:hover:bg-[color:var(--bg-input-solid)] transition-colors flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3">
                            <div className={`w-8 h-8 rounded-2xl border flex items-center justify-center transition-colors ${
                              isChecked
                                ? 'brand-bg-primary border-brand-primary text-brand-ink'
                                : 'bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border-slate-200 text-slate-300'
                            }`}>
                              <Check className="w-4 h-4" />
                            </div>
                            <div className="flex flex-col items-start">
                              <span className="text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                                {catLabelOf(cat)}
                              </span>
                              <span className="text-caption font-medium text-slate-300 dark:text-[color:var(--text-muted)] mt-0.5">
                                {isChecked ? t('common.selected') : t('common.notSelected')}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void reorderCategory(cat, 'up');
                              }}
                              disabled={index === 0}
                              className="p-2 rounded-2xl bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border border-slate-200 text-slate-400 hover:text-brand-primary disabled:opacity-30"
                              title={t('editor.moveCategoryUp')}
                            >
                              <ChevronDown className="w-3 h-3 rotate-180" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void reorderCategory(cat, 'down');
                              }}
                              disabled={index === visibleCategories.length - 1}
                              className="p-2 rounded-2xl bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border border-slate-200 text-slate-400 hover:text-brand-primary disabled:opacity-30"
                              title={t('editor.moveCategoryDown')}
                            >
                              <ChevronDown className="w-3 h-3" />
                            </button>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Atalhos: preenchem as quantidades de Treinamento e Workshop de cada
                módulo selecionado, e as de Go-live / Pós Go-live. */}
            <div className="flex flex-col gap-2 sm:pt-1">
              <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">{t('editor.shortcutsLabel')}</span>
              <div className="flex flex-wrap gap-2">
                {activeShortcuts.map((sc) => {
                  const on = formData[shortcutFlagKey(sc.key)] === 'on';
                  const filled = on ? appliedCount(formData, sc) : 0;
                  return (
                    <label
                      key={sc.key}
                      title={sc.description || undefined}
                      className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border cursor-pointer text-caption font-medium transition-colors ${
                        on
                          ? 'border-brand-primary bg-brand-primary/10 text-brand-dark dark:text-[color:var(--text-main)]'
                          : 'border-slate-300 dark:border-[color:var(--border-main)] text-slate-500 dark:text-[color:var(--text-muted)] hover:border-brand-primary'
                      }`}
                    >
                      <input disabled={readOnly}
                        type="checkbox"
                        checked={on}
                        onChange={(e) => toggleShortcut(sc, e.target.checked)}
                        className="accent-[color:var(--primary)]"
                      />
                      {shortcutName(sc, language)}
                      {on && <span className="tabular-nums text-slate-500" title={t('editor.shortcutFilledHint', { count: filled })}>({filled})</span>}
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowHiddenTab(!showHiddenTab)}
              className={`w-full sm:w-auto bg-white dark:bg-[color:var(--bg-card-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] px-5 py-4 rounded-3xl border transition-all duration-500 shadow-sm hover:shadow-xl flex items-center justify-between sm:justify-start gap-4 ${
                showHiddenTab ? 'border-red-500' : 'border-slate-300 hover:border-red-500/60'
              }`}
            >
              <div className={`w-8 h-8 rounded-2xl flex items-center justify-center border transition-colors ${
                showHiddenTab
                  ? 'bg-red-500 border-red-500 text-white'
                  : 'bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border-slate-200 text-slate-400'
              }`}>
                <EyeOff className="w-4 h-4" />
              </div>
              <div className="flex flex-col items-start">
                <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('editor.visibility')}</span>
                <span className="text-label font-medium text-brand-dark dark:text-[color:var(--text-main)] tracking-tight mt-1">{t('editor.hiddenItemsShort')}</span>
              </div>
              <span className={`ml-auto sm:ml-0 text-caption font-medium ${
                showHiddenTab ? 'text-red-500' : 'text-slate-400 dark:text-[color:var(--text-muted)]'
              }`}>
                {hiddenItems.length}
              </span>
            </button>
          </div>

          {/* Módulos escolhidos (com "x" para tirar) — no modo "todos visíveis"
              os próprios botões já mostram a seleção. */}
          {!editorView.moduleChips && (
          <div className="flex flex-wrap gap-2">
            {visibleCategories.filter((cat: string) => formData[`check_area_${cat}`] === 'on').length === 0 ? (
              <div className="text-caption font-medium text-slate-400">
                {t('editor.noModuleSelected')}
              </div>
            ) : (
              visibleCategories
                .filter((cat: string) => formData[`check_area_${cat}`] === 'on')
                .map((cat: string) => (
                  <button disabled={readOnly}
                    key={cat}
                    type="button"
                    onClick={() => setCategoryChecked(cat, false)}
                    className="inline-flex items-center gap-2 bg-brand-primary text-brand-ink px-3 py-1.5 rounded-2xl text-caption font-medium shadow-sm hover:opacity-90 transition-all"
                    title={t('editor.removeModule')}
                  >
                    <span>{catLabelOf(cat)}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))
            )}
          </div>
          )}
        </div>

        <div className="mt-6 relative">
          <div className="flex items-center gap-3 bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border border-slate-200 rounded-2xl px-4 py-3 shadow-sm">
            <Search className="w-4 h-4 text-slate-300 dark:text-[color:var(--text-muted)]" />
            <input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsSearchOpen(true);
              }}
              onFocus={() => setIsSearchOpen(true)}
              onBlur={() => setTimeout(() => setIsSearchOpen(false), 150)}
              placeholder={t('editor.searchPlaceholder')}
              className="w-full bg-transparent outline-none text-label font-bold text-brand-dark dark:text-[color:var(--text-main)] placeholder:text-slate-300 dark:placeholder:text-[color:var(--text-muted)]"
            />
          </div>

          {isSearchOpen && searchQuery.trim() && (
            <div className="absolute z-50 mt-2 w-full bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border border-slate-200 rounded-2xl shadow-xl overflow-hidden backdrop-blur-none">
              {searchResults.length === 0 ? (
                <div className="px-4 py-3 text-label font-medium text-slate-300 dark:text-[color:var(--text-muted)]">
                  {t('editor.noResults')}
                </div>
              ) : (
                <div className="max-h-[360px] overflow-auto divide-y divide-slate-50 dark:divide-[color:var(--border-main)]">
                  {searchResults.map((r: any) => (
                    <button
                      key={r.__key}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void goToSearchResult(r)}
                      className="w-full text-left px-4 py-3 hover:bg-[color:var(--bg-input)] dark:hover:bg-[color:var(--bg-input-solid)] transition-colors"
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex flex-col">
                          <div className="text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                            {r.label}
                          </div>
                          {r.subtitle && (
                            <div className="text-caption font-medium text-slate-300 dark:text-[color:var(--text-muted)] mt-0.5">
                              {r.subtitle}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          {r.type === 'category' && (
                            <span className="text-caption font-medium text-slate-300 dark:text-[color:var(--text-muted)]">{t('common.category')}</span>
                          )}
                          {r.type === 'subcategory' && (
                            <span className="text-caption font-medium text-slate-300 dark:text-[color:var(--text-muted)]">{t('editor.subcategory')}</span>
                          )}
                          {r.type === 'item' && (
                            <span className="text-caption font-medium text-slate-300 dark:text-[color:var(--text-muted)]">{t('common.item')}</span>
                          )}
                          {r.isHidden && (
                            <span className="text-caption font-medium text-red-400">{t('common.hidden')}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Package Sections */}
      <div className={ultraCompact ? 'space-y-3' : 'space-y-6'}>
        {/* Renderização da aba de itens ocultos */}
        {showHiddenTab && (
          <div className="bg-white rounded-3xl border-2 border-red-100 shadow-xl shadow-red-900/5 overflow-hidden transition-all duration-300">
            <div className="bg-red-50/50 px-8 py-5 border-b border-red-100 flex justify-between items-center">
              <div className="flex items-center space-x-4">
                <div className="w-8 h-8 bg-red-500 rounded-xl flex items-center justify-center text-white shadow-sm">
                  <EyeOff className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-red-700 text-title font-bold">{t('editor.hiddenItems')}</h3>
                  <p className="text-caption font-medium text-red-400 ">{t('editor.hiddenItemsHint')}</p>
                </div>
              </div>
              <button 
                onClick={() => setShowHiddenTab(false)}
                className="text-red-300 hover:text-red-500 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <div className="p-6">
              {hiddenItems.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <div className="w-12 h-12 bg-slate-50 rounded-2xl flex items-center justify-center mx-auto text-slate-200">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <p className="text-label font-medium text-slate-300 ">{t('editor.noHiddenItems')}</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full">
                    <thead>
                      <tr className="border-b border-slate-100">
                        <th className="pb-3 text-left text-caption font-medium text-slate-400 ">{t('common.item')}</th>
                        <th className="pb-3 text-left text-caption font-medium text-slate-400 ">{t('common.category')}</th>
                        <th className="pb-3 text-right text-caption font-medium text-slate-400 ">{t('common.actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {allPackages
                        .filter((p: any) => hiddenSet.has(Number(p.id)))
                        .map((p: any) => (
                          <tr key={p.id} className="hover:bg-slate-50/50 transition-colors group">
                            <td className="py-4">
                              <div className="font-medium text-brand-dark text-label tracking-tight ">{packageName(p, language)}</div>
                              <div className="text-caption text-slate-400 font-medium ">{p.skillName || p.skill}</div>
                            </td>
                            <td className="py-4">
                    <span className="text-caption bg-slate-100 text-slate-500 px-2 py-1 rounded-lg font-medium ">
                      {catLabelOf(p.categoryName)}
                    </span>
                            </td>
                            <td className="py-4 text-right">
                              <button 
                                type="button"
                                onClick={() => toggleHideItem(p.id)}
                                className="inline-flex items-center space-x-2 bg-emerald-50 text-emerald-600 px-3 py-1.5 rounded-lg text-caption font-medium hover:bg-emerald-600 hover:text-white transition-all"
                              >
                                <Eye className="w-3 h-3" />
                                <span>{t('editor.unhide')}</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        <div className={twoColumns ? 'grid grid-cols-1 min-[1400px]:grid-cols-2 gap-3 items-start' : ''}>
        {categoryColumns.map((columnCats, columnIndex) => (
          <div key={columnIndex} className={twoColumns ? 'contents min-[1400px]:flex min-[1400px]:flex-col min-[1400px]:gap-3 min-w-0' : (ultraCompact ? 'space-y-3' : 'space-y-6')}>
        {columnCats.map((cat: string) => (
          formData[`check_area_${cat}`] === 'on' && (
            <div id={`cat_section_${domSafeId(cat)}`} key={cat} style={twoColumns ? { order: checkedCategories.indexOf(cat) } : undefined} className="min-w-0 scroll-mt-24 bg-white dark:bg-[color:var(--bg-card)] dark:border-[color:var(--border-main)] rounded-3xl border border-slate-300 shadow-sm transition-all duration-300">
              {/* Cabeçalho da CATEGORIA (ex.: Zendesk Support): faixa verde-clara,
                  título em Bebas e total da categoria. Fica preso no topo enquanto
                  a lista da categoria rola, para saber sempre em que seção se está. */}
              <div
                className={`sticky top-[68px] z-20 bg-brand-soft text-brand-soft-fg ${ultraCompact ? 'px-4 py-1.5' : 'px-6 md:px-8 py-4'} flex justify-between items-center gap-4 cursor-pointer select-none group ${collapsedSections[cat] ? 'rounded-3xl' : 'rounded-t-3xl border-b border-slate-300'}`}
                onClick={() => toggleSection(cat)}
              >
                <div className="flex items-center gap-4 min-w-0">
                  <div className={`${ultraCompact ? 'w-7 h-7 rounded-lg' : 'w-10 h-10 rounded-xl'} bg-white flex items-center justify-center text-brand-dark shrink-0`}>
                    <Box className={ultraCompact ? 'w-4 h-4' : 'w-5 h-5'} />
                  </div>
                  <h3 className={`font-heading ${ultraCompact ? 'text-[22px]' : 'text-section'} leading-none text-brand-dark truncate`}>{catLabelOf(cat)}</h3>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  {trainingCategorySet.has(cat) && renderTrainingTierSelect(ultraCompact)}
                  {isPhased && (phaseOf(cat) === 'GOLIVE'
                    ? <span className="hidden md:inline text-caption font-medium text-brand-dark">{t('editor.phaseSplit')}</span>
                    : renderGroupPhaseSelect(cat, null, ultraCompact))}
                  <span className={`font-heading ${ultraCompact ? 'text-[20px]' : 'text-[26px]'} leading-none text-brand-dark tabular-nums`}>{fmtWholeHours(totals.catTotals?.[cat])}</span>
                  <span className={`${ultraCompact ? 'hidden' : 'hidden md:inline'} text-label font-medium text-brand-dark`}>{t('editor.configureItems')}</span>
                  <ChevronDown className={`w-5 h-5 text-brand-dark transition-transform ${collapsedSections[cat] ? '' : 'rotate-180'}`} />
                </div>
              </div>
              
              {!collapsedSections[cat] && (
                <div className={ultraCompact ? 'px-3 pt-1 pb-2' : 'p-6'}>
                  <div className="overflow-x-auto overflow-y-hidden">
                    <table className="min-w-full">
                      <thead>
                        <tr className="border-b border-slate-300 dark:border-[color:var(--border-main)]">
                          <th className="pb-3 text-left text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('common.items')}</th>
                          <th className="pb-3 text-center text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('editor.unitHours')}</th>
                          <th className="pb-3 text-center text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] w-32">{t('common.quantity')}</th>
                          {isPhased && <th className="pb-3 px-2 text-center text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('editor.phaseColumn')}</th>}
                          {!ultraCompact && <th className="pb-3 text-center text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('common.organization')}</th>}
                          <th className="pb-3 text-right text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('editor.manualAdjustment')}</th>
                          <th className="pb-3 text-right text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ">{t('common.subtotal')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50 dark:divide-[color:var(--border-main)]">
                        {trainingCategorySet.has(cat) && (
                          <tr>
                            <td colSpan={(ultraCompact ? 5 : 6) + (isPhased ? 1 : 0)} className={`${ultraCompact ? 'py-1.5' : 'py-3'} text-caption ${trainingTier ? 'text-slate-500 dark:text-[color:var(--text-muted)]' : 'text-amber-700 dark:text-amber-300'}`}>
                              {!trainingTier
                                ? t('editor.trainingTierLegacyHint')
                                : trainingTier === 'handover'
                                  ? t('editor.trainingTierHandoverHint')
                                  : t('editor.trainingTierItemsHint', { tier: t(`trainingTiers.tier_${trainingTier}`) })}
                            </td>
                          </tr>
                        )}
                        {(layoutConfig.subcategoryOrder[cat] || []).map((subcategory) => {
                          // Só itens que aparecem (plano, ocultos, dependência) — os mesmos que contam hora.
                          const orderedPackages = getOrderedPackagesForSubcategory(cat, subcategory)
                            .filter((p: any) => isPackageVisible(p))
                            .filter((p: any) => !hideEmptyLines || isLineFilled(p.id));
                          if (orderedPackages.length === 0) return null;
                          const isRootGroup = subcategory === ROOT_SUBCATEGORY;
                          const adminSubcategories = (layoutConfig.subcategoryOrder[cat] || []).filter((s) => s !== ROOT_SUBCATEGORY);
                          const subcategoryIndex = adminSubcategories.indexOf(subcategory);
                          const subcategoryCollapsed = !isRootGroup && Boolean(collapsedSubcats[subcategoryKey(cat, subcategory)]);
                          const subcategoryHours = orderedPackages.reduce((acc: number, pkg: any) => acc + (Number(totals.itemTotals?.[pkg.id]) || 0), 0);

                          return (
                            <Fragment key={`${cat}_${subcategory}`}>
                              {!isRootGroup && (
                              <tr id={`subcat_${domSafeId(cat)}_${domSafeId(subcategory)}`} key={`${cat}_${subcategory}_header`} className="bg-slate-100 dark:bg-[color:var(--bg-input-solid)] border-t-2 border-slate-300">
                                <td colSpan={(ultraCompact ? 5 : 6) + (isPhased ? 1 : 0)} className="py-3.5 px-4">
                                  <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                                    {/* Cabeçalho da SUBCATEGORIA (ex.: Campos e Formulários) */}
                                    {/* Clicar no nome também recolhe/expande a subcategoria */}
                                    <button
                                      type="button"
                                      onClick={() => toggleSubcategory(cat, subcategory)}
                                      aria-expanded={!subcategoryCollapsed}
                                      className="flex items-center gap-3 min-w-0 text-left"
                                    >
                                      <span aria-hidden className={`w-0 h-0 shrink-0 border-l-[9px] border-l-[color:var(--primary)] border-y-[6px] border-y-transparent transition-transform duration-200 ${subcategoryCollapsed ? '' : 'rotate-90'}`} />
                                      <span className={`${ultraCompact ? 'text-body' : 'text-title'} font-bold text-brand-dark truncate`}>
                                        {subLabelOf(subcategory)}
                                      </span>
                                      <span className="text-label text-slate-500 whitespace-nowrap">
                                        {t('editor.itemCount', { count: orderedPackages.length })}
                                      </span>
                                    </button>
                                    <div className="flex flex-wrap items-center gap-3">
                                      {isPhased && phaseOf(cat) !== 'GOLIVE' && renderGroupPhaseSelect(cat, subcategory, ultraCompact)}
                                      <span className="text-body font-bold text-brand-dark tabular-nums mr-1">{fmtLiveHours(subcategoryHours)}</span>
                                      <button
                                        type="button"
                                        onClick={() => void reorderSubcategory(cat, subcategory, 'up')}
                                        disabled={subcategoryIndex === 0}
                                        className="p-1.5 rounded-lg bg-white dark:bg-[color:var(--bg-card)] dark:text-[color:var(--text-muted)] border border-slate-200 dark:border-[color:var(--border-main)] text-slate-400 hover:text-brand-primary disabled:opacity-30"
                                        title={t('editor.moveSubcategoryUp')}
                                      >
                                        <ChevronDown className="w-3 h-3 rotate-180" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void reorderSubcategory(cat, subcategory, 'down')}
                                        disabled={subcategoryIndex === adminSubcategories.length - 1}
                                        className="p-1.5 rounded-lg bg-white dark:bg-[color:var(--bg-card)] dark:text-[color:var(--text-muted)] border border-slate-200 dark:border-[color:var(--border-main)] text-slate-400 hover:text-brand-primary disabled:opacity-30"
                                        title={t('editor.moveSubcategoryDown')}
                                      >
                                        <ChevronDown className="w-3 h-3" />
                                      </button>
                                      {!ultraCompact && (
                                      <button
                                        type="button"
                                        onClick={() => toggleSubcategory(cat, subcategory)}
                                        aria-expanded={!subcategoryCollapsed}
                                        className="inline-flex items-center gap-1.5 h-8 pl-3 pr-2.5 rounded-full border border-slate-300 bg-white text-label font-medium text-brand-dark hover:border-slate-500 transition-colors"
                                      >
                                        {subcategoryCollapsed ? t('editor.expandSubcategory', 'Expandir') : t('editor.collapseSubcategory', 'Recolher')}
                                        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${subcategoryCollapsed ? '' : 'rotate-180'}`} />
                                      </button>
                                      )}
                                    </div>
                                  </div>
                                </td>
                              </tr>
                              )}

                              {subcategoryCollapsed ? null : (
                                orderedPackages.map((p: any) => {
                                  // Subtotal = o que o cálculo conta para esta linha.
                                  const rowTotal = Number(totals.itemTotals?.[p.id]) || 0;
                                  const rowPrice = priceOf(p);
                                  const currentUnitHours = trainingTier && isTrainingPackage(p)
                                    ? (tierHoursOf(currentTrainingTiers, p.id, trainingTier) ?? 0)
                                    : Number(p.hours) || 0;
                                  const showsOriginalPrice = priceMode === 'original' && Math.abs(rowPrice.hours - currentUnitHours) > 1e-9;
                                  const itemId = String(p.id);
                                  const currentItemOrder = layoutConfig.itemOrder[subcategoryKey(cat, subcategory)] || [];
                                  const itemIndex = currentItemOrder.indexOf(itemId);
                                  const reorderButtons = (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void reorderItemInSubcategory(cat, subcategory, itemId, 'up')}
                                        disabled={itemIndex <= 0}
                                        className="p-1 rounded-md bg-slate-50 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border border-slate-200 text-slate-400 hover:text-brand-primary disabled:opacity-30"
                                        title={t('editor.moveItemUp')}
                                      >
                                        <ChevronDown className="w-3 h-3 rotate-180" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void reorderItemInSubcategory(cat, subcategory, itemId, 'down')}
                                        disabled={itemIndex === -1 || itemIndex >= currentItemOrder.length - 1}
                                        className="p-1 rounded-md bg-slate-50 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-muted)] dark:border-[color:var(--border-main)] border border-slate-200 text-slate-400 hover:text-brand-primary disabled:opacity-30"
                                        title={t('editor.moveItemDown')}
                                      >
                                        <ChevronDown className="w-3 h-3" />
                                      </button>
                                    </>
                                  );

                                  return (
                                    <tr key={p.id} className="hover:bg-slate-50/20 dark:hover:bg-[color:var(--bg-input)] transition-colors group">
                                      <td className={`py-4 pr-4 ${ultraCompact ? 'relative' : ''}`}>
                                        {/* Ultracompacto: nome e skill numa linha só; as setas de ordem
                                            aparecem por cima, no fim da célula, ao passar o mouse. */}
                                        <div className={ultraCompact ? 'flex flex-wrap items-center gap-x-3 gap-y-0.5' : ''}>
                                        <div className="flex items-center space-x-2">
                                          <div className="font-medium text-brand-dark dark:text-[color:var(--text-main)] text-label mb-0.5 tracking-tight ">{packageName(p, language)}</div>
                                          <button
                                            type="button"
                                            onClick={() => toggleHideItem(p.id)}
                                            className="p-1 text-slate-300 dark:text-[color:var(--text-muted)] hover:text-red-500 transition-all"
                                            title={t('editor.hideItem')}
                                          >
                                            <EyeOff className="w-3 h-3" />
                                          </button>
                                          {packageTooltip(p, language) && (
                                            <div className="group/tooltip relative cursor-help">
                                              <div className="w-3 h-3 bg-slate-100 dark:bg-[color:var(--bg-input)] text-slate-400 dark:text-[color:var(--text-muted)] rounded-full flex items-center justify-center text-caption font-medium group-hover/tooltip:bg-brand-primary group-hover/tooltip:text-brand-ink transition-colors">?</div>
                                              <div className="absolute left-full ml-2 top-1/2 -translate-y-1/2 bg-brand-dark text-[color:var(--bg-main)] dark:bg-[color:var(--bg-card)] dark:text-[color:var(--text-main)] dark:border dark:border-[color:var(--border-main)] text-caption font-bold p-3 rounded-xl w-48 shadow-2xl opacity-0 group-hover/tooltip:opacity-100 transition-all pointer-events-none z-50">
                                                {packageTooltip(p, language)}
                                              </div>
                                            </div>
                                          )}
                                        </div>
                                        <div className={`flex items-center space-x-2 ${ultraCompact ? '' : 'mb-1'}`}>
                                          <span className={`text-caption bg-slate-100 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-muted)] text-slate-500 px-2 ${ultraCompact ? 'py-0.5' : 'py-1'} rounded-lg font-medium `}>{p.skillName || p.skill}</span>
                                          {p.dependsOnItemId && (
                                            <span className={`text-caption bg-amber-50 dark:bg-amber-900/30 dark:text-amber-300 text-amber-600 px-2 ${ultraCompact ? 'py-0.5' : 'py-1'} rounded-lg font-medium `}>Dep: {allPackages.find((ap:any) => ap.id === p.dependsOnItemId)?.name}</span>
                                          )}
                                        </div>
                                        {ultraCompact && (
                                          <span className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md bg-white dark:bg-[color:var(--bg-card-solid)] p-0.5 shadow-sm opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto focus-within:opacity-100 focus-within:pointer-events-auto transition-opacity">
                                            {reorderButtons}
                                          </span>
                                        )}
                                        </div>
                                        {!ultraCompact && (
                                        <div className="text-caption text-slate-400 dark:text-[color:var(--text-muted)] font-bold max-w-md leading-relaxed line-clamp-1 opacity-60" title={p.scopeIncluded}>
                                          {p.scopeIncluded}
                                        </div>
                                        )}
                                      </td>
                                      <td className="py-4 text-center text-label font-medium text-slate-400 dark:text-[color:var(--text-main)] ">
                                        <div className={showsOriginalPrice ? 'text-amber-700 dark:text-amber-300' : ''}>{rowPrice.hours}</div>
                                        {!ultraCompact && (
                                        <div className="text-caption font-bold text-slate-300 dark:text-[color:var(--text-muted)] tracking-normal normal-case mt-0.5">
                                          {formatHoursMinutes(rowPrice.hours)}
                                        </div>
                                        )}
                                        {showsOriginalPrice && (
                                          <div className="text-caption font-medium text-amber-600 dark:text-amber-300 mt-0.5" title={t('editor.priceModeOriginal')}>
                                            {t('editor.currentPriceHint', { hours: currentUnitHours })}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-4 px-4">
                                        <div className="flex justify-center">
                                          <NumericInput disabled={readOnly}
                                            mode="integer"
                                            name={`item_${p.id}_qty`}
                                            value={formData[`item_${p.id}_qty`] || ''}
                                            onValueChange={(v) => setFormValue(`item_${p.id}_qty`, v)}
                                            onKeyDown={handleKeyDown}
                                            className={`w-16 bg-slate-50 dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-300 rounded-lg px-2 ${ultraCompact ? 'py-0.5' : 'py-1.5'} text-label font-medium text-center focus:ring-2 focus:ring-brand-primary focus:bg-white dark:focus:bg-[color:var(--bg-card)] outline-none transition-all`}
                                          />
                                        </div>
                                      </td>
                                      {isPhased && (
                                      <td className="py-4 px-2 text-center">
                                        {phaseOf(cat) === 'GOLIVE'
                                          ? <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]" title={t('editor.phaseSplit')}>{t('editor.phaseSplitShort')}</span>
                                          : renderPhaseSelect(itemPhaseOf(p.id), (stored) => setItemPhase(p.id, stored), parseFloat(formData[`item_${p.id}_qty`] || 0) || 0)}
                                      </td>
                                      )}
                                      {!ultraCompact && (
                                      <td className="py-4 text-center">
                                        <div className="flex items-center justify-center gap-2">
                                          {reorderButtons}
                                        </div>
                                      </td>
                                      )}
                                      <td className="py-4 text-right">
                                        <div className="flex items-center justify-end space-x-2">
                                          <label className="flex items-center cursor-pointer group/toggle" title={t('editor.manualAdjustment')}>
                                            <input disabled={readOnly}
                                              type="checkbox"
                                              name={`item_override_check_${p.id}`}
                                              checked={formData[`item_override_check_${p.id}`] === 'on'}
                                              onChange={handleInputChange}
                                              className="sr-only"
                                            />
                                            <div className={`w-6 h-3 rounded-full relative shadow-inner transition-all ${
                                              formData[`item_override_check_${p.id}`] === 'on' ? 'bg-brand-secondary dark:bg-[color:var(--secondary)]' : 'bg-slate-100 dark:bg-[color:var(--bg-input)] dark:border dark:border-[color:var(--border-main)]'
                                            }`}>
                                              <div className={`absolute top-[1px] left-[1px] bg-white dark:bg-[color:var(--bg-card)] rounded-full h-2.5 w-2.5 transition-all ${
                                                formData[`item_override_check_${p.id}`] === 'on' ? 'translate-x-3' : ''
                                              }`} />
                                            </div>
                                            {!ultraCompact && <span className="ml-1.5 text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] group-hover/toggle:text-brand-secondary dark:group-hover/toggle:text-[color:var(--secondary)] transition-colors ">{t('common.manual')}</span>}
                                          </label>
                                          {formData[`item_override_check_${p.id}`] === 'on' && (
                                            <NumericInput disabled={readOnly}
                                              mode="decimal"
                                              name={`item_override_val_${p.id}`}
                                              value={formData[`item_override_val_${p.id}`] || ''}
                                              onValueChange={(v) => setFormValue(`item_override_val_${p.id}`, v)}
                                              placeholder="0.0"
                                              className="w-16 bg-slate-100 dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-lg px-2 py-1 text-label font-medium text-right focus:ring-2 focus:ring-brand-secondary outline-none"
                                            />
                                          )}
                                        </div>
                                      </td>
                                      <td className="py-4 text-right font-medium text-brand-dark dark:text-[color:var(--text-main)] text-label ">
                                        <div>{rowTotal.toFixed(1)}</div>
                                        {!ultraCompact && (
                                        <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] tracking-normal normal-case mt-0.5">
                                          {formatHoursMinutes(rowTotal)}
                                        </div>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </Fragment>
                          );
                        })}
                        
                        {trainingCategorySet.has(cat) && trainingTier === 'handover' && renderHandoverRows()}

                        {hideEmptyLines
                          && !(trainingCategorySet.has(cat) && trainingTier === 'handover')
                          && !(layoutConfig.subcategoryOrder[cat] || []).some((sub) => getOrderedPackagesForSubcategory(cat, sub).some((p: any) => isPackageVisible(p) && isLineFilled(p.id)))
                          && !customPackages.some((cp) => cp.category === cat) && (
                          <tr>
                            <td colSpan={(ultraCompact ? 5 : 6) + (isPhased ? 1 : 0)} className="py-4 text-center text-label text-slate-500">
                              {t('editor.noFilledLines')}{' '}
                              <button type="button" onClick={() => updateEditorView({ hideEmpty: false })} className="font-medium text-brand-primary hover:underline">
                                {t('editor.showEmptyLines')}
                              </button>
                            </td>
                          </tr>
                        )}

                        {/* Custom Packages Rows */}
                        {customPackages.filter(cp => cp.category === cat).map(pkg => {
                          const qty = parseFloat(pkg.qty || 0);
                          const hours = parseFloat(pkg.hours || 0);
                          const total = pkg.overrideCheck ? parseFloat(pkg.overrideVal || 0) : qty * hours;

                          return (
                            <tr key={pkg.id} className="bg-white hover:bg-slate-50/20 transition-colors">
                              <td className="py-4 text-body align-top pr-4">
                                <input disabled={readOnly} 
                                  type="text" 
                                  value={pkg.name}
                                  onChange={(e) => updateCustomPackage(pkg.id, 'name', e.target.value)}
                                  placeholder={t('editor.customPackageName')} 
                                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-label mb-2 font-medium text-brand-dark focus:ring-2 focus:ring-brand-primary outline-none transition-all"
                                />
                                <div className="flex items-center space-x-2 mb-2">
                                  <select disabled={readOnly} 
                                    value={pkg.skill}
                                    onChange={(e) => updateCustomPackage(pkg.id, 'skill', e.target.value)}
                                    className="bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-caption font-medium tracking-tight outline-none focus:ring-1 focus:ring-brand-primary"
                                  >
                                    <option value="Implantação">{t('editor.skillImplementation')}</option>
                                    <option value="GP">{t('editor.skillGP')}</option>
                                    <option value="Solution Design">{t('editor.skillSolutionDesign')}</option>
                                    <option value="Desenvolvimento">{t('editor.skillDevelopment')}</option>
                                    <option value="Design">{t('editor.skillDesign')}</option>
                                  </select>
                                </div>
                                <div className="flex space-x-2">
                                  <textarea disabled={readOnly} 
                                    value={pkg.scopeIn}
                                    onChange={(e) => updateCustomPackage(pkg.id, 'scopeIn', e.target.value)}
                                    placeholder={t('editor.included')} rows={1} 
                                    className="text-caption font-bold w-1/2 bg-white border border-slate-300 rounded-lg p-2 focus:ring-1 focus:ring-brand-primary outline-none transition-all"
                                  />
                                  <textarea disabled={readOnly} 
                                    value={pkg.scopeOut}
                                    onChange={(e) => updateCustomPackage(pkg.id, 'scopeOut', e.target.value)}
                                    placeholder={t('editor.notIncluded')} rows={1} 
                                    className="text-caption font-bold w-1/2 bg-white border border-slate-300 rounded-lg p-2 focus:ring-1 focus:ring-brand-primary outline-none transition-all"
                                  />
                                </div>
                              </td>
                              <td className="py-4 text-label align-top text-center pt-6 font-medium text-slate-400 dark:text-[color:var(--text-main)]">
                                <NumericInput disabled={readOnly}
                                  mode="decimal"
                                  value={pkg.hours || ''}
                                  onValueChange={(v) => updateCustomPackage(pkg.id, 'hours', v)}
                                  placeholder="0.0" 
                                  className="w-16 bg-white dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-lg px-2 py-1.5 text-label font-medium text-center focus:ring-2 focus:ring-brand-primary dark:focus:bg-[color:var(--bg-card)] outline-none"
                                />
                              </td>
                              <td className="py-4 text-label align-top text-center pt-6">
                                <NumericInput disabled={readOnly}
                                  mode="integer"
                                  value={pkg.qty || ''}
                                  onValueChange={(v) => updateCustomPackage(pkg.id, 'qty', v)}
                                  className="w-16 bg-white dark:bg-[color:var(--bg-input-solid)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-lg px-2 py-1.5 text-label font-medium text-center focus:ring-2 focus:ring-brand-primary dark:focus:bg-[color:var(--bg-card)] outline-none"
                                />
                              </td>
                              {isPhased && (
                              <td className="py-4 px-2 text-center align-top pt-6">
                                {phaseOf(cat) === 'GOLIVE'
                                  ? <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]" title={t('editor.phaseSplit')}>{t('editor.phaseSplitShort')}</span>
                                  : renderPhaseSelect(pkg.phase, (stored) => updateCustomPackage(pkg.id, 'phase', stored), parseFloat(String(pkg.qty ?? 0)) || 0)}
                              </td>
                              )}
                              {!ultraCompact && (
                              <td className="py-4 text-center align-top pt-6">
                                <span className="inline-flex px-3 py-1 rounded-lg bg-slate-50 border border-slate-200 text-caption font-medium text-slate-400">
                                  {t('common.custom')}
                                </span>
                              </td>
                              )}
                              <td className="py-4 text-label align-top text-right pt-6">
                                <div className="flex items-center justify-end space-x-2">
                                  <label className="flex items-center cursor-pointer group/toggle">
                                    <input disabled={readOnly} 
                                      type="checkbox" 
                                      checked={pkg.overrideCheck}
                                      onChange={(e) => updateCustomPackage(pkg.id, 'overrideCheck', e.target.checked)}
                                      className="sr-only"
                                    />
                                    <div className={`w-7 h-3.5 rounded-full relative transition-all ${
                                      pkg.overrideCheck ? 'bg-brand-secondary' : 'bg-slate-200'
                                    }`}>
                                      <div className={`absolute top-[2px] left-[2px] bg-white rounded-full h-2.5 w-2.5 transition-all ${
                                        pkg.overrideCheck ? 'translate-x-3.5' : ''
                                      }`} />
                                    </div>
                                    <span className="ml-2 text-caption font-medium text-slate-400 group-hover/toggle:text-brand-secondary transition-colors ">{t('common.manual')}</span>
                                  </label>
                                  {pkg.overrideCheck && (
                                    <NumericInput disabled={readOnly}
                                      mode="decimal"
                                      value={pkg.overrideVal || ''}
                                      onValueChange={(v) => updateCustomPackage(pkg.id, 'overrideVal', v)}
                                      placeholder={t('common.total')} 
                                      className="w-16 bg-slate-100 border border-slate-200 rounded-lg px-2 py-1.5 text-label font-medium text-right focus:ring-2 focus:ring-brand-secondary outline-none"
                                    />
                                  )}
                                  <button data-ro-hide 
                                    type="button" 
                                    onClick={() => {
                                      if(confirm(t('editor.confirmRemove'))) {
                                        removeCustomPackage(pkg.id);
                                      }
                                    }}
                                    className="p-1.5 text-slate-300 hover:text-red-500 transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                              <td className="py-4 text-body font-bold text-brand-dark align-top pt-6 text-right ">
                                {total.toFixed(1)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  
                  <div className={`${ultraCompact ? 'mt-2 pt-2' : 'mt-6 pt-4'} border-t border-slate-50 dark:border-[color:var(--border-main)]`}>
                    <button data-ro-hide 
                      type="button" 
                      onClick={() => addCustomPackage(cat)}
                      className="inline-flex items-center px-5 py-2.5 rounded-xl bg-brand-dark dark:bg-[color:var(--primary)] dark:text-brand-ink text-[color:var(--bg-main)] text-caption font-medium hover:opacity-90 dark:hover:opacity-90 transition-all group shadow-md"
                    >
                      <div className="w-5 h-5 bg-brand-primary/20 dark:bg-white/20 rounded-lg flex items-center justify-center mr-2 group-hover:scale-105 transition-transform">
                        <Plus className="w-3 h-3 text-brand-primary dark:text-white" />
                      </div>
                      {t('editor.newItem')}
                    </button>
                  </div>

                  {cat === MARKETPLACE_CATEGORY && (
                    <div className="mt-8 space-y-6 pt-6 border-t-2 border-slate-50">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-3">
                          <div className="bg-brand-primary/10 p-2 rounded-xl text-brand-primary">
                            <Plus className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-label font-medium text-brand-dark">{t('editor.marketplaceApps')}</h4>
                            <p className="text-caption font-medium text-slate-400 ">{t('editor.marketplaceFlatNote')}</p>
                          </div>
                        </div>
                        <button data-ro-hide 
                          type="button"
                          onClick={addMarketplaceApp}
                          className="bg-brand-primary text-brand-ink px-4 py-2 rounded-xl text-caption font-medium hover:opacity-90 transition-all flex items-center space-x-2 shadow-lg shadow-green-900/10"
                        >
                          <Plus className="w-3 h-3" />
                          <span>{t('editor.addAnotherApp')}</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {marketplaceApps.map((app) => (
                          <div key={app.id} className="bg-slate-50/50 border border-slate-200 p-4 rounded-2xl flex items-start space-x-4 relative group">
                            <div className="flex-1 space-y-3">
                              <div className="space-y-1">
                                <label className="text-caption font-medium text-slate-400 ml-1">{t('editor.appName')}</label>
                                <input disabled={readOnly} 
                                  type="text"
                                  value={app.name}
                                  onChange={(e) => updateMarketplaceApp(app.id, 'name', e.target.value)}
                                  placeholder={t('editor.appNamePlaceholder')}
                                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-label font-medium text-brand-dark focus:ring-2 focus:ring-brand-primary outline-none transition-all"
                                />
                              </div>
                              <div className="space-y-1">
                                <label className="text-caption font-medium text-slate-400 ml-1">{t('editor.marketplaceLink')}</label>
                                <input disabled={readOnly} 
                                  type="url"
                                  value={app.link}
                                  onChange={(e) => updateMarketplaceApp(app.id, 'link', e.target.value)}
                                  placeholder="https://zendesk.com/marketplace/..."
                                  className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-label font-medium text-brand-dark focus:ring-2 focus:ring-brand-primary outline-none transition-all"
                                />
                              </div>
                              {isPhased && (
                                <div className="space-y-1">
                                  <label className="block text-caption font-medium text-slate-400 ml-1">{t('editor.phaseColumn')}</label>
                                  {renderPhaseSelect(app.phase, (stored) => updateMarketplaceApp(app.id, 'phase', stored))}
                                </div>
                              )}
                            </div>
                            <button data-ro-hide 
                              type="button"
                              onClick={() => removeMarketplaceApp(app.id)}
                              className="mt-6 p-2 text-slate-300 hover:text-red-500 transition-colors bg-white rounded-lg border border-slate-200 shadow-sm"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <div className="absolute top-4 right-14 bg-brand-primary/10 text-brand-primary px-2 py-0.5 rounded text-caption font-medium ">
                              {t('editor.flat5h')}
                            </div>
                          </div>
                        ))}
                      </div>
                      
                      {marketplaceApps.length > 0 && (
                        <div className="flex justify-end pt-2">
                          <div className="bg-brand-dark text-[color:var(--bg-main)] px-4 py-2 rounded-xl flex items-center space-x-3">
                            <span className="text-caption font-medium ">{t('editor.marketplaceFlatTotal')}</span>
                            <span className="text-body font-bold text-brand-accent">{marketplaceApps.length * 5}H</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        ))}
          </div>
        ))}
        </div>
      </div>

      {/* AI Agents exige serviço gerenciado: alerta fixo acima do Resumo de Horas */}
      {temAiAgents && (
        <div role="alert" className="mt-12 bg-red-50 dark:bg-red-900/20 border-2 border-red-400 dark:border-red-700 rounded-3xl px-6 py-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          <div>
            <p className="text-label font-bold text-red-800 dark:text-red-200">{t('editor.aiAgentsManagedTitle')}</p>
            <p className="text-label text-red-700 dark:text-red-300">{t('editor.aiAgentsManagedText')}</p>
          </div>
        </div>
      )}

      {/* Totals & Calculations Summary */}
      <div id="resumo-horas" className={`scroll-mt-24 bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border-2 border-brand-primary p-6 md:p-8 rounded-3xl shadow-xl ${temAiAgents ? 'mt-4' : 'mt-12'}`}>
        <div className="max-w-7xl mx-auto flex flex-col space-y-8">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-brand-dark dark:text-[color:var(--text-main)] font-heading text-section leading-none">
              {t('editor.summaryOf')} <span className="text-brand-primary dark:text-[color:var(--primary)]">{t('editor.summaryOfHours')}</span>
            </h2>
          </div>

          {/* Skill Breakdown · 3 colunas: Implantação | SD | GP/DEV/DESIGN */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 pb-4 border-b border-slate-100 dark:border-[color:var(--border-main)]">
            {/* Coluna 1: Implantação (altura total) */}
            <SkillCard skill="Implantação" totals={totals} percents={percents} overrides={overrides} variables={variables} setPercents={setPercents} setOverrides={setOverrides} readOnly={readOnly} />

            {/* Coluna 2: Solution Design (altura total) */}
            <SkillCard skill="Solution Design" totals={totals} percents={percents} overrides={overrides} variables={variables} setPercents={setPercents} setOverrides={setOverrides} readOnly={readOnly} />

            {/* Coluna 3: GP + Desenvolvimento + Design (stack vertical */}
            <div className="flex flex-col gap-5">
              <SkillCard skill="GP" totals={totals} percents={percents} overrides={overrides} variables={variables} setPercents={setPercents} setOverrides={setOverrides} readOnly={readOnly} compact />
              <SkillCard skill="Desenvolvimento" totals={totals} percents={percents} overrides={overrides} variables={variables} setPercents={setPercents} setOverrides={setOverrides} readOnly={readOnly} compact />
              <SkillCard skill="Design" totals={totals} percents={percents} overrides={overrides} variables={variables} setPercents={setPercents} setOverrides={setOverrides} readOnly={readOnly} compact />
              {/* Skills cadastradas no Admin além das cinco padrão (ou item sem skill):
                  as horas delas contam no total, então aparecem aqui. */}
              {extraSkills.map((skill) => (
                <SkillCard key={skill} skill={skill} totals={totals} percents={percents} overrides={overrides} variables={variables} setPercents={setPercents} setOverrides={setOverrides} readOnly={readOnly} compact />
              ))}
            </div>
          </div>

          {/* Total Geral · alinhado conforme wireframe */}
          <div className="flex items-end justify-end gap-4 flex-wrap">
            {/* Buffer de região (Brasil): discriminado antes do total, que já o inclui. */}
            {totals.bufferVal > 0 && (
              <div className="w-full md:w-auto md:min-w-[340px] rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-900/20 px-6 py-4 space-y-1.5 tabular-nums">
                <div className="flex items-baseline justify-between gap-6 text-label text-slate-600 dark:text-[color:var(--text-muted)]">
                  <span>{t('editor.totalBeforeBuffer')}</span>
                  <span className="font-medium">{Math.round(totals.totalBeforeBuffer)}h</span>
                </div>
                <div className="flex items-baseline justify-between gap-6 text-label font-bold text-amber-700 dark:text-amber-300">
                  <span>{t('editor.regionBufferLine', { pct: fmtPct(totals.bufferPct) })}</span>
                  <span>+{Number(totals.bufferVal).toFixed(1)}h</span>
                </div>
              </div>
            )}
            <div className="w-full md:w-auto md:min-w-[340px]">
              <div className={`
                rounded-2xl border-2 border-brand-primary
                px-6 md:px-10 py-5 md:py-7
                bg-white dark:bg-[color:var(--bg-card)]
                flex items-center justify-between gap-4
              `}>
                <div>
                  <p className="text-label font-medium text-brand-primary dark:text-[color:var(--primary)] mb-1">{t('editor.grandTotal')}</p>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-brand-primary dark:text-[color:var(--primary)] font-heading text-kpi leading-none tabular-nums">
                    {Math.round(totals.grandTotal).toFixed(0)}
                  </span>
                  <span className="text-label font-medium text-brand-primary dark:text-[color:var(--primary)] mb-1">{t('common.hours')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ---------------- Detalhamento por Categoria / Subcategoria ----------------
          Fica DEPOIS do Resumo de Horas: o número que fecha a conversa é o total
          geral, e o detalhamento existe para explicá-lo — não para antecedê-lo.
          Continua recolhido por padrão. */}
      <div className="bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border border-slate-200 rounded-3xl shadow-lg mt-12 overflow-hidden">
        <button
          type="button"
          onClick={() => setCategoryBreakdownOpen((v) => !v)}
          aria-expanded={categoryBreakdownOpen}
          className="w-full flex items-center justify-between gap-4 px-6 md:px-8 py-6 text-left hover:bg-slate-50/60 dark:hover:bg-[color:var(--bg-input)] transition-colors"
        >
          <div className="min-w-0">
            <h2 className="text-brand-dark dark:text-[color:var(--text-main)] leading-none text-title font-bold">
              {t('editor.categoryBreakdown')}
            </h2>
            <p className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] mt-1.5">
              {t('editor.categoryBreakdownHint')}
            </p>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <div className="text-right">
              <div className="text-brand-primary dark:text-[color:var(--primary)] font-heading text-[22px] tabular-nums leading-none">
                {breakdownGrand.toFixed(1)}<span className="text-label ml-0.5">h</span>
              </div>
              <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-0.5">
                {formatHoursMinutes(breakdownGrand)}
              </div>
            </div>
            <ChevronRight
              className={`w-5 h-5 text-slate-400 transition-transform ${categoryBreakdownOpen ? 'rotate-90' : ''}`}
            />
          </div>
        </button>

        {categoryBreakdownOpen && (
          <div className="px-6 md:px-8 pb-8 animate-in fade-in slide-in-from-top-2 duration-300">
            {/* Toggle: somar as horas proporcionais de Discovery, GP e Validação */}
            <div className="mb-5 rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50/60 dark:bg-[color:var(--bg-card)] px-4 py-3.5">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <span className="min-w-0">
                  <span className="block text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.includeProportionalVariables')}
                  </span>
                  <span className="block text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-1 leading-relaxed">
                    {t('editor.includeProportionalVariablesHint')}
                  </span>
                </span>
                <span className="shrink-0 inline-flex items-center pt-0.5">
                  <input
                    type="checkbox"
                    checked={breakdownWithVariables}
                    onChange={(e) => setBreakdownWithVariables(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="relative w-11 h-6 bg-slate-200 dark:bg-[color:var(--bg-input-solid)] rounded-full peer peer-focus:ring-2 peer-focus:ring-brand-primary peer-checked:brand-bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:start-[2px] after:bg-white after:border after:border-slate-300 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white" />
                </span>
              </label>

              {breakdownWithVariables && (
                <div className="mt-3.5 pt-3.5 border-t border-slate-200 dark:border-[color:var(--border-main)] grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                    <div
                      key={col.key}
                      className={`rounded-xl border px-3 py-2.5 ${col.chipClass}`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={`w-1.5 h-1.5 rounded-full ${col.dotClass}`} />
                        <span className="text-caption font-medium opacity-80">
                          {t(col.labelKey)} · {col.key === 'drn' ? totals.drnPct : col.key === 'discovery' && totals.discoveryMode === 'sd' ? 0 : percents[col.key]}%
                        </span>
                      </div>
                      <div className="text-body font-bold tabular-nums mt-1">
                        {categoryBreakdown.varTotals[col.key].toFixed(1)}h
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {categoryBreakdown.rows.length === 0 ? (
              <div className="py-8 text-center text-label font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                {t('editor.categoryBreakdownEmpty')}
              </div>
            ) : (
              <>
                <div className="flex justify-end gap-3 mb-3">
                  <button
                    type="button"
                    onClick={() => setOpenBreakdownCats(Object.fromEntries(categoryBreakdown.rows.map((r) => [r.cat, true])))}
                    className="text-caption font-medium text-slate-400 hover:text-brand-primary transition-colors"
                  >
                    {t('editor.expandAll')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenBreakdownCats({})}
                    className="text-caption font-medium text-slate-400 hover:text-brand-primary transition-colors"
                  >
                    {t('editor.collapseAll')}
                  </button>
                </div>

                {/* Cabeçalho de colunas: os números passam a ter NOME. Antes as
                    parcelas de Discovery/Validação/GP eram só três valores
                    coloridos empilhados à direita, legíveis apenas contra a
                    legenda do toggle. */}
                <div className={`hidden md:grid ${breakdownGridClass} gap-x-4 px-4 pb-2 mb-1 border-b border-slate-200 dark:border-[color:var(--border-main)]`}>
                  <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                    {t('editor.breakdownColCategory')}
                  </span>
                  <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                    {t('editor.breakdownColShare')}
                  </span>
                  {breakdownWithVariables && (
                    <>
                      <span className="text-right text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                        {t('editor.breakdownColBase')}
                      </span>
                      {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                        <span key={col.key} className={`text-right text-caption font-medium ${col.textClass}`}>
                          {t(col.shortKey)}
                        </span>
                      ))}
                    </>
                  )}
                  <span className="text-right text-caption font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.breakdownColTotal')}
                  </span>
                </div>

                <div className="space-y-1.5">
                  {categoryBreakdown.rows.map((row) => {
                    const isOpen = Boolean(openBreakdownCats[row.cat]);
                    const rowValue = breakdownWithVariables ? row.totalWithVariables : row.total;
                    const share = breakdownGrand > 0 ? (rowValue / breakdownGrand) * 100 : 0;
                    return (
                      <div key={row.cat} className="rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setOpenBreakdownCats((prev) => ({ ...prev, [row.cat]: !prev[row.cat] }))}
                          aria-expanded={isOpen}
                          className={`w-full md:grid ${breakdownGridClass} gap-x-4 items-center flex flex-wrap justify-between px-4 py-3 bg-slate-50/70 dark:bg-[color:var(--bg-card)] hover:bg-slate-100/70 dark:hover:bg-[color:var(--bg-input-solid)] transition-colors text-left`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ChevronRight className={`w-3.5 h-3.5 shrink-0 text-slate-400 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                            <span className="text-label font-medium tracking-tight text-brand-dark dark:text-[color:var(--text-main)] truncate">
                              {catLabelOf(row.cat)}
                            </span>
                            <span className="shrink-0 text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)]">
                              {t('editor.breakdownSubcategories', { count: row.subs.length })}
                            </span>
                          </div>

                          {/* Barra de participação: ocupa o espaço vazio do meio e
                              torna a proporção legível sem ler número nenhum. */}
                          <div className="hidden md:flex items-center gap-2 min-w-0">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-200 dark:bg-[color:var(--bg-input-solid)] overflow-hidden">
                              <div
                                className="h-full rounded-full brand-bg-primary"
                                style={{ width: `${Math.min(100, Math.max(0, share))}%` }}
                              />
                            </div>
                            <span className="shrink-0 w-9 text-right text-caption font-medium tabular-nums text-slate-400 dark:text-[color:var(--text-muted)]">
                              {share.toFixed(0)}%
                            </span>
                          </div>

                          {breakdownWithVariables && (
                            <>
                              <BreakdownCell value={row.total} labelKey="editor.breakdownColBase" muted />
                              {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                                <BreakdownCell
                                  key={col.key}
                                  value={row.contrib[col.key]}
                                  labelKey={col.shortKey}
                                  prefix="+"
                                  className={col.textClass}
                                />
                              ))}
                            </>
                          )}

                          <div className="text-right shrink-0">
                            <div className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)] tabular-nums leading-none">
                              {rowValue.toFixed(1)}<span className="text-caption ml-0.5">h</span>
                            </div>
                            <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-0.5">
                              {formatHoursMinutes(rowValue)}
                            </div>
                          </div>
                        </button>

                        {isOpen && (
                          <div className="divide-y divide-slate-100 dark:divide-[color:var(--border-main)]">
                            {row.subs.map(({ sub, hours, contrib, hoursWithVariables }) => {
                              const subValue = breakdownWithVariables ? hoursWithVariables : hours;
                              const subShare = row.total > 0 ? (hours / row.total) * 100 : 0;
                              return (
                                <div
                                  key={sub}
                                  className={`md:grid ${breakdownGridClass} gap-x-4 items-center flex flex-wrap justify-between px-4 py-2.5 md:pl-10`}
                                >
                                  <span className="text-label font-bold text-slate-500 dark:text-[color:var(--text-muted)] truncate">
                                    {subLabelOf(sub)}
                                  </span>

                                  <div className="hidden md:flex items-center gap-2 min-w-0">
                                    <div className="h-1 flex-1 rounded-full bg-slate-100 dark:bg-[color:var(--bg-input-solid)] overflow-hidden">
                                      <div
                                        className="h-full rounded-full bg-slate-300 dark:bg-[color:var(--bg-input-solid)]"
                                        style={{ width: `${Math.min(100, Math.max(0, subShare))}%` }}
                                      />
                                    </div>
                                    <span className="shrink-0 w-9 text-right text-caption font-bold tabular-nums text-slate-300 dark:text-[color:var(--text-muted)]">
                                      {subShare.toFixed(0)}%
                                    </span>
                                  </div>

                                  {breakdownWithVariables && (
                                    <>
                                      <BreakdownCell value={hours} labelKey="editor.breakdownColBase" muted small />
                                      {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                                        <BreakdownCell
                                          key={col.key}
                                          value={contrib[col.key]}
                                          labelKey={col.shortKey}
                                          prefix="+"
                                          className={col.textClass}
                                          small
                                        />
                                      ))}
                                    </>
                                  )}

                                  <div className="text-right shrink-0">
                                    <div className="text-label font-medium text-brand-dark dark:text-[color:var(--text-main)] tabular-nums leading-none">
                                      {subValue.toFixed(1)}<span className="text-caption ml-0.5">h</span>
                                    </div>
                                    <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-0.5">
                                      {formatHoursMinutes(subValue)}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Rodapé de fechamento: o detalhamento tem de bater com o resumo,
                    e agora o leitor consegue conferir isso sem somar linha a linha. */}
                <div className={`hidden md:grid ${breakdownGridClass} gap-x-4 items-center px-4 pt-3 mt-2 border-t-2 border-brand-primary/30`}>
                  <span className="text-caption font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.breakdownTotalLabel')}
                  </span>
                  <span />
                  {breakdownWithVariables && (
                    <>
                      <BreakdownCell value={categoryBreakdown.grand} labelKey="editor.breakdownColBase" muted />
                      {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                        <BreakdownCell
                          key={col.key}
                          value={categoryBreakdown.varTotals[col.key]}
                          labelKey={col.shortKey}
                          prefix="+"
                          className={col.textClass}
                        />
                      ))}
                    </>
                  )}
                  <span className="text-right text-body font-bold text-brand-primary dark:text-[color:var(--primary)] tabular-nums ">
                    {breakdownGrand.toFixed(1)}h
                  </span>
                </div>
                {totals.bufferVal > 0 && (
                  <div className="hidden md:flex items-center justify-between gap-4 px-4 pt-2 text-caption font-medium text-amber-700 dark:text-amber-300 tabular-nums">
                    <span>{t('editor.regionBufferLine', { pct: fmtPct(totals.bufferPct) })} · {t('editor.regionBufferBreakdownNote')}</span>
                    <span>+{Number(totals.bufferVal).toFixed(1)}h · {t('editor.totalWithBuffer')} {(categoryBreakdown.grandWithVariables + Number(totals.bufferVal)).toFixed(1)}h</span>
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* ---------------- Detalhamento por Categoria por Fase ----------------
          Só com 2 ou mais fases. Mesmas categorias e mesmo rateio do
          detalhamento acima; cada coluna é uma fase e o rodapé dá o total de
          cada fase. A soma das colunas fecha com o total de cada categoria. */}
      {isPhased && phaseBreakdown && (
        <div className="bg-white dark:bg-[color:var(--bg-card-solid)] dark:border dark:border-[color:var(--border-main)] border border-slate-200 rounded-3xl shadow-lg mt-6 overflow-hidden">
          <button
            type="button"
            onClick={() => setPhaseBreakdownOpen((v) => !v)}
            aria-expanded={phaseBreakdownOpen}
            className="w-full flex items-center justify-between gap-4 px-6 md:px-8 py-6 text-left hover:bg-slate-50/60 dark:hover:bg-[color:var(--bg-input)] transition-colors"
          >
            <div className="min-w-0">
              <h2 className="text-brand-dark dark:text-[color:var(--text-main)] leading-none text-title font-bold">
                {t('editor.phaseBreakdown')}
              </h2>
              <p className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] mt-1.5">
                {t('editor.phaseBreakdownShortHint', { count: phaseCount })}
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="text-right">
                <div className="text-brand-primary dark:text-[color:var(--primary)] font-heading text-[22px] tabular-nums leading-none">
                  {breakdownGrand.toFixed(1)}<span className="text-label ml-0.5">h</span>
                </div>
                <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-0.5">
                  {formatHoursMinutes(breakdownGrand)}
                </div>
              </div>
              <ChevronRight className={`w-5 h-5 text-slate-400 transition-transform ${phaseBreakdownOpen ? 'rotate-90' : ''}`} />
            </div>
          </button>

          {phaseBreakdownOpen && (
          <div className="px-6 md:px-8 pb-8 animate-in fade-in slide-in-from-top-2 duration-300">
            <div className="mb-5 rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50/60 dark:bg-[color:var(--bg-card)] px-4 py-3.5">
              <label className="flex items-start justify-between gap-4 cursor-pointer">
                <span className="min-w-0">
                  <span className="block text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.includeProportionalVariables')}
                  </span>
                  <span className="block text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-1 leading-relaxed">
                    {t('editor.phaseBreakdownHint')}
                  </span>
                </span>
                <span className="shrink-0 inline-flex items-center pt-0.5">
                  <input
                    type="checkbox"
                    checked={breakdownWithVariables}
                    onChange={(e) => setBreakdownWithVariables(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="relative w-11 h-6 bg-slate-200 dark:bg-[color:var(--bg-input-solid)] rounded-full peer peer-focus:ring-2 peer-focus:ring-brand-primary peer-checked:brand-bg-primary transition-colors after:content-[''] after:absolute after:top-0.5 after:start-[2px] after:bg-white after:border after:border-slate-300 after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:after:translate-x-full peer-checked:after:border-white" />
                </span>
              </label>
            </div>
            {/* Abas: "Todas as fases" (matriz categoria × fase) ou uma fase só,
                com Discovery, Validação, GP e DRN no mesmo formato do
                detalhamento por categoria. */}
            <p className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] mb-2">
              {t('editor.phaseViewHint')}
            </p>
            <div role="tablist" className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 mb-5">
              {[{ phase: 0, value: breakdownGrand }, ...phaseBreakdown.phases.map((p) => ({
                phase: p.phase,
                value: breakdownWithVariables ? p.totalWithVariables : p.total,
              }))].map(({ phase, value }) => {
                const active = (selectedPhaseBucket ? selectedPhaseBucket.phase : 0) === phase;
                return (
                  <button
                    key={phase}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setPhaseView(phase)}
                    className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${
                      active
                        ? 'border-brand-primary bg-brand-primary/10 dark:bg-[color:var(--bg-input-solid)]'
                        : 'border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50/60 dark:bg-[color:var(--bg-card)] hover:border-slate-400'
                    }`}
                  >
                    <div className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)]">
                      {phase === 0 ? t('editor.phaseViewAll') : t('editor.phaseLabel', { n: phase })}
                    </div>
                    <div className="text-body font-bold tabular-nums text-brand-dark dark:text-[color:var(--text-main)] mt-1">
                      {value.toFixed(1)}h
                    </div>
                    <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)]">
                      {formatHoursMinutes(value)}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedPhaseBucket ? (
              <>
                <div className={`hidden md:grid ${breakdownGridClass} gap-x-4 px-4 pb-2 mb-1 border-b border-slate-200 dark:border-[color:var(--border-main)]`}>
                  <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                    {t('editor.breakdownColCategory')}
                  </span>
                  <span className="text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                    {t('editor.breakdownColShare')}
                  </span>
                  {breakdownWithVariables && (
                    <>
                      <span className="text-right text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                        {t('editor.breakdownColBase')}
                      </span>
                      {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                        <span key={col.key} className={`text-right text-caption font-medium ${col.textClass}`}>
                          {t(col.shortKey)}
                        </span>
                      ))}
                    </>
                  )}
                  <span className="text-right text-caption font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.breakdownColTotal')}
                  </span>
                </div>

                {selectedPhaseBucket.rows.length === 0 ? (
                  <div className="py-8 text-center text-label font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                    {t('editor.phaseNoHours')}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {selectedPhaseBucket.rows.map((row) => {
                      const phaseValue = breakdownWithVariables ? selectedPhaseBucket.totalWithVariables : selectedPhaseBucket.total;
                      const rowValue = breakdownWithVariables ? row.totalWithVariables : row.total;
                      const share = phaseValue > 0 ? (rowValue / phaseValue) * 100 : 0;
                      return (
                        <div
                          key={row.cat}
                          className={`md:grid ${breakdownGridClass} gap-x-4 items-center flex flex-wrap justify-between px-4 py-3 rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50/70 dark:bg-[color:var(--bg-card)]`}
                        >
                          <span className="text-label font-medium tracking-tight text-brand-dark dark:text-[color:var(--text-main)] truncate">
                            {catLabelOf(row.cat)}
                          </span>
                          <div className="hidden md:flex items-center gap-2 min-w-0">
                            <div className="h-1.5 flex-1 rounded-full bg-slate-200 dark:bg-[color:var(--bg-input-solid)] overflow-hidden">
                              <div className="h-full rounded-full brand-bg-primary" style={{ width: `${Math.min(100, Math.max(0, share))}%` }} />
                            </div>
                            <span className="shrink-0 w-9 text-right text-caption font-medium tabular-nums text-slate-400 dark:text-[color:var(--text-muted)]">
                              {share.toFixed(0)}%
                            </span>
                          </div>
                          {breakdownWithVariables && (
                            <>
                              <BreakdownCell value={row.total} labelKey="editor.breakdownColBase" muted />
                              {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                                <BreakdownCell key={col.key} value={row.contrib[col.key]} labelKey={col.shortKey} prefix="+" className={col.textClass} />
                              ))}
                            </>
                          )}
                          <div className="text-right shrink-0">
                            <div className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)] tabular-nums leading-none">
                              {rowValue.toFixed(1)}<span className="text-caption ml-0.5">h</span>
                            </div>
                            <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] mt-0.5">
                              {formatHoursMinutes(rowValue)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className={`hidden md:grid ${breakdownGridClass} gap-x-4 items-center px-4 pt-3 mt-2 border-t-2 border-brand-primary/30`}>
                  <span className="text-caption font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.phaseBreakdownTotal')}
                  </span>
                  <span />
                  {breakdownWithVariables && (
                    <>
                      <BreakdownCell value={selectedPhaseBucket.total} labelKey="editor.breakdownColBase" muted />
                      {BREAKDOWN_VARIABLE_COLUMNS.map((col) => (
                        <BreakdownCell key={col.key} value={selectedPhaseBucket.contrib[col.key]} labelKey={col.shortKey} prefix="+" className={col.textClass} />
                      ))}
                    </>
                  )}
                  <span className="text-right text-body font-bold text-brand-primary dark:text-[color:var(--primary)] tabular-nums">
                    {(breakdownWithVariables ? selectedPhaseBucket.totalWithVariables : selectedPhaseBucket.total).toFixed(1)}h
                  </span>
                </div>
              </>
            ) : categoryBreakdown.rows.length === 0 ? (
              <div className="py-8 text-center text-label font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                {t('editor.categoryBreakdownEmpty')}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-[color:var(--border-main)]">
                      <th className="pb-2 pr-4 text-left text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                        {t('editor.breakdownColCategory')}
                      </th>
                      {phaseBreakdown.phases.map((p) => (
                        <th key={p.phase} className="pb-2 px-3 text-right text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] whitespace-nowrap">
                          {t('editor.phaseLabel', { n: p.phase })}
                        </th>
                      ))}
                      <th className="pb-2 pl-3 text-right text-caption font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                        {t('editor.breakdownColTotal')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[color:var(--border-main)]">
                    {categoryBreakdown.rows.map((row) => (
                      <tr key={row.cat}>
                        <td className="py-2.5 pr-4 text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                          {catLabelOf(row.cat)}
                        </td>
                        {phaseBreakdown.phases.map((p) => {
                          const cell = p.rows.find((r) => r.cat === row.cat);
                          const value = cell ? (breakdownWithVariables ? cell.totalWithVariables : cell.total) : 0;
                          return (
                            <td key={p.phase} className={`py-2.5 px-3 text-right text-label ${value > 0 ? 'text-brand-dark dark:text-[color:var(--text-main)]' : 'text-slate-300 dark:text-[color:var(--text-muted)]'}`}>
                              {value > 0 ? `${value.toFixed(1)}h` : '—'}
                            </td>
                          );
                        })}
                        <td className="py-2.5 pl-3 text-right text-label font-bold text-brand-dark dark:text-[color:var(--text-main)]">
                          {(breakdownWithVariables ? row.totalWithVariables : row.total).toFixed(1)}h
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-brand-primary/30">
                      <td className="pt-3 pr-4 text-caption font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                        {t('editor.phaseBreakdownTotal')}
                      </td>
                      {phaseBreakdown.phases.map((p) => {
                        const value = breakdownWithVariables ? p.totalWithVariables : p.total;
                        return (
                          <td key={p.phase} className="pt-3 px-3 text-right">
                            <div className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">{value.toFixed(1)}h</div>
                            <div className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)]">{formatHoursMinutes(value)}</div>
                          </td>
                        );
                      })}
                      <td className="pt-3 pl-3 text-right align-top text-body font-bold text-brand-primary dark:text-[color:var(--primary)]">
                        {breakdownGrand.toFixed(1)}h
                      </td>
                    </tr>
                    {/* Buffer de região: rateado na proporção do total de cada fase. */}
                    {totals.bufferVal > 0 && breakdownWithVariables && (
                      <tr className="text-amber-700 dark:text-amber-300">
                        <td className="pt-2 pr-4 text-caption font-medium">{t('editor.regionBufferLine', { pct: fmtPct(totals.bufferPct) })}</td>
                        {phaseBreakdown.phases.map((p) => (
                          <td key={p.phase} className="pt-2 px-3 text-right text-label font-medium">
                            +{(phaseBreakdown.grandWithVariables > 0 ? Number(totals.bufferVal) * (p.totalWithVariables / phaseBreakdown.grandWithVariables) : 0).toFixed(1)}h
                          </td>
                        ))}
                        <td className="pt-2 pl-3 text-right text-label font-bold">+{Number(totals.bufferVal).toFixed(1)}h</td>
                      </tr>
                    )}
                  </tfoot>
                </table>
              </div>
            )}
          </div>
          )}
        </div>
      )}
      </div>

      {/* Resumo de horas lateral (só leitura): acompanha a rolagem enquanto a
          estimativa é montada. Os controles (percentuais, travas) continuam no
          Resumo de Horas completo, mais abaixo. */}
      <aside className="hidden xl:block" aria-label={`${t('editor.summaryOf')} ${t('editor.summaryOfHours')}`}>
        <div className="sticky top-[88px] max-h-[calc(100vh-88px-112px)] overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-6 space-y-5">
          <div>
            <h2 className="font-heading text-[26px] leading-none text-brand-dark">
              {t('editor.summaryOf')} <span className="text-brand-primary">{t('editor.summaryOfHours')}</span>
            </h2>
            <p className="text-caption text-slate-500 mt-1.5">{t('editor.liveSummaryHint', 'Atualiza enquanto você edita a estimativa.')}</p>
          </div>
          <div>
            <div className="font-heading text-kpi leading-none text-brand-dark tabular-nums">
              {Math.round(totals.grandTotal || 0)}<span className="text-[0.5em]">H</span>
            </div>
            <p className="text-label text-slate-500 mt-1">{t('editor.grandTotal')}</p>
          </div>
          <ul className="tabular-nums">
            {[...LIVE_SUMMARY_SKILLS, ...extraSkills].map((skill) => (
              <li key={skill} className="flex items-baseline justify-between gap-3 py-2 border-b border-slate-200 last:border-b-0">
                <span className="text-body text-brand-dark">
                  {skillLabel(t, skill)}
                  {skill === 'GP' && <span className="text-label text-slate-500 ml-1.5">{percents.gp}%</span>}
                </span>
                <span className="text-body font-medium text-brand-dark">{fmtLiveHours(totals.skillTotals?.[skill])}</span>
              </li>
            ))}
            {totals.bufferVal > 0 && (
              <li className="flex items-baseline justify-between gap-3 py-2 border-b border-slate-200 last:border-b-0">
                <span className="text-body text-amber-700">{t('editor.regionBufferLine', { pct: fmtPct(totals.bufferPct) })}</span>
                <span className="text-body font-medium text-amber-700">{fmtLiveHours(totals.bufferVal)}</span>
              </li>
            )}
          </ul>
          {liveSummaryModules.length > 0 && (
            <div>
              <p className="text-label font-medium text-brand-dark mb-1">{t('editor.byCategory', 'Por categoria')}</p>
              <p className="text-caption text-slate-500 mb-3">{t('editor.byCategoryJumpHint')}</p>
              <div className="space-y-1">
                {liveSummaryModules.map(({ cat, value }) => {
                  const pct = breakdownGrand > 0 ? Math.max(0, Math.min(100, (value / breakdownGrand) * 100)) : 0;
                  const canJump = cat !== REMOVED_CATEGORY;
                  return (
                    // Clicar no módulo leva ao cabeçalho dele na página (e o expande).
                    <button
                      key={cat}
                      type="button"
                      onClick={() => jumpToCategory(cat)}
                      disabled={!canJump}
                      title={canJump ? t('editor.jumpToModule', { name: catLabelOf(cat) }) : undefined}
                      className="w-full text-left rounded-lg px-2 py-1.5 -mx-2 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-brand-primary outline-none transition-colors disabled:cursor-default disabled:hover:bg-transparent group/jump"
                    >
                      <div className="flex justify-between gap-2 text-label tabular-nums mb-1">
                        <span className="truncate text-brand-dark group-hover/jump:underline decoration-[color:var(--primary)] decoration-2 underline-offset-[3px]">{catLabelOf(cat)}</span>
                        <span className="shrink-0 text-slate-500">{fmtLiveHours(value)}</span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div className="h-full rounded-full bg-brand-primary" style={{ width: `${pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <a href="#resumo-horas" className="inline-flex items-center gap-1 text-label font-medium text-brand-dark hover:underline decoration-[color:var(--primary)] decoration-2 underline-offset-[3px]">
            {t('editor.viewFullSummary', 'Ver resumo completo')}
            <ChevronRight className="w-4 h-4" />
          </a>
        </div>
      </aside>
      </div>

      {/* Barra fixa no rodapé: links da versão + Salvar, alcançáveis em qualquer
          ponto da página. O body ganha padding (classe has-editor-bar) para que
          nada fique escondido atrás dela. */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-[color:var(--bg-navbar)] backdrop-blur-md pb-[env(safe-area-inset-bottom)]">
        <div className="max-w-[1680px] mx-auto px-4 sm:px-6 lg:px-10 py-3 flex flex-col md:flex-row md:items-end gap-3">
          <label className="flex-1 min-w-0">
            <span className="block text-caption font-medium text-slate-500 mb-1">{t('editor.techScopeLink')}</span>
            <span className="relative block">
              <LinkIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input disabled={readOnly}
                type="url"
                value={techLink}
                onChange={(e) => setTechLink(e.target.value)}
                placeholder="https://docs.google.com/..."
                className="w-full h-10 bg-white border border-slate-300 rounded-[10px] pl-9 pr-3 text-body text-brand-dark outline-none focus:border-brand-primary focus:ring-[3px] focus:ring-[color:var(--focus-ring)] placeholder:text-slate-500"
              />
            </span>
          </label>
          <label className="flex-1 min-w-0">
            <span className="block text-caption font-medium text-slate-500 mb-1">{t('editor.requestLink')}</span>
            <span className="relative block">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
              <input disabled={readOnly}
                type="url"
                value={zohoLink}
                onChange={(e) => setZohoLink(e.target.value)}
                placeholder="https://crm.zoho.com/..."
                className="w-full h-10 bg-white border border-slate-300 rounded-[10px] pl-9 pr-3 text-body text-brand-dark outline-none focus:border-brand-primary focus:ring-[3px] focus:ring-[color:var(--focus-ring)] placeholder:text-slate-500"
              />
            </span>
          </label>
          <div className="flex items-center justify-between md:justify-end gap-4 shrink-0">
            {/* Modo de exibição: ultracompacto e, com ele ligado, duas colunas. */}
            <div className="inline-flex items-center gap-1.5 shrink-0" role="group" aria-label={t('editor.viewModeGroup')}>
              <button
                type="button"
                onClick={() => updateEditorView({ ultra: !editorView.ultra })}
                aria-pressed={editorView.ultra}
                title={t('editor.viewUltraCompactHint')}
                className={`h-10 px-3 rounded-full border inline-flex items-center gap-1.5 text-label font-medium transition-colors ${editorView.ultra ? 'border-brand-primary bg-brand-soft text-brand-dark' : 'border-slate-300 bg-white text-slate-500 hover:text-brand-dark'}`}
              >
                <Rows3 className="w-4 h-4" />
                <span className="hidden 2xl:inline">{t('editor.viewUltraCompact')}</span>
              </button>
              {editorView.ultra && (
                <button
                  type="button"
                  onClick={() => updateEditorView({ twoColumns: !editorView.twoColumns })}
                  aria-pressed={editorView.twoColumns}
                  title={t('editor.viewTwoColumnsHint')}
                  className={`h-10 px-3 rounded-full border inline-flex items-center gap-1.5 text-label font-medium transition-colors ${editorView.twoColumns ? 'border-brand-primary bg-brand-soft text-brand-dark' : 'border-slate-300 bg-white text-slate-500 hover:text-brand-dark'}`}
                >
                  <Columns2 className="w-4 h-4" />
                  <span className="hidden 2xl:inline">{t('editor.viewTwoColumns')}</span>
                </button>
              )}
            </div>
            {/* Linhas vazias (quantidade 0 ou em branco): esconder / mostrar. */}
            <button
              type="button"
              onClick={() => updateEditorView({ hideEmpty: !editorView.hideEmpty })}
              aria-pressed={editorView.hideEmpty}
              title={editorView.hideEmpty ? t('editor.showEmptyLinesHint') : t('editor.hideEmptyLinesHint')}
              className={`h-10 px-3 rounded-full border inline-flex items-center gap-1.5 text-label font-medium transition-colors shrink-0 ${editorView.hideEmpty ? 'border-brand-primary bg-brand-soft text-brand-dark' : 'border-slate-300 bg-white text-slate-500 hover:text-brand-dark'}`}
            >
              {editorView.hideEmpty ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
              <span className="hidden 2xl:inline">{editorView.hideEmpty ? t('editor.showEmptyLines') : t('editor.hideEmptyLines')}</span>
            </button>
            {/* Navegação rápida: ir ao topo / ao fim da página sem rolar tudo. */}
            <div className="inline-flex items-center rounded-full border border-slate-300 bg-white overflow-hidden shrink-0" role="group" aria-label={t('editor.pageNavigation')}>
              <button
                type="button"
                onClick={() => scrollPageTo('top')}
                disabled={scrollEdges.atTop}
                title={t('editor.scrollToTop')}
                aria-label={t('editor.scrollToTop')}
                className="h-10 w-10 inline-flex items-center justify-center text-brand-dark hover:bg-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-default"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <span className="w-px h-5 bg-slate-300" aria-hidden="true" />
              <button
                type="button"
                onClick={() => scrollPageTo('bottom')}
                disabled={scrollEdges.atBottom}
                title={t('editor.scrollToBottom')}
                aria-label={t('editor.scrollToBottom')}
                className="h-10 w-10 inline-flex items-center justify-center text-brand-dark hover:bg-slate-100 transition-colors disabled:opacity-30 disabled:hover:bg-transparent disabled:cursor-default"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
            </div>
            {/* Sem a coluna lateral (telas menores), o total aparece aqui */}
            <div className="xl:hidden leading-tight">
              <span className="block text-caption text-slate-500">{t('editor.grandTotal')}</span>
              <span className="font-heading text-[26px] leading-none text-brand-dark tabular-nums">{Math.round(totals.grandTotal || 0)}H</span>
            </div>
            <button data-ro-hide
              type="button"
              onClick={handleSave}
              disabled={isPending}
              className="h-10 px-6 rounded-full brand-bg-primary text-body font-medium btn-premium inline-flex items-center gap-2 disabled:opacity-50"
            >
              {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {t('common.save')}
            </button>
          </div>
        </div>
      </div>

      {/* Janela de salvar: atualizar a versão aberta ou criar uma nova (numeração
          automática, descrição obrigatória). Botões type="button" porque o
          editor inteiro está dentro de um <form>. */}
      {isSaveDialogOpen && (
        <div
          className="fixed inset-0 bg-[rgb(3_14_1/0.8)] backdrop-blur-md flex items-center justify-center z-[60] p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setIsSaveDialogOpen(false); }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-version-title"
        >
          <div className="bg-white dark:bg-[color:var(--bg-card)] dark:border dark:border-[color:var(--border-main)] rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-white/20">
            <div className="px-8 pt-8 flex justify-between items-start gap-4">
              <div>
                <h3 id="save-version-title" className="text-brand-dark dark:text-[color:var(--text-main)] font-heading text-section">{t('editor.saveDialogTitle')}</h3>
                <p className="text-slate-500 dark:text-[color:var(--text-muted)] text-body mt-1">{t('editor.saveDialogSubtitle')}</p>
                {migrationHoursMissing && (
                  <p role="status" className="mt-3 text-label text-amber-700 dark:text-amber-300">{t('editor.migrationHoursMissing', { item: packageNameById(migrationTechnicalItemId) })}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsSaveDialogOpen(false)}
                className="text-slate-500 hover:text-brand-dark transition-colors p-1"
                aria-label={t('common.close')}
              >
                <X className="w-6 h-6 shrink-0" />
              </button>
            </div>

            <div className="p-8 space-y-3">
              {currentVersion && (
                <label className={`flex items-start gap-3 p-4 rounded-2xl border cursor-pointer transition-colors ${saveMode === 'update' ? 'border-brand-primary bg-slate-50 dark:bg-[color:var(--bg-input)]' : 'border-slate-200 dark:border-[color:var(--border-main)]'}`}>
                  <input
                    type="radio"
                    name="__saveMode"
                    checked={saveMode === 'update'}
                    onChange={() => setSaveMode('update')}
                    className="mt-1 accent-[color:var(--primary)]"
                  />
                  <span>
                    <span className="block text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">
                      {t('editor.saveUpdateCurrent', { name: versionName })}
                    </span>
                    <span className="block text-caption text-slate-500 dark:text-[color:var(--text-muted)] mt-0.5">
                      {t('editor.saveUpdateCurrentHint', { name: versionName })}
                    </span>
                  </span>
                </label>
              )}

              <label className={`flex items-start gap-3 p-4 rounded-2xl border cursor-pointer transition-colors ${saveMode === 'new' ? 'border-brand-primary bg-slate-50 dark:bg-[color:var(--bg-input)]' : 'border-slate-200 dark:border-[color:var(--border-main)]'}`}>
                <input
                  type="radio"
                  name="__saveMode"
                  checked={saveMode === 'new'}
                  onChange={() => setSaveMode('new')}
                  className="mt-1 accent-[color:var(--primary)]"
                />
                <span>
                  <span className="block text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.saveAsNew', { name: nextVersionLabel })}
                  </span>
                  <span className="block text-caption text-slate-500 dark:text-[color:var(--text-muted)] mt-0.5">
                    {t('editor.saveAsNewHint')}
                  </span>
                </span>
              </label>

              {saveMode === 'new' && (
                <div className="space-y-2 pt-2">
                  <label htmlFor="new-version-description" className="block text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">
                    {t('editor.versionDescription')} <span className="text-rose-500">*</span>
                  </label>
                  <textarea
                    id="new-version-description"
                    value={newVersionDescription}
                    onChange={(e) => setNewVersionDescription(e.target.value)}
                    placeholder={t('editor.versionDescriptionPlaceholder')}
                    rows={3}
                    maxLength={300}
                    autoFocus
                    className="w-full bg-slate-50 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-300 rounded-[10px] px-4 py-3 text-body focus:ring-2 focus:ring-brand-primary focus:bg-white outline-none transition-all placeholder:text-slate-300 resize-none"
                  />
                </div>
              )}

              <div className="flex justify-end gap-3 pt-4">
                <button
                  type="button"
                  onClick={() => setIsSaveDialogOpen(false)}
                  className="h-10 px-5 rounded-full border border-slate-300 dark:border-[color:var(--border-main)] text-body font-medium text-brand-dark dark:text-[color:var(--text-main)] hover:bg-slate-50 dark:hover:bg-[color:var(--bg-input)] transition-colors"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSave}
                  disabled={isPending || (saveMode === 'new' && !newVersionDescription.trim())}
                  className="h-10 px-6 rounded-full brand-bg-primary text-body font-medium btn-premium inline-flex items-center gap-2 disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {saveMode === 'update' ? t('editor.saveConfirmUpdate') : t('editor.saveConfirmNew')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Prévia fora da tela, fotografada pela exportação em PNG. */}
      {exportingFormat === 'png' && <ExportPreview ref={exportPreviewRef} doc={exportDocument} />}
    </form>
  );
}

function SkillCard({
  skill,
  totals,
  percents,
  overrides,
  variables,
  setPercents,
  setOverrides,
  compact = false,
  readOnly = false,
}: {
  readOnly?: boolean;
  skill: string;
  totals: any;
  percents: { gp: number; discovery: number; validation: number };
  overrides: { gp: number | null; discovery: number | null; validation: number | null };
  variables: Variable[];
  setPercents: React.Dispatch<React.SetStateAction<{ gp: number; discovery: number; validation: number }>>;
  setOverrides: React.Dispatch<React.SetStateAction<{ gp: number | null; discovery: number | null; validation: number | null }>>;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  const subitems = SKILL_BREAKDOWN_SUBITEMS[skill] || [];
  const breakBy = (totals.skillBreakdownBySkill as any)?.[skill] || {};
  const totalValue = totals.skillTotals[skill] || 0;
  const isGP = skill === 'GP';
  const isImpl = skill === 'Implantação';
  const isSD = skill === 'Solution Design';

  return (
    <div className={`
      flex flex-col
      bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)]
      rounded-2xl
      border-2 border-slate-300 dark:border-[color:var(--border-main)]
      overflow-hidden
      ${compact ? '' : 'h-full'}
    `}>
      {/* Cabeçalho */}
      <div className={`
        flex flex-col gap-2
        px-4 pt-4 pb-3
        border-b border-slate-300/40 dark:border-[color:var(--border-main)]
        bg-white/60 dark:bg-[color:var(--bg-card)]
      `}>
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)] ">
            {skillLabel(t, skill)}
          </span>
          <div className="flex flex-col items-end">
            <div className="flex items-baseline gap-1">
              <span className="text-brand-dark dark:text-[color:var(--text-main)] font-heading text-section leading-none tabular-nums">
                {totalValue.toFixed(1)}
              </span>
              <span className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)] mb-0.5">h</span>
            </div>
            <span className="text-caption font-bold text-slate-400 dark:text-[color:var(--text-muted)] tracking-normal mt-0.5">
              {formatHoursMinutes(totalValue)}
            </span>
          </div>
        </div>

        {isImpl && (
          <div className="grid grid-cols-1 gap-1.5 w-full mt-1">
            <InlinePercentCtrl
              readOnly={readOnly}
              label={t('ae.discovery')}
              value={percents.discovery}
              onChange={(n) => setPercents(p => ({ ...p, discovery: Math.max(0, n) }))}
              onReset={() => setPercents(p => ({ ...p, discovery: getVariableNumber(variables, ['DISCOVERY_STANDARD'], 0) }))}
            />
            <InlinePercentCtrl
              readOnly={readOnly}
              label={t('ae.validation')}
              value={percents.validation}
              onChange={(n) => setPercents(p => ({ ...p, validation: Math.max(0, n) }))}
              onReset={() => setPercents(p => ({ ...p, validation: getVariableNumber(variables, ['VALIDATION_STANDARD'], 0) }))}
            />
          </div>
        )}
        {isGP && (
          <div className="w-full mt-1">
            <InlinePercentCtrl
              readOnly={readOnly}
              label="GP"
              value={percents.gp}
              onChange={(n) => setPercents(p => ({ ...p, gp: Math.max(0, n) }))}
              onReset={() => setPercents(p => ({ ...p, gp: getVariableNumber(variables, ['GP_STANDARD', 'GP_PERCENTAGE'], 25) }))}
              full
            />
          </div>
        )}
      </div>

      {/* Subitens */}
      {subitems.length > 0 ? (
        <div className={`divide-y divide-slate-300/30 dark:divide-[color:var(--border-main)] ${isGP ? '' : 'flex-1'}`}>
          {subitems.map(sub => {
            const val = Number(breakBy[sub.source] ?? 0) || 0;
            const isDiscovery = sub.source === 'implantacao_discovery' || sub.source === 'sd_discovery';
            const isValidation = sub.source === 'implantacao_validacao';
            // Com SD ou Dev no projeto, o Discovery não é de Implantação: a linha
            // mostra o motivo em vez de "0,0h".
            const discoveryHandledElsewhere = isImpl && sub.source === 'implantacao_discovery'
              && totals.discoveryMode !== 'implementation';
            // A trava manual do Discovery fica na linha onde as horas estão: em
            // Implantação (projeto sem SD/Dev) ou em SD > Discovery (Dev sem SD).
            // Com SD o Discovery percentual vale 0, então não há o que travar.
            const hasOverride = isDiscovery && (
              (isImpl && totals.discoveryMode === 'implementation')
              || (isSD && totals.discoveryMode === 'dev')
            );
            if (discoveryHandledElsewhere) {
              return (
                <div key={sub.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#a9e29a]" />
                    <span className="text-caption font-medium text-slate-600 dark:text-[color:var(--text-main)] truncate">
                      {subitemLabel(t, sub.key, sub.label)}
                    </span>
                  </div>
                  <span className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)] text-right italic">
                    {t('editor.discoveryHandledBySD')}
                  </span>
                </div>
              );
            }
            return (
              <div
                key={sub.key}
                className="flex items-center justify-between px-4 py-2.5 hover:bg-white/80 dark:hover:bg-[color:var(--bg-card)] transition-colors"
              >
                <div className="flex items-center gap-1.5 flex-1 min-w-0 pr-2">
                  <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isDiscovery ? 'bg-[#a9e29a]' :
                      isValidation ? 'bg-[#2f7a2a]' :
                        'bg-slate-400 dark:bg-slate-400'
                  }`} />
                  <span className="text-caption font-medium text-slate-600 dark:text-[color:var(--text-main)] truncate">
                    {subitemLabel(t, sub.key, sub.label)}
                  </span>
                  {hasOverride && (
                    <span className={`shrink-0 text-caption font-medium px-1.5 py-0.5 rounded-md border ${
                      overrides.discovery !== null
                        ? 'bg-slate-100 dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)] border-[#a9e29a] dark:border-[color:var(--border-main)]'
                        : 'bg-white dark:bg-[color:var(--bg-card)] text-slate-500 dark:text-[color:var(--text-muted)] border-slate-200 dark:border-[color:var(--border-main)]'
                    }`}>
                      {overrides.discovery !== null ? 'M' : 'P'}
                    </span>
                  )}
                  {isImpl && isValidation && (
                    <span className={`shrink-0 text-caption font-medium px-1.5 py-0.5 rounded-md border ${
                      overrides.validation !== null
                        ? 'bg-slate-100 dark:bg-[color:var(--bg-input-solid)] text-brand-dark dark:text-[color:var(--text-main)] border-[#2f7a2a] dark:border-[color:var(--border-main)]'
                        : 'bg-white dark:bg-[color:var(--bg-card)] text-slate-500 dark:text-[color:var(--text-muted)] border-slate-200 dark:border-[color:var(--border-main)]'
                    }`}>
                      {overrides.validation !== null ? 'M' : 'P'}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {hasOverride && (
                    <button disabled={readOnly}
                      type="button"
                      onClick={() => setOverrides(o => ({ ...o, discovery: o.discovery !== null ? null : totals.discVal }))}
                      className={`
                        relative shrink-0 w-8 h-[18px] rounded-full border-2 transition-all
                        ${overrides.discovery !== null
                          ? 'bg-[#a9e29a] border-[#a9e29a] shadow '
                          : 'bg-slate-200 dark:bg-[color:var(--bg-input-solid)] border-slate-300 dark:border-[color:var(--border-main)]'}
                      `}
                      title={overrides.discovery !== null ? t('editor.backToDefaultPct') : t('editor.lockAbsoluteValue')}
                    >
                      <span className={`
                        absolute top-[1px] left-[1px] h-[12px] w-[12px] rounded-full transition-all shadow
                        bg-white dark:bg-[color:var(--bg-card)]
                        ${overrides.discovery !== null ? 'translate-x-[13px]' : ''}
                      `} />
                    </button>
                  )}
                  {isImpl && isValidation && (
                    <button disabled={readOnly}
                      type="button"
                      onClick={() => setOverrides(o => ({ ...o, validation: o.validation !== null ? null : totals.validVal }))}
                      className={`
                        relative shrink-0 w-8 h-[18px] rounded-full border-2 transition-all
                        ${overrides.validation !== null
                          ? 'bg-[#2f7a2a] border-[#2f7a2a] shadow '
                          : 'bg-slate-200 dark:bg-[color:var(--bg-input-solid)] border-slate-300 dark:border-[color:var(--border-main)]'}
                      `}
                      title={overrides.validation !== null ? t('editor.backToDefaultPct') : t('editor.lockAbsoluteValue')}
                    >
                      <span className={`
                        absolute top-[1px] left-[1px] h-[12px] w-[12px] rounded-full transition-all shadow
                        bg-white dark:bg-[color:var(--bg-card)]
                        ${overrides.validation !== null ? 'translate-x-[13px]' : ''}
                      `} />
                    </button>
                  )}
                  {(hasOverride || (isImpl && isValidation)) ? (
                    <div className="w-[72px] shrink-0 text-right">
                      {
                        (hasOverride && overrides.discovery !== null) ? (
                          <NumericInput disabled={readOnly}
                            mode="decimal"
                            value={overrides.discovery}
                            // Campo vazio não destrava: ao sair, volta o último valor válido.
                            onValueChange={(v) => { if (v) setOverrides(o => ({ ...o, discovery: parseFloat(v) })); }}
                            className="w-full bg-slate-100 dark:bg-[color:var(--bg-input-solid)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-md px-1.5 py-1 text-caption font-medium text-right text-brand-secondary dark:text-[color:var(--secondary)] outline-none tabular-nums"
                          />
                        ) : (isImpl && isValidation && overrides.validation !== null) ? (
                          <NumericInput disabled={readOnly}
                            mode="decimal"
                            value={overrides.validation}
                            onValueChange={(v) => { if (v) setOverrides(o => ({ ...o, validation: parseFloat(v) })); }}
                            className="w-full bg-slate-100 dark:bg-[color:var(--bg-input-solid)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-md px-1.5 py-1 text-caption font-medium text-right text-brand-secondary dark:text-[color:var(--secondary)] outline-none tabular-nums"
                          />
                        ) : (
                          <div className="flex items-baseline justify-end gap-0.5">
                            <span className="text-brand-dark dark:text-[color:var(--text-main)] leading-none tabular-nums text-body font-bold">
                              {val.toFixed(1)}
                            </span>
                            <span className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)]">h</span>
                          </div>
                        )
                      }
                    </div>
                  ) : (
                    <div className="w-[48px] shrink-0 flex items-baseline justify-end gap-0.5">
                      <span className="text-brand-dark dark:text-[color:var(--text-main)] leading-none tabular-nums text-body font-bold">
                        {val.toFixed(1)}
                      </span>
                      <span className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)]">h</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      {/* Roda pé GP */}
      {isGP && (
        <div className={`
          px-4 py-3 border-t border-slate-300/40 dark:border-[color:var(--border-main)]
          bg-white/70 dark:bg-[color:var(--bg-card)]
          flex items-center justify-between gap-3
        `}>
          <div className="flex items-center gap-2">
            <span className={`text-caption font-medium transition-colors ${overrides.gp !== null ? 'text-brand-primary dark:text-[color:var(--primary)]' : 'text-slate-500 dark:text-[color:var(--text-muted)]'}`}>
              {overrides.gp !== null ? t('common.manual') : t('common.default')}
            </span>
            <button disabled={readOnly}
              type="button"
              onClick={() => setOverrides(o => ({ ...o, gp: o.gp !== null ? null : totals.gpVal }))}
              className={`
                relative shrink-0 w-10 h-5 rounded-full border-2 transition-all
                ${overrides.gp !== null
                  ? 'bg-brand-primary border-brand-primary shadow shadow-green-900/20'
                  : 'bg-slate-200 dark:bg-[color:var(--bg-input-solid)] border-slate-300 dark:border-[color:var(--border-main)]'}
              `}
              title={overrides.gp !== null ? t('editor.backToDefaultPct') : t('editor.lockAbsoluteValue')}
            >
              <span className={`
                absolute top-[1px] left-[1px] h-[14px] w-[14px] rounded-full transition-all shadow
                bg-white dark:bg-[color:var(--bg-card)]
                ${overrides.gp !== null ? 'translate-x-[17px]' : ''}
              `} />
            </button>
          </div>
          <div className="w-[68px] shrink-0 text-right">
            {overrides.gp === null ? (
              <div className="flex items-baseline justify-end gap-0.5">
                <span className="text-brand-dark dark:text-[color:var(--text-main)] leading-none tabular-nums text-body font-bold">
                  {totals.gpVal.toFixed(1)}
                </span>
                <span className="text-caption font-medium text-slate-500 dark:text-[color:var(--text-muted)] mb-0.5">h</span>
              </div>
            ) : (
              <NumericInput disabled={readOnly}
                mode="decimal"
                value={overrides.gp}
                onValueChange={(v) => { if (v) setOverrides(o => ({ ...o, gp: parseFloat(v) })); }}
                className="w-full bg-slate-100 dark:bg-[color:var(--bg-input-solid)] dark:border-[color:var(--border-main)] border border-slate-200 rounded-md px-2 py-1 text-label font-medium text-right text-brand-secondary dark:text-[color:var(--secondary)] outline-none tabular-nums"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function InlinePercentCtrl({
  label,
  value,
  onChange,
  onReset,
  full = false,
  readOnly = false,
}: {
  readOnly?: boolean;
  label: string;
  value: number;
  onChange: (n: number) => void;
  onReset: () => void;
  full?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className={`flex items-center gap-1.5 rounded-xl border-2 px-2 py-1.5 bg-[color:var(--bg-input)] dark:bg-[color:var(--bg-input-solid)] border-slate-300 dark:border-[color:var(--border-main)] ${full ? 'w-full justify-between' : ''}`}>
      <span className="shrink-0 text-caption font-medium text-slate-600 dark:text-[color:var(--text-main)] whitespace-nowrap">
        {label}
      </span>
      <div className="flex items-center justify-end gap-1 ml-auto">
        <NumericInput disabled={readOnly}
          mode="decimal"
          allowZero
          value={value}
          // Até 2 casas, zero permitido; campo vazio volta ao último valor ao sair.
          onValueChange={(v) => { if (v) onChange(parseFloat(v)); }}
          className="w-10 md:w-12 bg-white dark:bg-[color:var(--bg-card)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-md px-1.5 py-1 text-caption font-medium outline-none text-center text-brand-dark dark:text-[color:var(--text-main)] tabular-nums"
        />
        <span className="text-brand-secondary dark:text-[color:var(--secondary)] text-caption font-medium">%</span>
      </div>
      <button disabled={readOnly}
        type="button"
        onClick={onReset}
        className="p-1 rounded-md text-slate-400 dark:text-[color:var(--text-main)] hover:text-brand-primary dark:hover:text-[color:var(--primary)] hover:bg-slate-100 dark:hover:bg-[color:var(--bg-input-solid)] transition-all shrink-0"
        title={t('editor.resetLabel', { label })}
      >
        <RotateCcw className="w-3.5 h-3.5.5" />
      </button>
    </div>
  );
}

/** Faixa do projeto público "outros só clonam", vista por quem não é o dono. */
function OwnerLockedNotice({ owner, onClone }: { owner?: string | null; onClone: () => void }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-sky-300 bg-sky-50 px-5 py-3 text-sky-900 dark:border-sky-500/40 dark:bg-sky-900/20 dark:text-sky-100">
      <Eye className="w-4 h-4 shrink-0" />
      <span className="text-label font-medium">{t('clone.lockedTitle')}</span>
      <span className="text-caption opacity-80 flex-1 min-w-[12rem]">{owner ? t('clone.lockedHint', { owner }) : t('clone.lockedHintNoOwner')}</span>
      <button type="button" onClick={onClone}
        className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full brand-bg-primary text-brand-ink text-label font-medium btn-premium">
        <Copy className="w-3.5 h-3.5" /> {t('clone.button')}
      </button>
    </div>
  );
}

/** Faixa do modo Só leitura (Admin › Permissões por segmento: nível Só leitura em Estimativas). */
function ReadOnlyNotice() {
  const { t } = useTranslation();
  return (
    <div role="status" className="flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-3 text-amber-900 dark:border-amber-500/40 dark:bg-amber-900/20 dark:text-amber-100">
      <Eye className="w-4 h-4 shrink-0" />
      <span className="text-label font-medium">{t('readOnly.title')}</span>
      <span className="text-caption opacity-80">{t('readOnly.hint')}</span>
    </div>
  );
}
