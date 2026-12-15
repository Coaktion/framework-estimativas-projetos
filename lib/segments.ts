/**
 * Segmentos de usuário / User segments.
 *
 * Cada usuário pertence a EXATAMENTE UM segmento. O segmento fica gravado na
 * coluna `User.role` — o nome da coluna foi mantido para não quebrar o código
 * de autorização que já existia.
 *
 * O segmento ADMIN é o que concede privilégio administrativo: `isAdmin` é
 * mantido em sincronia com ele (ver `syncIsAdmin` abaixo), de modo que todas as
 * verificações `session.user.isAdmin` espalhadas pelo app continuam válidas.
 */

export const SEGMENTS = [
  'ADMIN',
  'SC',
  'SD',
  'AE',
  'PM',
  'IMPL',
  'SALES_OPS',
  'CS',
  'DEV',
] as const;

export type Segment = (typeof SEGMENTS)[number];

/** Segmento atribuído a quem ainda não tem um definido. */
export const DEFAULT_SEGMENT: Segment = 'IMPL';

/** Chave de tradução do rótulo de cada segmento. */
export const SEGMENT_LABEL_KEYS: Record<Segment, string> = {
  ADMIN: 'segment.admin',
  SC: 'segment.salesEngineer',
  SD: 'segment.solutionDesigner',
  AE: 'segment.accountExecutive',
  PM: 'segment.projectManager',
  IMPL: 'segment.implementation',
  SALES_OPS: 'segment.salesOps',
  CS: 'segment.customerSuccess',
  DEV: 'segment.developer',
};

/** Sigla curta, usada em crachás e tabelas compactas. */
export const SEGMENT_SHORT: Record<Segment, string> = {
  ADMIN: 'ADMIN',
  SC: 'SC',
  SD: 'SD',
  AE: 'AE',
  PM: 'PM',
  IMPL: 'IMPL',
  SALES_OPS: 'S.OPS',
  CS: 'CS',
  DEV: 'DEV',
};

/**
 * Valores antigos da coluna `role` que ainda podem existir no banco.
 * Ajuste este mapa se a sua base usar outros códigos.
 */
const LEGACY_SEGMENT_MAP: Record<string, Segment> = {
  ADMIN: 'ADMIN',
  SC: 'SC',
  SD: 'SD',
  AE: 'AE',
  PM: 'PM',
  IMPL: 'IMPL',
  SALES_OPS: 'SALES_OPS',
  CS: 'CS',
  DEV: 'DEV',
  // ---- valores legados
  CONSULTING: 'AE',          // "AE (Consulting)" na UI antiga
  // DEV/DESENVOLVIMENTO caíam em IMPL enquanto não existia um segmento próprio.
  // Agora existe: "Developer" é o destino correto para os dois.
  DESENVOLVIMENTO: 'DEV',
  IMPLANTACAO: 'IMPL',
  'IMPLANTAÇÃO': 'IMPL',
  GP: 'PM',                  // "Gerente de Projeto"
  // ---- grafias alternativas dos segmentos novos
  SALESOPS: 'SALES_OPS',
  'SALES OPS': 'SALES_OPS',
  OPS: 'SALES_OPS',
  CUSTOMER_SUCCESS: 'CS',
  CUSTOMERSUCCESS: 'CS',
  'CUSTOMER SUCCESS': 'CS',
  DEVELOPER: 'DEV',
  SOLUTION_DESIGNER: 'SD',
  SOLUTIONDESIGNER: 'SD',
  'SOLUTION DESIGNER': 'SD',
  SOLUTION_DESIGN: 'SD',
  'SOLUTION DESIGN': 'SD',
  USER: DEFAULT_SEGMENT,     // papel genérico antigo
  MEMBER: DEFAULT_SEGMENT,
};

/** Converte qualquer valor vindo do banco/sessão num segmento válido. */
/** Todos os valores de `User.role` (atuais e legados) que caem neste segmento. */
export function roleValuesOf(segment: Segment): string[] {
  return Object.entries(LEGACY_SEGMENT_MAP)
    .filter(([, seg]) => seg === segment)
    .map(([raw]) => raw);
}

export function normalizeSegment(value?: string | null): Segment {
  if (!value) return DEFAULT_SEGMENT;
  const upper = String(value).trim().toUpperCase();
  return LEGACY_SEGMENT_MAP[upper] ?? DEFAULT_SEGMENT;
}

export function isSegment(value?: string | null): value is Segment {
  return (SEGMENTS as readonly string[]).includes(String(value).toUpperCase());
}

/**
 * `isAdmin` é derivado do segmento — um único lugar decide quem é administrador.
 */
export function syncIsAdmin(segment: Segment): boolean {
  return segment === 'ADMIN';
}

/** Somente administradores podem alterar o segmento de um usuário. */
export function canManageSegments(user?: { isAdmin?: boolean; role?: string | null } | null): boolean {
  if (!user) return false;
  return Boolean(user.isAdmin) || normalizeSegment(user.role) === 'ADMIN';
}

/* -------------------------------------------------------------------------- */
/*                      MATRIZ DE ACESSO POR SEGMENTO                         */
/*                                                                            */
/* Quem vê o quê é configurável em Admin › Usuários › Permissões por          */
/* segmento (gravado em app_settings, chave `segment_permissions`). Os         */
/* padrões abaixo valem enquanto o Admin não salvar uma matriz, e para quem    */
/* chega sem as permissões resolvidas (scripts, testes).                       */
/*                                                                            */
/* A sessão já traz as permissões do usuário (`user.permissions`, ver          */
/* lib/auth.ts); a chave de API também (lib/api-keys.ts). As funções canX()    */
/* abaixo leem dali e, sem elas, caem no padrão do segmento.                   */
/*                                                                            */
/* ADMIN tem SEMPRE todas as permissões: a matriz não muda isso.               */
/*                                                                            */
/* Padrões (os mesmos de antes da matriz configurável):                        */
/*   - Projetos/Escopo: todos menos AE.                                        */
/*   - Calculadora AE: todos menos IMPL e DEV.                                 */
/*   - Tabela da Calculadora com quantidades e horas: todos menos AE (o AE vê  */
/*     só a lista de itens).                                                   */
/*   - Estimativas da Calculadora criadas por AEs: SC (pega a do AE para       */
/*     desenhar o escopo). Todas as estimativas: só ADMIN.                     */
/*   - Relatório Executivo: só ADMIN.                                          */
/*   - Ferramentas do SE (gerar estimativa a partir da Calculadora, relatos e  */
/*     changelog), ZD Auto Config, Pre-Sales Ops, Agendamento, Estudos,        */
/*     sininho de notificações e Scoping: SC.                                  */
/*   - Criador de Pastas: SC e AE.                                             */
/* -------------------------------------------------------------------------- */

export const SEGMENT_PERMISSION_KEYS = [
  'scopes',
  'ae',
  'aeFullTable',
  'aeViewAeEstimates',
  'aeViewAll',
  'executiveReport',
  'seTools',
  'zdAutoConfig',
  'preSalesOps',
  'booking',
  'folders',
  'estudos',
  'notifications',
  'scoping',
  'recordings',
] as const;

export type SegmentPermission = (typeof SEGMENT_PERMISSION_KEYS)[number];

/** Segmentos que a matriz pode mudar (ADMIN fica de fora: tem tudo, sempre). */
export const CONFIGURABLE_SEGMENTS = SEGMENTS.filter((s) => s !== 'ADMIN') as Exclude<Segment, 'ADMIN'>[];

export const DEFAULT_SEGMENT_PERMISSIONS: Record<SegmentPermission, readonly Segment[]> = {
  scopes: ['SC', 'SD', 'PM', 'IMPL', 'SALES_OPS', 'CS', 'DEV'],
  ae: ['SC', 'SD', 'AE', 'PM', 'SALES_OPS', 'CS'],
  aeFullTable: ['SC', 'SD', 'PM', 'IMPL', 'SALES_OPS', 'CS', 'DEV'],
  aeViewAeEstimates: ['SC'],
  aeViewAll: [],
  executiveReport: [],
  seTools: ['SC'],
  zdAutoConfig: ['SC'],
  preSalesOps: ['SC'],
  booking: ['SC'],
  folders: ['SC', 'AE'],
  estudos: ['SC'],
  notifications: ['SC'],
  scoping: ['SC'],
  // Gravações de reuniões: SC e AE assistem (Só leitura por padrão, ver
  // READ_BY_DEFAULT); só ADMIN envia, a menos que o Admin mude a matriz.
  recordings: ['SC', 'AE'],
};

export type SegmentPermissionMatrix = Record<SegmentPermission, Segment[]>;

/** Chave em app_settings. O main (mesmo banco) não lê esta chave. */
export const SEGMENT_PERMISSIONS_SETTING_KEY = 'segment_permissions';

export function defaultSegmentPermissions(): SegmentPermissionMatrix {
  return Object.fromEntries(
    SEGMENT_PERMISSION_KEYS.map((key) => [key, [...DEFAULT_SEGMENT_PERMISSIONS[key]]]),
  ) as SegmentPermissionMatrix;
}

/**
 * Matriz gravada → matriz válida: permissão desconhecida é ignorada, a que
 * falta fica com o padrão, e ADMIN nunca aparece nas listas (tem tudo).
 */
export function normalizeSegmentPermissions(raw: unknown): SegmentPermissionMatrix {
  const out = defaultSegmentPermissions();
  const source = raw && typeof raw === 'object' ? ((raw as any).matrix ?? raw) : null;
  if (!source || typeof source !== 'object') return out;
  SEGMENT_PERMISSION_KEYS.forEach((key) => {
    const list = (source as any)[key];
    if (!Array.isArray(list)) return;
    const wanted = new Set(list.map((v: unknown) => String(v ?? '').trim().toUpperCase()));
    out[key] = CONFIGURABLE_SEGMENTS.filter((s) => wanted.has(s));
  });
  return out;
}

/** Permissões de um segmento na matriz (ADMIN: todas). */
export function permissionsForSegment(
  matrix: SegmentPermissionMatrix,
  segment: Segment,
  isAdmin?: boolean | null,
): SegmentPermission[] {
  if (isAdmin || segment === 'ADMIN') return [...SEGMENT_PERMISSION_KEYS];
  return SEGMENT_PERMISSION_KEYS.filter((key) => (matrix[key] || []).includes(segment));
}

/* -------------------------------------------------------------------------- */
/*                     NÍVEL DE ACESSO POR ÁREA (v2)                          */
/*                                                                            */
/* As 8 áreas do Tool Center têm um NÍVEL por segmento, em vez de "vê ou não  */
/* vê": NONE (some do menu e a API recusa), READ (vê, mas a API recusa toda   */
/* escrita) e FULL (como antes). As demais permissões (capacidades) seguem    */
/* marcar/desmarcar.                                                          */
/*                                                                            */
/* Gravação (app_settings, mesma chave): { v: 2, levels, matrix }. `levels` é */
/* a fonte da verdade; `matrix` é o formato antigo, mantido para quem ainda o */
/* lê (o main, no mesmo banco), com a área marcada só onde o nível é FULL —   */
/* READ conta como SEM acesso no formato antigo, para nunca dar escrita a     */
/* quem o Admin marcou como leitura.                                          */
/* Matriz antiga (v: 1, sem `levels`): marcado = FULL, desmarcado = NONE.     */
/* -------------------------------------------------------------------------- */

export const ACCESS_AREAS = [
  'scopes', 'ae', 'scoping', 'booking', 'folders', 'estudos', 'zdAutoConfig', 'preSalesOps', 'recordings',
] as const satisfies readonly SegmentPermission[];

/**
 * Áreas em que "marcado" no formato antigo (e nos padrões) vale Só leitura,
 * não Total. Gravações: quem tem acesso por padrão só assiste.
 */
const READ_BY_DEFAULT: ReadonlySet<string> = new Set(['recordings']);

export type AccessArea = (typeof ACCESS_AREAS)[number];

export const ACCESS_LEVELS = ['NONE', 'READ', 'FULL'] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];

export type ConfigurableSegment = Exclude<Segment, 'ADMIN'>;

/** Nível de cada segmento (menos ADMIN, que é sempre FULL) em cada área. */
export type AccessLevelMatrix = Record<AccessArea, Record<ConfigurableSegment, AccessLevel>>;

/** Nível de cada área para UM usuário (vai na sessão e no usuário da chave de API). */
export type UserAccessLevels = Record<AccessArea, AccessLevel>;

export function isAccessArea(key: string): key is AccessArea {
  return (ACCESS_AREAS as readonly string[]).includes(key);
}

export function isAccessLevel(value: unknown): value is AccessLevel {
  return (ACCESS_LEVELS as readonly unknown[]).includes(value);
}

/** Níveis a partir de uma matriz de listas (formato antigo): marcado = FULL, desmarcado = NONE. */
export function levelsFromLegacyMatrix(matrix: SegmentPermissionMatrix): AccessLevelMatrix {
  return Object.fromEntries(
    ACCESS_AREAS.map((area) => [
      area,
      Object.fromEntries(
        CONFIGURABLE_SEGMENTS.map((seg) => [
          seg,
          (matrix[area] || []).includes(seg) ? (READ_BY_DEFAULT.has(area) ? 'READ' : 'FULL') : 'NONE',
        ]),
      ),
    ]),
  ) as AccessLevelMatrix;
}

export function defaultAccessLevels(): AccessLevelMatrix {
  return levelsFromLegacyMatrix(defaultSegmentPermissions());
}

/**
 * Gravado → níveis válidos. Com `levels` (v2): usa os níveis, e o que faltar
 * cai no formato antigo/padrão. Sem `levels` (v1 ou nunca salvo): converte a
 * matriz de listas (marcado = FULL, desmarcado = NONE).
 */
export function normalizeAccessLevels(raw: unknown): AccessLevelMatrix {
  const out = levelsFromLegacyMatrix(normalizeSegmentPermissions(raw));
  const stored = raw && typeof raw === 'object' ? (raw as any).levels : null;
  if (!stored || typeof stored !== 'object') return out;
  ACCESS_AREAS.forEach((area) => {
    const row = (stored as any)[area];
    if (!row || typeof row !== 'object') return;
    CONFIGURABLE_SEGMENTS.forEach((seg) => {
      const level = String(row[seg] ?? '').trim().toUpperCase();
      if (isAccessLevel(level)) out[area][seg] = level;
    });
  });
  return out;
}

/**
 * Formato antigo a gravar junto com os níveis: as capacidades como estão e,
 * nas áreas, só os segmentos FULL (READ = sem acesso para quem lê o antigo).
 */
export function legacyMatrixFor(capabilities: SegmentPermissionMatrix, levels: AccessLevelMatrix): SegmentPermissionMatrix {
  const out = { ...normalizeSegmentPermissions({ matrix: capabilities }) };
  ACCESS_AREAS.forEach((area) => {
    // Áreas "só leitura por padrão" (o main não as conhece): marcado = tem acesso.
    out[area] = READ_BY_DEFAULT.has(area)
      ? CONFIGURABLE_SEGMENTS.filter((seg) => levels[area][seg] !== 'NONE')
      : CONFIGURABLE_SEGMENTS.filter((seg) => levels[area][seg] === 'FULL');
  });
  return out;
}

/** Níveis de um segmento (ADMIN: FULL em tudo). */
export function accessLevelsForSegment(levels: AccessLevelMatrix, segment: Segment, isAdmin?: boolean | null): UserAccessLevels {
  return Object.fromEntries(
    ACCESS_AREAS.map((area) => [
      area,
      isAdmin || segment === 'ADMIN' ? 'FULL' : levels[area][segment as ConfigurableSegment] ?? 'NONE',
    ]),
  ) as UserAccessLevels;
}

/** Usuário como chega da sessão (ou da chave de API). */
export type PermissionUser = {
  isAdmin?: boolean | null;
  role?: string | null;
  /** Permissões já resolvidas pela matriz do Admin (sessão / chave de API). */
  permissions?: readonly string[] | null;
  /** Nível de cada área, já resolvido (sessão / chave de API). */
  accessLevels?: Partial<Record<AccessArea, AccessLevel>> | null;
};

/** É ADMIN (pelo flag ou pelo segmento)? */
export function isAdminUser(user?: PermissionUser | null): boolean {
  if (!user) return false;
  return Boolean(user.isAdmin) || normalizeSegment(user.role) === 'ADMIN';
}

/**
 * Nível do usuário numa área — o helper ÚNICO de acesso por área, usado no
 * servidor (páginas, ações, rotas, MCP) e na tela. ADMIN: sempre FULL.
 * Sem níveis resolvidos (sessão antiga, script, teste): cai nas permissões
 * da sessão ou no padrão do segmento, com marcado = FULL.
 */
export function getAccessLevel(user: PermissionUser | null | undefined, area: AccessArea): AccessLevel {
  if (!user) return 'NONE';
  if (isAdminUser(user)) return 'FULL';
  const resolved = user.accessLevels?.[area];
  if (isAccessLevel(resolved)) return resolved;
  const granted = READ_BY_DEFAULT.has(area) ? 'READ' : 'FULL';
  if (Array.isArray(user.permissions)) return user.permissions.includes(area) ? granted : 'NONE';
  return DEFAULT_SEGMENT_PERMISSIONS[area].includes(normalizeSegment(user.role)) ? granted : 'NONE';
}

/** Pode ver a área (READ ou FULL)? */
export function canReadArea(user: PermissionUser | null | undefined, area: AccessArea): boolean {
  return getAccessLevel(user, area) !== 'NONE';
}

/** Pode escrever na área (FULL)? Criar, editar, excluir, duplicar, mover. */
export function canWriteArea(user: PermissionUser | null | undefined, area: AccessArea): boolean {
  return getAccessLevel(user, area) === 'FULL';
}

/** O usuário tem esta permissão? ADMIN sempre tem. Numa área, "tem" = vê (READ ou FULL). */
export function hasPermission(user: PermissionUser | null | undefined, key: SegmentPermission): boolean {
  if (!user) return false;
  if (isAdminUser(user)) return true;
  if (isAccessArea(key)) return canReadArea(user, key);
  if (Array.isArray(user.permissions)) return user.permissions.includes(key);
  return DEFAULT_SEGMENT_PERMISSIONS[key].includes(normalizeSegment(user.role));
}

/** A tabela de resultado deve esconder quantidades e horas deste leitor? */
export function usesSimplifiedAETable(user?: PermissionUser | null): boolean {
  if (!user) return false;
  return !hasPermission(user, 'aeFullTable');
}

/**
 * Quem vê o "Relatório Executivo" completo (o markdown longo abaixo da tabela).
 * Por padrão só ADMIN: o relatório expõe a mecânica de cálculo item por item,
 * incluindo as bases percentuais.
 */
export function canViewExecutiveReport(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'executiveReport');
}

/** Quem enxerga a área de Projetos / Escopo. */
export function canAccessScopes(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'scopes');
}

/** Quem enxerga a Calculadora AE e o histórico. */
export function canAccessAE(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'ae');
}

/**
 * Quem enxerga o ZD Auto Config (provisionador de ambientes de demonstração
 * Zendesk: cria marcas, campos, macros e artigos em contas reais).
 */
export function canAccessZdAutoConfig(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'zdAutoConfig');
}

/**
 * Quem enxerga o Pre-Sales Ops (novidades do Zendesk e o backlog que elas
 * geram). Dentro do módulo, coletar e definir donos de artefato é só ADMIN.
 */
export function canAccessPreSalesOps(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'preSalesOps');
}

/** Quem enxerga o Agendamento (regras de agenda de cada SE e agendamento com outro SE). */
export function canAccessBooking(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'booking');
}

/** Quem enxerga o Criador de Pastas (estrutura padrão do cliente no Google Drive). */
export function canAccessFolders(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'folders');
}

/** Quem enxerga Estudos (acompanhamento semanal, matriz de conhecimento, relatório). */
export function canAccessEstudos(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'estudos');
}

/**
 * Quem vê o sininho de notificações do cabeçalho sempre. As demais pessoas só
 * o veem quando têm notificação (ex.: relato resolvido).
 */
export function canAccessNotificacoes(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'notifications');
}

/** Quem enxerga as Gravações de reuniões (assistir: READ; enviar/editar: FULL). */
export function canAccessRecordings(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'recordings');
}

/** Quem enxerga o Scoping (discovery de requisitos com banco de perguntas). */
export function canAccessScoping(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'scoping');
}

/**
 * Ferramentas do SE: criar uma estimativa do Framework a partir da Calculadora
 * AE, acompanhar os relatos de bugs e sugestões e cuidar do changelog.
 */
export function canUseSeTools(user?: PermissionUser | null): boolean {
  return hasPermission(user, 'seTools');
}
