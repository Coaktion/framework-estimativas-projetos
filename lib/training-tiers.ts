/**
 * Níveis de treinamento (Handover, Enablement, Ownership).
 *
 * Os itens de treinamento continuam sendo itens da biblioteca (categoria da
 * fase TRAINING, "Treinamentos"), para que cálculo, exportação, escopo e MCP
 * sigam lendo as mesmas linhas. O que muda é a hora de cada item, que passa a
 * depender do nível escolhido na versão:
 *
 *  - Handover ("mínimo"): nenhum item de treinamento conta. Entram só duas
 *    linhas fixas, treinamento de admin (padrão 2 h) e de agente (padrão 1 h),
 *    cada uma com ajuste manual.
 *  - Enablement ("meio-termo") e Ownership ("máximo"): os itens seguem sendo
 *    escolhidos pela quantidade, como os demais, mas a hora unitária é a do
 *    nível. Item sem hora no nível (null) não é oferecido nele.
 *
 * Tudo mora numa configuração editável em Admin › Biblioteca › Treinamentos
 * (app_settings, chave `training_tiers`). Itens da categoria de treinamento
 * que não estão na configuração não aparecem quando a versão tem nível — foi
 * assim que CallWe, Condicionais avançadas e Gerenciador de tickets saíram,
 * sem mexer na biblioteca que o main (mesmo banco) ainda usa.
 *
 * Versão salva antes dos níveis (sem `__trainingTier`) continua como era:
 * itens de treinamento com a hora da biblioteca, total igual ao gravado.
 *
 * A Calculadora AE usa os mesmos números (ver `calculatorTrainingNumbers`):
 * a hora de treinamento de um módulo num nível é a soma dos itens daquele
 * módulo (admin + agente) no nível.
 *
 * Funções puras: rodam no editor, no servidor, no MCP e nos testes.
 */

export type TrainingTier = 'handover' | 'enablement' | 'ownership';
export const TRAINING_TIERS: TrainingTier[] = ['handover', 'enablement', 'ownership'];
export type TrainingAudience = 'admin' | 'agent';
export const TRAINING_AUDIENCES: TrainingAudience[] = ['admin', 'agent'];

/** Nível de treinamento da Calculadora AE: os três da estimativa + nenhum. */
export type CalculatorTrainingLevel = 'none' | TrainingTier;
export const CALCULATOR_TRAINING_LEVELS: CalculatorTrainingLevel[] = ['none', 'handover', 'enablement', 'ownership'];

/** Módulos a que um item de treinamento pode pertencer ('Other' = sem par na Calculadora). */
export const TRAINING_MODULES = [
  'Support', 'Knowledge', 'Community', 'Analytics', 'Voice', 'Copilot', 'QA', 'WFM', 'AI Agents', 'ADPP', 'Other',
] as const;
export type TrainingModule = (typeof TRAINING_MODULES)[number];

/** Chave do módulo nos números da Calculadora (módulos que ela dimensiona). */
export const CALCULATOR_TRAINING_MODULE_KEYS: Partial<Record<TrainingModule, string>> = {
  Support: 'support',
  Knowledge: 'knowledge',
  Community: 'community',
  Analytics: 'analytics',
  Voice: 'voice',
  Copilot: 'copilot',
  QA: 'qa',
  WFM: 'wfm',
  ADPP: 'adpp',
};
export const CALCULATOR_TRAINING_KEYS = Object.values(CALCULATOR_TRAINING_MODULE_KEYS) as string[];

export interface TrainingTierItem {
  /** Item da biblioteca (categoria de treinamento). */
  packageId: number;
  module: TrainingModule;
  audience: TrainingAudience;
  /** Horas no Enablement; null = não oferecido neste nível. */
  enablement: number | null;
  /** Horas no Ownership; null = não oferecido neste nível. */
  ownership: number | null;
}

export interface TrainingTiersConfig {
  v: 1;
  /** Horas padrão das duas linhas do Handover (ajustáveis na versão). */
  handover: { admin: number; agent: number };
  items: TrainingTierItem[];
}

export const TRAINING_TIERS_SETTING_KEY = 'training_tiers';

/* ----------------------------------------------------------- DADOS DA VERSÃO -- */

/** Nível escolhido na versão (`data.__trainingTier`); ausente = versão anterior aos níveis. */
export const TRAINING_TIER_KEY = '__trainingTier';
/** Nível de uma versão nova. */
export const DEFAULT_TRAINING_TIER: TrainingTier = 'enablement';

/** Ajuste manual das linhas do Handover (mesmo desenho do ajuste dos itens). */
export const handoverOverrideCheckKey = (audience: TrainingAudience) => `training_handover_${audience}_override_check`;
export const handoverOverrideValKey = (audience: TrainingAudience) => `training_handover_${audience}_override_val`;
/** Chave estável da linha do Handover (fase de entrega, exportação). */
export const handoverLineId = (audience: TrainingAudience) => `handover_${audience}`;

export function normalizeTrainingTier(value: unknown): TrainingTier | null {
  const v = String(value ?? '').trim().toLowerCase();
  return (TRAINING_TIERS as string[]).includes(v) ? (v as TrainingTier) : null;
}

export function trainingTierOf(data: Record<string, any> | null | undefined): TrainingTier | null {
  return normalizeTrainingTier(data?.[TRAINING_TIER_KEY]);
}

export function normalizeCalculatorTrainingLevel(value: unknown): CalculatorTrainingLevel | null {
  const v = String(value ?? '').trim().toLowerCase();
  return (CALCULATOR_TRAINING_LEVELS as string[]).includes(v) ? (v as CalculatorTrainingLevel) : null;
}

/* -------------------------------------------------------------- PADRÃO -- */

const fold = (value: unknown) => String(value ?? '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Valores de fábrica, ligados aos itens da biblioteca pelo nome. Ownership de
 * admin = lista do time; Ownership de agente = horas que os itens já tinham
 * (a lista de Ownership não separa admin e agente). Analytics e AI Agents
 * usam o item "básico" no Enablement e o "completo" no Ownership.
 */
const DEFAULT_SEED: Array<{ name: string; module: TrainingModule; audience: TrainingAudience; enablement: number | null; ownership: number | null }> = [
  { name: 'Support - Admin', module: 'Support', audience: 'admin', enablement: 2, ownership: 4 },
  { name: 'Support - agente', module: 'Support', audience: 'agent', enablement: 1, ownership: 2 },
  { name: 'Knowledge - Admin', module: 'Knowledge', audience: 'admin', enablement: 0.5, ownership: 1 },
  { name: 'Knowledge - agente', module: 'Knowledge', audience: 'agent', enablement: null, ownership: 0.5 },
  { name: 'Community - Admin', module: 'Community', audience: 'admin', enablement: 0.25, ownership: 0.5 },
  { name: 'Community - agente', module: 'Community', audience: 'agent', enablement: null, ownership: 0.5 },
  { name: 'Analytics básico - admin', module: 'Analytics', audience: 'admin', enablement: 2, ownership: null },
  { name: 'Analytics completo - admin', module: 'Analytics', audience: 'admin', enablement: null, ownership: 8 },
  { name: 'Voice - Admin', module: 'Voice', audience: 'admin', enablement: 0.5, ownership: 1.5 },
  { name: 'Voice - agente', module: 'Voice', audience: 'agent', enablement: 0.25, ownership: 1 },
  { name: 'Copilot - admin', module: 'Copilot', audience: 'admin', enablement: 0.5, ownership: 2 },
  { name: 'Copilot - agente', module: 'Copilot', audience: 'agent', enablement: 0.25, ownership: 0.5 },
  { name: 'QA - admin', module: 'QA', audience: 'admin', enablement: 2, ownership: 3 },
  { name: 'WFM - admin', module: 'WFM', audience: 'admin', enablement: 2, ownership: 3 },
  { name: 'AI Agents básico - admin', module: 'AI Agents', audience: 'admin', enablement: 2, ownership: null },
  { name: 'AI Agents completo - admin', module: 'AI Agents', audience: 'admin', enablement: null, ownership: 8 },
  { name: 'ADPP - admin', module: 'ADPP', audience: 'admin', enablement: 0.25, ownership: 1 },
];

export const DEFAULT_HANDOVER = { admin: 2, agent: 1 };

/** Configuração de fábrica para os itens de treinamento existentes (casados pelo nome). */
export function defaultTrainingTiers(trainingPackages: Array<{ id: number | string; name?: string | null }>): TrainingTiersConfig {
  const byName = new Map<string, number>();
  (trainingPackages || []).forEach((p) => {
    const key = fold(p.name);
    if (key && !byName.has(key)) byName.set(key, Number(p.id));
  });
  const items: TrainingTierItem[] = [];
  DEFAULT_SEED.forEach((seed) => {
    const id = byName.get(fold(seed.name));
    if (id == null || items.some((i) => i.packageId === id)) return;
    items.push({ packageId: id, module: seed.module, audience: seed.audience, enablement: seed.enablement, ownership: seed.ownership });
  });
  return { v: 1, handover: { ...DEFAULT_HANDOVER }, items };
}

/* --------------------------------------------------------- NORMALIZAÇÃO -- */

function hoursOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

function hoursOr(value: unknown, fallback: number): number {
  const n = hoursOrNull(value);
  return n === null ? fallback : n;
}

export function normalizeTrainingModule(value: unknown): TrainingModule {
  const v = fold(value);
  return (TRAINING_MODULES.find((m) => fold(m) === v) || 'Other') as TrainingModule;
}

/** Configuração válida a partir de qualquer JSON (o que vier torto é descartado). */
export function normalizeTrainingTiers(raw: unknown): TrainingTiersConfig | null {
  const source: any = typeof raw === 'string' ? safeParse(raw) : raw;
  if (!source || typeof source !== 'object' || !Array.isArray(source.items)) return null;
  const seen = new Set<number>();
  const items: TrainingTierItem[] = [];
  source.items.forEach((it: any) => {
    const packageId = Number(it?.packageId);
    if (!Number.isInteger(packageId) || packageId <= 0 || seen.has(packageId)) return;
    seen.add(packageId);
    items.push({
      packageId,
      module: normalizeTrainingModule(it?.module),
      audience: it?.audience === 'agent' ? 'agent' : 'admin',
      enablement: hoursOrNull(it?.enablement),
      ownership: hoursOrNull(it?.ownership),
    });
  });
  return {
    v: 1,
    handover: {
      admin: hoursOr(source?.handover?.admin, DEFAULT_HANDOVER.admin),
      agent: hoursOr(source?.handover?.agent, DEFAULT_HANDOVER.agent),
    },
    items: items.slice(0, 200),
  };
}

function safeParse(text: string): any {
  try { return JSON.parse(text); } catch { return null; }
}

/* ------------------------------------------------------------- REGRAS -- */

export function tierItemOf(config: TrainingTiersConfig | null | undefined, packageId: unknown): TrainingTierItem | null {
  const id = Number(packageId);
  return (config?.items || []).find((i) => i.packageId === id) || null;
}

/** Horas do item no nível (null = não oferecido no nível, ou fora da configuração). */
export function tierHoursOf(
  config: TrainingTiersConfig | null | undefined,
  packageId: unknown,
  tier: TrainingTier | null,
): number | null {
  if (!tier || tier === 'handover') return null;
  const item = tierItemOf(config, packageId);
  if (!item) return null;
  const hours = tier === 'enablement' ? item.enablement : item.ownership;
  return hours === null || hours === undefined ? null : Number(hours);
}

/**
 * Item de treinamento escondido pelo nível? Só vale para itens da categoria de
 * treinamento numa versão com nível: Handover esconde todos; Enablement e
 * Ownership escondem os que não têm hora no nível.
 */
export function isHiddenByTier(
  config: TrainingTiersConfig | null | undefined,
  packageId: unknown,
  tier: TrainingTier | null,
): boolean {
  if (!tier) return false;
  return tierHoursOf(config, packageId, tier) === null;
}

/** Horas efetivas de uma linha do Handover (ajuste manual > padrão da configuração). */
export function handoverHours(
  config: TrainingTiersConfig | null | undefined,
  data: Record<string, any> | null | undefined,
  audience: TrainingAudience,
): { hours: number; standard: number; manual: boolean } {
  const standard = Number(config?.handover?.[audience] ?? DEFAULT_HANDOVER[audience]) || 0;
  if (data?.[handoverOverrideCheckKey(audience)] === 'on') {
    const val = parseFloat(String(data?.[handoverOverrideValKey(audience)] ?? ''));
    if (!isNaN(val)) return { hours: val, standard, manual: true };
  }
  return { hours: standard, standard, manual: false };
}

/**
 * Quantidades ao trocar de nível: o que estava escolhido num nível passa para
 * o item do mesmo módulo e público no outro (ex.: "Analytics básico" no
 * Enablement vira "Analytics completo" no Ownership). Devolve só as chaves
 * `item_<id>_qty` que mudam; nada é apagado (o item fora do nível não conta).
 */
export function carryTierSelection(
  config: TrainingTiersConfig | null | undefined,
  data: Record<string, any>,
  from: TrainingTier | null,
  to: TrainingTier,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!config || to === 'handover' || !from || from === 'handover' || from === to) return out;
  const qty = (id: number) => parseFloat(String(data?.[`item_${id}_qty`] ?? 0)) || 0;
  const offered = (item: TrainingTierItem, tier: TrainingTier) => tierHoursOf(config, item.packageId, tier) !== null;
  const groups = new Map<string, number>();
  config.items.forEach((item) => {
    if (!offered(item, from)) return;
    const q = qty(item.packageId);
    if (q <= 0) return;
    const key = `${item.module}|${item.audience}`;
    groups.set(key, Math.max(groups.get(key) || 0, q));
  });
  groups.forEach((q, key) => {
    const [module, audience] = key.split('|');
    const targets = config.items.filter((i) => i.module === module && i.audience === audience && offered(i, to));
    if (!targets.length || targets.some((i) => qty(i.packageId) > 0)) return;
    out[`item_${targets[0].packageId}_qty`] = String(q);
  });
  return out;
}

/* -------------------------------------------------------------- TEXTOS -- */

type TextLocale = 'pt' | 'en' | 'es';

/**
 * Nome e descrição de cada nível, no idioma: a descrição é o que o cliente
 * pode esperar (sem horas). Vale para a tela da Calculadora e para o bloco
 * "Copiar como prompt". O aviso do "sem treinamento" é só da tela.
 */
export const TRAINING_LEVEL_TEXT: Record<TextLocale, Record<CalculatorTrainingLevel, { label: string; description: string }>> = {
  pt: {
    none: { label: 'Sem treinamento', description: 'Nenhum treinamento incluído no escopo.' },
    handover: { label: 'Handover', description: 'Uma apresentação curta do que foi configurado: uma sessão para os administradores e uma para os agentes, o suficiente para assumir a operação do dia a dia.' },
    enablement: { label: 'Enablement', description: 'Treinamento prático de cada módulo contratado, para que os administradores façam sozinhos os ajustes do dia a dia e os agentes trabalhem com segurança desde o go-live.' },
    ownership: { label: 'Ownership', description: 'Treinamento aprofundado de cada módulo contratado, para que o time do cliente opere, evolua e amplie a configuração com total autonomia.' },
  },
  en: {
    none: { label: 'No training', description: 'No training is included in the scope.' },
    handover: { label: 'Handover', description: 'A short walkthrough of what was configured: one session for the admins and one for the agents, enough to take over day-to-day operations.' },
    enablement: { label: 'Enablement', description: 'Hands-on training on each contracted module, so admins can handle routine adjustments on their own and agents work confidently from go-live.' },
    ownership: { label: 'Ownership', description: "In-depth training on every contracted module, so the customer's team can run, evolve and expand the setup with full autonomy." },
  },
  es: {
    none: { label: 'Sin capacitación', description: 'El alcance no incluye capacitación.' },
    handover: { label: 'Handover', description: 'Una presentación breve de lo configurado: una sesión para los administradores y otra para los agentes, suficiente para asumir la operación diaria.' },
    enablement: { label: 'Enablement', description: 'Capacitación práctica de cada módulo contratado, para que los administradores hagan solos los ajustes del día a día y los agentes trabajen con seguridad desde el go-live.' },
    ownership: { label: 'Ownership', description: 'Capacitación en profundidad de cada módulo contratado, para que el equipo del cliente opere, evolucione y amplíe la configuración con total autonomía.' },
  },
};

export function trainingLevelText(level: CalculatorTrainingLevel, locale?: string | null): { label: string; description: string } {
  const loc: TextLocale = locale === 'en' || locale === 'es' ? locale : 'pt';
  return TRAINING_LEVEL_TEXT[loc][level];
}

/* ------------------------------------------------------------ CATÁLOGO -- */

/** O pedaço do catálogo do Framework que os níveis precisam enxergar. */
export interface TrainingCatalogLike {
  categories?: string[];
  categoryRecords?: Record<string, { implementationPhase?: string | null } | undefined>;
  packagesByCategory?: Record<string, any[]>;
  trainingTiers?: TrainingTiersConfig | null;
}

/** Categorias raiz da fase de treinamento (no Admin, "Treinamentos"). */
export function trainingCategoriesOf(catalog: TrainingCatalogLike): string[] {
  const roots = catalog.categories || Object.keys(catalog.packagesByCategory || {});
  return roots.filter((c) => String(catalog.categoryRecords?.[c]?.implementationPhase || '').toUpperCase() === 'TRAINING');
}

/** Itens ativos das categorias de treinamento. */
export function trainingPackagesOf(catalog: TrainingCatalogLike): any[] {
  return trainingCategoriesOf(catalog).flatMap((c) => catalog.packagesByCategory?.[c] || []);
}

/** Configuração em vigor para um catálogo (a salva, ou a de fábrica casada pelos nomes). */
export function resolveCatalogTrainingTiers(catalog: TrainingCatalogLike): TrainingTiersConfig {
  return catalog.trainingTiers || defaultTrainingTiers(trainingPackagesOf(catalog));
}

/* ------------------------------------------------------- LINHAS HANDOVER -- */

export const HANDOVER_LABELS: Record<TrainingAudience, { pt: string; en: string; es: string }> = {
  admin: { pt: 'Treinamento de admin (Handover)', en: 'Admin training (Handover)', es: 'Capacitación de admin (Handover)' },
  agent: { pt: 'Treinamento de agente (Handover)', en: 'Agent training (Handover)', es: 'Capacitación de agente (Handover)' },
};

export function handoverLabel(audience: TrainingAudience, language?: string | null): string {
  const labels = HANDOVER_LABELS[audience];
  if (language === 'en') return labels.en;
  if (language === 'es') return labels.es;
  return labels.pt;
}

export function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Skill e tags de não incidência das linhas do Handover: as do primeiro item
 * do mesmo público na configuração (os itens de treinamento são de
 * Implantação e não entram na base de Discovery e Validação).
 */
export function handoverLineTemplate(
  config: TrainingTiersConfig | null | undefined,
  trainingPackages: any[],
  audience: TrainingAudience,
): { skill: string; excluded: string[] } {
  const byId = new Map((trainingPackages || []).map((p: any) => [Number(p.id), p]));
  const ref = (config?.items || [])
    .filter((i) => i.audience === audience)
    .map((i) => byId.get(i.packageId))
    .find(Boolean) || (trainingPackages || [])[0];
  if (!ref) return { skill: 'Implantação', excluded: ['DISCOVERY_STANDARD', 'VALIDATION_STANDARD'] };
  return { skill: String(ref.skillName || ref.skill || 'Implantação'), excluded: parseTags(ref.excludedFromVariables) };
}

/* --------------------------------------------------------- CALCULADORA -- */

export interface CalculatorTrainingNumbers {
  handover: { admin: number; agent: number };
  enablement: Record<string, number>;
  ownership: Record<string, number>;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Horas de treinamento da Calculadora por nível e módulo: a soma dos itens do
 * módulo (admin + agente) no nível. `activeIds` limita aos itens que existem
 * na biblioteca (item inativo não soma).
 */
export function calculatorTrainingNumbers(
  config: TrainingTiersConfig,
  activeIds?: Iterable<number> | null,
): CalculatorTrainingNumbers {
  const active = activeIds ? new Set(Array.from(activeIds, Number)) : null;
  const sum = (tier: 'enablement' | 'ownership') => {
    const out: Record<string, number> = {};
    CALCULATOR_TRAINING_KEYS.forEach((k) => { out[k] = 0; });
    config.items.forEach((item) => {
      if (active && !active.has(item.packageId)) return;
      const key = CALCULATOR_TRAINING_MODULE_KEYS[item.module];
      const hours = item[tier];
      if (!key || hours === null || hours === undefined) return;
      out[key] = round2(out[key] + Number(hours));
    });
    return out;
  };
  return {
    handover: { admin: Number(config.handover.admin) || 0, agent: Number(config.handover.agent) || 0 },
    enablement: sum('enablement'),
    ownership: sum('ownership'),
  };
}

/** Itens da estimativa que formam a hora de um módulo da Calculadora (para o painel). */
export function calculatorTrainingSources(
  config: TrainingTiersConfig,
  calculatorKey: string,
  tier: 'enablement' | 'ownership',
): TrainingTierItem[] {
  return config.items.filter((item) =>
    CALCULATOR_TRAINING_MODULE_KEYS[item.module] === calculatorKey && item[tier] !== null && item[tier] !== undefined);
}
