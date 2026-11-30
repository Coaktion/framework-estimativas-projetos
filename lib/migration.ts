/**
 * Módulo de Migração da Calculadora AE.
 *
 * O AE registra, junto com a estimativa, o discovery de uma migração de dados
 * para o Zendesk (perguntas do Playbook do AE: volumetria + as cinco perguntas
 * que mudam o esforço + exceções). A cotação é feita pelo SC no escopo de
 * estimativa, no módulo "Migração de dados" da biblioteca: o "levar para
 * Estimativa" cria as linhas do módulo e grava uma cópia do discovery na versão.
 *
 * Tudo o que o AE preenche viaja dentro do JSON da estimativa (`data.migration`),
 * sem coluna nova em AEEstimate.
 *
 * As plataformas e os links dos guias espelham o Migration Service
 * (github.com/Coaktion/akt-migration-service, pasta migrations/).
 */

import { normalizeLanguage } from '@/app/i18n/settings';

/* -------------------------------------------------------------------------- */
/*                                Catálogo                                    */
/* -------------------------------------------------------------------------- */

export type MigrationAccess = 'api' | 'file' | 'documents' | 'tbd';

export type MigrationPlatformKey =
  | 'zendesk'
  | 'intercom'
  | 'osticket'
  | 'bmc_helix'
  | 'freshdesk'
  | 'salesforce'
  | 'jira_sm'
  | 'other';

export interface MigrationGuide {
  /** Título do Google Doc, como aparece no Drive. */
  title: string;
  url: string;
}

export type MigrationGuideKey = 'zendesk' | 'intercom' | 'osticket' | 'pdf' | 'csv';

/** Idiomas dos guias de levantamento. O idioma do cliente pode ser outro que o da tela. */
export const MIGRATION_GUIDE_LANGUAGES = ['pt', 'en'] as const;
export type MigrationGuideLanguage = (typeof MIGRATION_GUIDE_LANGUAGES)[number];

export type MigrationGuideSet = Record<MigrationGuideLanguage, MigrationGuide>;

/** Chave i18n do nome do idioma (dica dos botões PT / EN). */
export const MIGRATION_GUIDE_LANGUAGE_NAME_KEY: Record<MigrationGuideLanguage, string> = {
  pt: 'home.langPt',
  en: 'home.langEn',
};

export const MIGRATION_GUIDES: Record<MigrationGuideKey, MigrationGuideSet> = {
  zendesk: {
    pt: {
      title: 'Guia de levantamento - Zendesk para Zendesk',
      url: 'https://docs.google.com/document/d/1d7DClGCIJtgYPwux5LdJh4jMDjbB3fIx9M9_crdPR2c/edit',
    },
    en: {
      title: 'Discovery Guide - Zendesk to Zendesk',
      url: 'https://docs.google.com/document/d/1-kqA8qJpkQv0B3X4JiFAnscXsWG6YLTbk3iWu2HntYA/edit',
    },
  },
  intercom: {
    pt: {
      title: 'Guia de levantamento - Intercom para Zendesk',
      url: 'https://docs.google.com/document/d/1tSrJDu2VwGMx3Vvcve_vSDCGbIAyM0uI452ZyHrl5Sc/edit',
    },
    en: {
      title: 'Discovery Guide - Intercom to Zendesk',
      url: 'https://docs.google.com/document/d/1B15ldzmfnloIqVEN4KBKgi5mu9nDo6M0L5LlIElJ5FY/edit',
    },
  },
  osticket: {
    pt: {
      title: 'Guia de levantamento - osTicket para Zendesk',
      url: 'https://docs.google.com/document/d/15ccCTNljBvEdHIYJeHWVFPlmEPH-FWmCsSN_FcbHQxo/edit',
    },
    en: {
      title: 'Discovery Guide - osTicket to Zendesk',
      url: 'https://docs.google.com/document/d/1ujXdZI1ZHAGL1c8SOmBygH4ssjaPPIISmiyaYyHHlYQ/edit',
    },
  },
  pdf: {
    pt: {
      title: 'Guia de levantamento - Base de conhecimento em PDF',
      url: 'https://docs.google.com/document/d/1FwY8Dpij5ETkiUZliHJJ6xfFakMeSuIET4QSXQhB7wA/edit',
    },
    en: {
      title: 'Discovery Guide - PDF Knowledge Base',
      url: 'https://docs.google.com/document/d/1QvErrkE8vvEycwtQotjuZNkMlyXsg-6BD3NdwZgNCMw/edit',
    },
  },
  csv: {
    pt: {
      title: 'Guia de levantamento - Planilha CSV',
      url: 'https://docs.google.com/document/d/1Jf0v9Yjt-Jlg9kYdcectFfeksONHJ8pflkZTg-cNcmw/edit',
    },
    en: {
      title: 'Discovery Guide - CSV Spreadsheet',
      url: 'https://docs.google.com/document/d/1h6fRF7TCIs9k4cky6baKPBz9DzzQHQ14T0kVtHLmePM/edit',
    },
  },
};

export const MIGRATION_PLAYBOOK_URL: Record<MigrationGuideLanguage, string> = {
  pt: 'https://docs.google.com/document/d/1MFw8XUB8wOv-2espAQp8O2qeDsYeUgii40uZijkytQA/edit',
  en: 'https://docs.google.com/document/d/1coSQMJ3ZGKPF-9YG6WZJcn8EAvyBKCWjSfpTyARvo1I/edit',
};

/** Os guias e o playbook existem em pt e en; a tela em espanhol usa o inglês. */
export function migrationGuideLanguage(language?: string | null): MigrationGuideLanguage {
  return normalizeLanguage(language) === 'pt' ? 'pt' : 'en';
}

export function migrationPlaybookUrl(language?: string | null): string {
  return MIGRATION_PLAYBOOK_URL[migrationGuideLanguage(language)];
}

export interface MigrationPlatform {
  key: MigrationPlatformKey;
  label: string;
  /** Como os dados chegam, quando a plataforma define isso. */
  access: MigrationAccess;
  /** Já existe conector no Migration Service (pesa no fator de complexidade). */
  hasConnector: boolean;
  guide: MigrationGuideKey;
}

export const MIGRATION_PLATFORMS: readonly MigrationPlatform[] = [
  { key: 'zendesk', label: 'Zendesk', access: 'api', hasConnector: true, guide: 'zendesk' },
  { key: 'intercom', label: 'Intercom', access: 'api', hasConnector: true, guide: 'intercom' },
  { key: 'osticket', label: 'osTicket', access: 'file', hasConnector: true, guide: 'osticket' },
  {
    key: 'bmc_helix',
    label: 'BMC Helix (base de conhecimento)',
    access: 'documents',
    hasConnector: true,
    guide: 'pdf',
  },
  { key: 'freshdesk', label: 'Freshdesk', access: 'file', hasConnector: false, guide: 'csv' },
  {
    key: 'salesforce',
    label: 'Salesforce Service Cloud',
    access: 'file',
    hasConnector: false,
    guide: 'csv',
  },
  {
    key: 'jira_sm',
    label: 'Jira Service Management',
    access: 'file',
    hasConnector: false,
    guide: 'csv',
  },
  { key: 'other', label: 'Outra', access: 'tbd', hasConnector: false, guide: 'csv' },
];

export function migrationPlatform(key?: string | null): MigrationPlatform | null {
  return MIGRATION_PLATFORMS.find((p) => p.key === key) ?? null;
}

export function migrationGuideFor(key?: string | null): MigrationGuideSet | null {
  const p = migrationPlatform(key);
  return p ? MIGRATION_GUIDES[p.guide] : null;
}

export const MIGRATION_ENTITIES = ['tickets', 'users', 'organizations', 'articles'] as const;
export type MigrationEntity = (typeof MIGRATION_ENTITIES)[number];

function includesAny(
  entities: readonly MigrationEntity[],
  wanted: readonly MigrationEntity[],
): boolean {
  return entities.some((entity) => wanted.includes(entity));
}

/** No Zendesk, campos personalizados existem em tickets, usuários e organizações; artigos não têm. */
export function migrationHasCustomFields(entities: readonly MigrationEntity[]): boolean {
  return includesAny(entities, ['tickets', 'users', 'organizations']);
}

/** Média de mensagens só faz sentido com tickets. */
export function migrationHasMessages(entities: readonly MigrationEntity[]): boolean {
  return includesAny(entities, ['tickets']);
}

/** Anexos existem em tickets e artigos; usuários e organizações não têm. */
export function migrationHasAttachments(entities: readonly MigrationEntity[]): boolean {
  return includesAny(entities, ['tickets', 'articles']);
}

export const MIGRATION_DATA_QUALITY = ['good', 'medium', 'poor', 'unknown'] as const;
export type MigrationDataQuality = (typeof MIGRATION_DATA_QUALITY)[number];

export const MIGRATION_EXCEPTIONS = [
  'csat',
  'side_conversations',
  'sla',
  'problem_incident',
  'custom_objects',
  'multiple_destinations',
  'multilingual_hc',
] as const;
export type MigrationException = (typeof MIGRATION_EXCEPTIONS)[number];

export const MIGRATION_GUIDE_STATUS = ['not_sent', 'sent', 'data_received'] as const;
export type MigrationGuideStatus = (typeof MIGRATION_GUIDE_STATUS)[number];

/* -------------------------------------------------------------------------- */
/*                         Discovery (o que o AE grava)                       */
/* -------------------------------------------------------------------------- */

export interface MigrationDiscovery {
  enabled: boolean;
  platform: MigrationPlatformKey | '';
  /** Nome e versão quando a plataforma é "Outra". */
  platformOther: string;
  access: MigrationAccess;
  entities: MigrationEntity[];
  tickets: number | null;
  users: number | null;
  organizations: number | null;
  articles: number | null;
  /** "Todo o histórico" ou "A partir de MM/AAAA". Texto livre, curto. */
  period: string;
  /** Vai migrar o histórico de conversas? No "sim", a média de mensagens é obrigatória. */
  migratesConversations: boolean;
  avgMessagesPerTicket: number | null;
  /** O cliente quer migrar anexos? `null` = ainda não respondido. */
  hasAttachments: boolean | null;
  /** Só faz sentido com `hasAttachments` = true. */
  attachmentsGb: number | null;
  customFields: number | null;
  dataQuality: MigrationDataQuality | '';
  testCycles: number | null;
  needsDelta: boolean;
  exceptions: MigrationException[];
  guideStatus: MigrationGuideStatus;
  notes: string;
}

export const EMPTY_MIGRATION: MigrationDiscovery = {
  enabled: false,
  platform: '',
  platformOther: '',
  access: 'tbd',
  entities: ['tickets', 'users', 'organizations'],
  tickets: null,
  users: null,
  organizations: null,
  articles: null,
  period: '',
  migratesConversations: false,
  avgMessagesPerTicket: null,
  hasAttachments: null,
  attachmentsGb: null,
  customFields: null,
  dataQuality: '',
  testCycles: 2,
  needsDelta: false,
  exceptions: [],
  guideStatus: 'not_sent',
  notes: '',
};

function num(v: unknown, { decimals = false } = {}): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return null;
  return decimals ? Math.round(n * 100) / 100 : Math.round(n);
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T | ''): T | '' {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

function pickList<T extends string>(v: unknown, allowed: readonly T[]): T[] {
  if (!Array.isArray(v)) return [];
  return Array.from(new Set(v.filter((x): x is T => allowed.includes(x as T))));
}

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

/**
 * Normaliza o que veio do formulário ou do JSON salvo. Entrada torta nunca
 * lança: campo inválido volta vazio, e a validação aponta o que falta.
 */
export function normalizeMigration(raw: unknown): MigrationDiscovery {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const platform = pick(
    r.platform,
    MIGRATION_PLATFORMS.map((p) => p.key),
    '',
  );
  const fixedAccess = migrationPlatform(platform)?.access;
  const access: MigrationAccess =
    fixedAccess && fixedAccess !== 'tbd'
      ? fixedAccess
      : pick(r.access, ['api', 'file', 'documents', 'tbd'] as const, 'tbd') || 'tbd';
  // Estimativas salvas antes do sim/não: o valor preenchido vale como "sim".
  const avgMessages = num(r.avgMessagesPerTicket, { decimals: true });
  const migratesConversations =
    typeof r.migratesConversations === 'boolean' ? r.migratesConversations : avgMessages !== null;
  const attachmentsGb = num(r.attachmentsGb, { decimals: true });
  const hasAttachments =
    typeof r.hasAttachments === 'boolean' ? r.hasAttachments : attachmentsGb !== null ? true : null;
  const entities = Array.isArray(r.entities)
    ? pickList(r.entities, MIGRATION_ENTITIES)
    : [...EMPTY_MIGRATION.entities];
  const asksMessages = migrationHasMessages(entities);
  const asksAttachments = migrationHasAttachments(entities);
  return {
    enabled: Boolean(r.enabled),
    platform,
    platformOther: platform === 'other' ? text(r.platformOther, 120) : '',
    access,
    entities,
    tickets: num(r.tickets),
    users: num(r.users),
    organizations: num(r.organizations),
    articles: num(r.articles),
    period: text(r.period, 80),
    // Perguntas que não se aplicam às entidades marcadas são salvas vazias.
    migratesConversations: asksMessages && migratesConversations,
    avgMessagesPerTicket: asksMessages && migratesConversations ? avgMessages : null,
    hasAttachments: asksAttachments ? hasAttachments : null,
    attachmentsGb: asksAttachments && hasAttachments ? attachmentsGb : null,
    customFields: migrationHasCustomFields(entities) ? num(r.customFields) : null,
    dataQuality: pick(r.dataQuality, MIGRATION_DATA_QUALITY, ''),
    testCycles: r.testCycles === undefined ? EMPTY_MIGRATION.testCycles : num(r.testCycles),
    needsDelta: Boolean(r.needsDelta),
    exceptions: pickList(r.exceptions, MIGRATION_EXCEPTIONS),
    guideStatus: (pick(r.guideStatus, MIGRATION_GUIDE_STATUS, 'not_sent') ||
      'not_sent') as MigrationGuideStatus,
    notes: text(r.notes, 2000),
  };
}

/** Estimativa salva traz migração? Aceita o objeto `data` inteiro da estimativa. */
export function hasMigration(data: unknown): boolean {
  const m = (data as any)?.migration;
  return Boolean(m && typeof m === 'object' && m.enabled);
}

/* -------------------------------------------------------------------------- */
/*                 Migração no escopo do SC (módulo da biblioteca)            */
/* -------------------------------------------------------------------------- */

/** Categoria raiz criada pela migration `18_migration_scope_module`. */
export const MIGRATION_SCOPE_CATEGORY = 'Migração de dados';

/** Nomes dos itens do módulo, iguais aos da migration (o código os acha por nome). */
export const MIGRATION_SCOPE_ITEMS = {
  technical: 'Migração de dados: estimativa técnica',
  delta: 'Migração: carga delta no go-live',
} as const;

export type MigrationScopeLine = { id: number; quantity: number };

/**
 * Linhas do módulo "Migração de dados" que o "levar para Estimativa" cria a
 * partir do discovery do AE: a estimativa técnica (0h, o SC ou o Dev preenche o
 * total) e a carga delta, se marcada. As exceções ficam só no discovery (o SC
 * as vê no resumo e cobra no total). Item que não existe na biblioteca
 * (renomeado ou desativado no Admin) volta em `unmapped`.
 */
export function migrationScopeLines(
  m: MigrationDiscovery,
  packageIdByName: Record<string, number>,
): { items: MigrationScopeLine[]; unmapped: string[] } {
  if (!m.enabled) return { items: [], unmapped: [] };
  const names = [
    MIGRATION_SCOPE_ITEMS.technical,
    ...(m.needsDelta ? [MIGRATION_SCOPE_ITEMS.delta] : []),
  ];
  const items: MigrationScopeLine[] = [];
  const unmapped: string[] = [];
  for (const name of names) {
    const id = packageIdByName[name];
    if (id === undefined) unmapped.push(name);
    else items.push({ id, quantity: 1 });
  }
  return { items, unmapped };
}

/** Chave, no `data` da versão do escopo, da cópia do discovery do AE. */
export const AE_MIGRATION_DATA_KEY = 'ae_migration';

export type AeMigrationCopy = {
  estimateId: number;
  version: number;
  discovery: MigrationDiscovery;
};

export function writeAeMigrationCopy(copy: AeMigrationCopy): string {
  return JSON.stringify(copy);
}

/** Cópia gravada na versão; `null` se não houver, estiver torta ou sem migração. */
export function readAeMigrationCopy(
  data: Record<string, unknown> | null | undefined,
): AeMigrationCopy | null {
  const raw = data?.[AE_MIGRATION_DATA_KEY];
  if (typeof raw !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const p = (parsed ?? {}) as Partial<Record<keyof AeMigrationCopy, unknown>>;
  const discovery = normalizeMigration(p.discovery);
  if (!discovery.enabled) return null;
  return {
    estimateId: Number(p.estimateId) || 0,
    version: Number(p.version) || 1,
    discovery,
  };
}

/** Módulo marcado e a estimativa técnica ainda sem ajuste manual com horas. */
export function isMigrationHoursMissing(
  data: Record<string, unknown>,
  technicalItemId: number | null,
): boolean {
  if (technicalItemId === null) return false;
  if (data[`check_area_${MIGRATION_SCOPE_CATEGORY}`] !== 'on') return false;
  const overridden = data[`item_override_check_${technicalItemId}`] === 'on';
  const hours = parseFloat(String(data[`item_override_val_${technicalItemId}`] ?? ''));
  return !(overridden && hours > 0);
}

/**
 * Migração sempre passa pelo SC (que envolve um Dev se precisar), mesmo quando
 * a estimativa está abaixo dos limites do engine. Aceita o `data` da estimativa.
 */
export function needsSCWithMigration(engineNeedsSC: boolean, data: unknown): boolean {
  return engineNeedsSC || hasMigration(data);
}

/**
 * Campos obrigatórios para encaminhar ao time técnico (Blocos A e B do
 * Playbook). Devolve as chaves do que falta; vazio = pronto para estimar.
 */
export function missingMigrationFields(m: MigrationDiscovery): string[] {
  if (!m.enabled) return [];
  const missing: string[] = [];
  if (!m.platform) missing.push('platform');
  if (m.platform === 'other' && !m.platformOther) missing.push('platformOther');
  if (!m.entities.length) missing.push('entities');
  if (m.entities.includes('tickets') && m.tickets === null) missing.push('tickets');
  if (m.entities.includes('users') && m.users === null) missing.push('users');
  if (m.entities.includes('organizations') && m.organizations === null)
    missing.push('organizations');
  if (m.entities.includes('articles') && m.articles === null) missing.push('articles');
  if (!m.period) missing.push('period');
  if (migrationHasAttachments(m.entities)) {
    if (m.hasAttachments === null) missing.push('hasAttachments');
    if (m.hasAttachments && m.attachmentsGb === null) missing.push('attachmentsGb');
  }
  if (
    migrationHasMessages(m.entities) &&
    m.migratesConversations &&
    m.avgMessagesPerTicket === null
  )
    missing.push('avgMessagesPerTicket');
  if (migrationHasCustomFields(m.entities) && m.customFields === null) missing.push('customFields');
  if (!m.dataQuality) missing.push('dataQuality');
  if (m.testCycles === null) missing.push('testCycles');
  return missing;
}
