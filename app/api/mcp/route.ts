/**
 * MCP do Tool Center — https://<tool-center>/api/mcp
 *
 * Servidor MCP (Model Context Protocol) no transporte "Streamable HTTP", em
 * modo SEM ESTADO: cada POST traz uma mensagem JSON-RPC e recebe a resposta em
 * JSON, sem sessão nem SSE. É o modo que cabe numa função do Netlify.
 *
 * Autenticação: chave de API do Perfil no header `Authorization: Bearer tc_...`.
 * A rota fica fora do middleware de login (ver middleware.ts) e se protege
 * sozinha: sem chave válida, 401 antes de qualquer coisa.
 *
 * As ferramentas só leem, criam projeto e criam versão nova (lib/toolcenter.ts),
 * cuidam do Scoping, do Changelog e do Planejamento (lib/toolcenter-*.ts).
 */

import { NextResponse } from 'next/server';
import type { ZodTypeAny } from 'zod';
import { authenticateApiKey } from '@/lib/api-keys';
import { canWriteArea, type AccessArea } from '@/lib/segments';
import { CHANGELOG_KINDS } from '@/lib/changelog';
import { FEATURE_KEYS } from '@/lib/tool-features';
import {
  canEditChangelog, changelogCreateDraft, changelogCreateInput, changelogList, changelogListInput,
  changelogToolsEnabled, changelogUpdateDraft, changelogUpdateInput,
} from '@/lib/toolcenter-changelog';
import {
  ToolCenterError, type ToolCenterContext,
  catalogInput, getCatalog,
  searchProjectsInput, searchProjects,
  getProjectInput, getProject,
  createProjectInput, createProject,
  simulateInput, simulateEstimate,
  estimateInput, createEstimateVersion,
  getVersionInput, getVersion,
} from '@/lib/toolcenter';
import { PLANEJAMENTO_CATEGORIAS, PLANEJAMENTO_STATUS } from '@/lib/planejamento';
import {
  canReadPlanejamento,
  planejamentoListInput, planejamentoList,
  planejamentoCheckInput, planejamentoCheckDuplicates,
  planejamentoCreateInput, planejamentoCreate,
  planejamentoUpdateInput, planejamentoUpdate,
  planejamentoPeopleInput, planejamentoPeople,
} from '@/lib/toolcenter-planejamento';
import {
  scopingToolsEnabled,
  listTracksInput, scopingListTracks,
  searchSessionsInput, scopingSearchSessions,
  createSessionInput, scopingCreateSession,
  getSessionInput, scopingGetSession,
  proposeInput, scopingProposeAnswers,
  setPendingInput, scopingSetPending,
  sessionIdInput, scopingPreviewEstimate, scopingGetNotes,
  exportInput, scopingExport,
  appendNotesInput, scopingAppendNotes,
} from '@/lib/toolcenter-scoping';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SERVER_INFO = { name: 'aktienow-toolcenter', title: 'Aktie Now Tool Center', version: '1.0.0' };
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

const INSTRUCTIONS = [
  'Tool Center da Aktie Now: catálogo de itens do Framework de estimativas e projetos de escopo.',
  'Fluxo para estimar um escopo novo: (1) search_projects para não duplicar o cliente;',
  '(2) get_catalog para escolher itens e quantidades SÓ entre os itens existentes (use os ids);',
  '(3) simulate_estimate para conferir totais e avisos (não grava; o projeto é opcional);',
  '(4) create_project se o cliente ainda não tiver projeto; (5) create_estimate_version para salvar a versão nova.',
  'Nenhuma ferramenta altera ou apaga versões existentes. Responda ao usuário com o link da versão.',
  ...(changelogToolsEnabled ? [
    'Changelog: changelog_list para ver os rascunhos existentes; changelog_create_draft para criar um rascunho (título, resumo e itens em pt, en e es; feature = área do Tool Center);',
    'changelog_update_draft para ajustar um rascunho. Publicar é só pela tela do Changelog, depois de revisar.',
  ] : []),
  'Planejamento (kanban interno do pré-vendas: BACKLOG → DOING → DONE; categorias TOOL_CENTER, ESTRUTURACAO, PROCESSOS, DOCUMENTACOES):',
  'planejamento_list para ver os itens; ANTES de criar, planejamento_check_duplicates com o título;',
  'planejamento_create recusa título parecido com item existente: mostre os parecidos ao usuário e, se for o mesmo trabalho, use planejamento_update; só repita com allowDuplicate: true se o usuário confirmar que é outro trabalho.',
  'planejamento_update edita ou move o card (status). planejamento_people lista quem pode ser responsável ("me" = você). Apagar é só pela tela.',
  ...(scopingToolsEnabled ? [
    'Scoping a partir de uma gravação: (1) leia a transcrição com as ferramentas de reunião que você tiver;',
    '(2) scoping_search_sessions (ou scoping_create_session) para achar a sessão; (3) scoping_get_session (sem onlyOpen, para ver também o que o pré-vendas já anotou) e scoping_get_notes;',
    '(4) scoping_propose_answers só com o que o cliente disse, cada proposta com citação literal e o minuto; para pergunta já respondida, proponha só o que falta (mode complement);',
    '(4b) scoping_append_notes com o que não cabe em nenhuma pergunta;',
    '(5) scoping_set_pending para o que ficou de o cliente confirmar; (6) responda com o link de revisão e a lista de reuniões usadas.',
    'Propostas nunca viram resposta sozinhas: o pré-vendas revisa no Tool Center.',
  ] : []),
].join(' ');

type Tool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean>;
  input: ZodTypeAny;
  run: (ctx: ToolCenterContext, args: any) => Promise<unknown>;
};

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const CREATES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };

/**
 * Campos do conteúdo de uma estimativa — os mesmos em simulate_estimate e
 * create_estimate_version (ver estimateFields em lib/toolcenter.ts).
 */
const ESTIMATE_PROPERTIES: Record<string, unknown> = {
  plan: { type: 'string', enum: ['team', 'growth', 'professional', 'enterprise'], description: 'Plano Zendesk Suite do cliente. Padrão: professional.' },
  sku: { type: 'string', enum: ['CS', 'ES'], description: 'CS = Customer Service, ES = Employee Service. Padrão: CS.' },
  deploymentType: { type: 'string', enum: ['new', 'optimization'], description: 'Implantação nova ou otimização de instância existente. Padrão: new.' },
  trainingTier: {
    type: 'string', enum: ['handover', 'enablement', 'ownership'],
    description: 'Nível de treinamento. Handover: nenhum item de treinamento conta, entram duas linhas fixas (admin e agente). Enablement e Ownership: só contam os itens de treinamento com hora no nível (trainingTierHours de get_catalog), com a hora do nível. Padrão: enablement.',
  },
  handoverHours: {
    type: 'object',
    description: 'Só no Handover: horas das linhas de admin e de agente, quando diferentes do padrão (get_catalog › trainingTiers.handover).',
    properties: { admin: { type: 'number', minimum: 0 }, agent: { type: 'number', minimum: 0 } },
    additionalProperties: false,
  },
  region: {
    type: 'string', enum: ['BR', 'SSAC', 'AMER', 'EMEA'],
    description: 'Região do projeto: BR = LATAM BR, SSAC, AMER, EMEA. Padrão BR. Brasil acrescenta o buffer de região (% do Admin, padrão 10%) sobre o total de horas do projeto inteiro, numa linha própria (regionBuffer) já incluída em grandTotal.',
  },
  phaseCount: {
    type: 'integer', minimum: 1, maximum: 8,
    description: 'Projeto entregue em fases (Fase 1, Fase 2…): número de fases. Padrão: a maior fase informada, ou 1 (sem faseamento). As fases não mudam o total; o resultado traz byPhase com as horas de cada fase por módulo. Go-Live é dividido igualmente entre as fases.',
  },
  phaseDefaults: {
    type: 'array',
    description: 'Fase de um módulo inteiro ou de uma subcategoria (como o seletor "Fase de todos" do editor). A fase do próprio item vence a da subcategoria, que vence a do módulo.',
    items: {
      type: 'object',
      properties: {
        module: { type: 'string', description: 'Módulo (campo `module` de get_catalog).' },
        subcategory: { type: 'string', description: 'Opcional: subcategoria do módulo (campo `subcategory` de get_catalog).' },
        phase: { oneOf: [{ type: 'integer', minimum: 1, maximum: 8 }, { type: 'string', enum: ['all'] }], description: 'Fase, ou "all" para todas as fases.' },
      },
      required: ['module', 'phase'],
      additionalProperties: false,
    },
  },
  items: {
    type: 'array',
    description: 'Itens do catálogo (ids de get_catalog).',
    items: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        quantity: { type: 'number', minimum: 0 },
        hours: { type: 'number', minimum: 0, description: 'Opcional: total manual de horas da linha (substitui quantidade × horas unitárias).' },
        phase: { oneOf: [{ type: 'integer', minimum: 1, maximum: 8 }, { type: 'string', enum: ['all'] }], description: 'Fase de entrega (1…phaseCount), ou "all" para todas as fases (horas divididas igualmente). Sem fase = Fase 1.' },
        phaseQuantities: { type: 'array', description: 'Item dividido entre fases: a quantidade em cada fase (a soma deve ser a quantity; as horas seguem a proporção). Vence phase.', items: { type: 'object', properties: { phase: { type: 'integer', minimum: 1, maximum: 8 }, quantity: { type: 'number', minimum: 0 } }, required: ['phase', 'quantity'], additionalProperties: false } },
      },
      required: ['id', 'quantity'],
      additionalProperties: false,
    },
  },
  customItems: {
    type: 'array',
    description: 'Itens que não existem no catálogo. Prefira sempre itens do catálogo.',
    items: {
      type: 'object',
      properties: {
        module: { type: 'string', description: 'Módulo (campo `module` de get_catalog).' },
        name: { type: 'string' },
        unitHours: { type: 'number', minimum: 0 },
        quantity: { type: 'number', minimum: 0 },
        skill: { type: 'string', description: 'Implantação (padrão), Solution Design, Desenvolvimento, Design ou GP.' },
        scopeIncluded: { type: 'string' },
        scopeExcluded: { type: 'string' },
        phase: { oneOf: [{ type: 'integer', minimum: 1, maximum: 8 }, { type: 'string', enum: ['all'] }], description: 'Fase de entrega (1…phaseCount), ou "all" para todas as fases (horas divididas igualmente). Sem fase = Fase 1.' },
        phaseQuantities: { type: 'array', description: 'Item dividido entre fases: a quantidade em cada fase (a soma deve ser a quantity; as horas seguem a proporção). Vence phase.', items: { type: 'object', properties: { phase: { type: 'integer', minimum: 1, maximum: 8 }, quantity: { type: 'number', minimum: 0 } }, required: ['phase', 'quantity'], additionalProperties: false } },
      },
      required: ['module', 'name', 'unitHours'],
      additionalProperties: false,
    },
  },
  marketplaceApps: {
    type: 'array',
    description: 'Apps do Marketplace Zendesk (5h cada).',
    items: {
      type: 'object',
      properties: { name: { type: 'string' }, link: { type: 'string' }, phase: { oneOf: [{ type: 'integer', minimum: 1, maximum: 8 }, { type: 'string', enum: ['all'] }], description: 'Fase de entrega (1…phaseCount), ou "all" para todas as fases (horas divididas igualmente). Sem fase = Fase 1.' } },
      required: ['name'],
      additionalProperties: false,
    },
  },
  modules: { type: 'array', items: { type: 'string' }, description: 'Módulos a marcar mesmo sem itens.' },
  percents: {
    type: 'object',
    description: 'Só se o escopo pedir percentuais diferentes do padrão (defaultPercents de get_catalog).',
    properties: { gp: { type: 'number' }, discovery: { type: 'number' }, validation: { type: 'number' } },
    additionalProperties: false,
  },
};

const TOOLS: Tool[] = [
  {
    name: 'get_catalog',
    title: 'Catálogo do Framework',
    description: 'Módulos (categorias raiz) e itens ativos do Framework de estimativas, com id, horas unitárias, skill, plano mínimo e dependências. Use os ids em create_estimate_version.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filtra itens por nome/descrição (sem acento, sem caixa).' },
        module: { type: 'string', description: 'Só itens deste módulo (campo `module` da lista de módulos).' },
        includeScope: { type: 'boolean', description: 'Inclui o texto de escopo incluído/excluído de cada item.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: catalogInput,
    run: getCatalog,
  },
  {
    name: 'search_projects',
    title: 'Buscar projetos',
    description: 'Projetos de escopo visíveis para você (seus ou não privados), com a versão mais recente. Use antes de criar um projeto, para não duplicar o cliente.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Parte do nome do projeto/cliente.' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: searchProjectsInput,
    run: searchProjects,
  },
  {
    name: 'get_project',
    title: 'Ver projeto',
    description: 'Um projeto e todas as versões dele (id, nome, descrição, total de horas, links).',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'integer' } },
      required: ['projectId'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: getProjectInput,
    run: getProject,
  },
  {
    name: 'get_estimate_version',
    title: 'Ver versão de estimativa',
    description: 'Uma versão salva: plano, itens que contam, horas por linha, por módulo e por skill, Discovery/Validação/GP/DRN e o total. Com faseamento (phaseCount ≥ 2), a fase de cada linha e byPhase (horas de cada fase por módulo).',
    inputSchema: {
      type: 'object',
      properties: { versionId: { type: 'integer' } },
      required: ['versionId'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: getVersionInput,
    run: getVersion,
  },
  {
    name: 'create_project',
    title: 'Criar projeto',
    description: 'Cria um projeto de escopo (vazio, sem versões) em seu nome. Nome no padrão "Cliente - Projeto".',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Ex.: "Olist - Implantação Zendesk".' },
        isPrivate: { type: 'boolean', description: 'Privado = só você vê. Padrão: false.' },
        othersCloneOnly: { type: 'boolean', description: 'Só para projeto público: os demais veem e podem clonar, mas só você grava versões. Padrão: false (todos editam).' },
      },
      required: ['name'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: createProjectInput,
    run: createProject,
  },
  {
    name: 'simulate_estimate',
    title: 'Simular estimativa',
    description: 'Calcula uma estimativa SEM gravar nada, com o mesmo cálculo do editor: totais por skill e por módulo, Discovery/Validação/GP e avisos de itens que não contam (plano, dependência, item oculto). O projeto é opcional: dá para simular antes de criá-lo.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'integer', description: 'Opcional: projeto em que a versão seria salva.' },
        ...ESTIMATE_PROPERTIES,
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: simulateInput,
    run: simulateEstimate,
  },
  {
    name: 'create_estimate_version',
    title: 'Criar versão de estimativa',
    description: 'GRAVA uma NOVA versão (V1, V2...) da estimativa de um projeto, com o mesmo cálculo do editor, e devolve totais, avisos e o link. Antes, confira o resultado com simulate_estimate (mesmos campos, não grava).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'integer' },
        description: {
          type: 'string',
          maxLength: 120,
          description: 'Título CURTO da versão (até 120 caracteres), que aparece no seletor de versões do editor. Ex.: "Cenário A — sem saneamento retroativo" ou "Sugestão inicial da discovery de 28/10". Premissas e detalhes do escopo vão no documento, não aqui.',
        },
        ...ESTIMATE_PROPERTIES,
        technicalScopeLink: { type: 'string', description: 'Link do documento de escopo técnico, se já existir.' },
        zohoLink: { type: 'string', description: 'Link do deal no Zoho CRM.' },
      },
      required: ['projectId', 'description'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: estimateInput,
    run: createEstimateVersion,
  },
];

// ---------------------------------------------------------------------------
// Scoping (lib/toolcenter-scoping.ts): só onde o módulo está ligado
// ---------------------------------------------------------------------------

const LANG_PROP = { type: 'string', enum: ['pt', 'en', 'es'], description: 'Idioma dos textos. Padrão: o da sessão.' };
const SESSION_PROP = { type: 'string', description: 'sessionId (de scoping_search_sessions ou scoping_create_session).' };

const SCOPING_TOOLS: Tool[] = [
  {
    name: 'scoping_list_tracks',
    title: 'Scoping: trilhas e etapas',
    description: 'Trilhas do banco de perguntas (núcleo, produtos, casos de uso, segmentos), os portes da oportunidade (P, M, G) e as etapas do roteiro da reunião.',
    inputSchema: { type: 'object', properties: { language: LANG_PROP }, additionalProperties: false },
    annotations: READ_ONLY,
    input: listTracksInput,
    run: scopingListTracks,
  },
  {
    name: 'scoping_search_sessions',
    title: 'Scoping: buscar sessões',
    description: 'Sessões de scoping pelo nome do cliente ou título (as 20 mais recentes sem filtro). Use antes de criar, para não duplicar.',
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Parte do nome do cliente ou do título.' } }, additionalProperties: false },
    annotations: READ_ONLY,
    input: searchSessionsInput,
    run: scopingSearchSessions,
  },
  {
    name: 'scoping_create_session',
    title: 'Scoping: criar sessão',
    description: 'Cria uma sessão de scoping para um cliente. Só crie se scoping_search_sessions não encontrar uma.',
    inputSchema: {
      type: 'object',
      properties: {
        clientName: { type: 'string' },
        title: { type: 'string', description: 'Ex.: "Reunião de scoping 1".' },
        language: { type: 'string', enum: ['pt', 'en', 'es'], description: 'Idioma das perguntas. Padrão: pt.' },
        deploymentType: { type: 'string', enum: ['new', 'optimization'] },
        sku: { type: 'string', enum: ['CS', 'ES'] },
        plan: { type: 'string', enum: ['team', 'growth', 'professional', 'enterprise'] },
        tier: { type: 'string', enum: ['P', 'M', 'G'], description: 'Porte da oportunidade: P até 30 agentes; M 30 a 150; G acima de 150, vários produtos, migração ou ITSM. Padrão: M.' },
        trackKeys: { type: 'array', items: { type: 'string' }, description: 'Trilhas além do núcleo (keys de scoping_list_tracks).' },
      },
      required: ['clientName'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: createSessionInput,
    run: scopingCreateSession,
  },
  {
    name: 'scoping_get_session',
    title: 'Scoping: perguntas da sessão',
    description: 'Perguntas ativas da sessão com key, etapa, porte, texto, tipo, opções, unidade, colunas, itens do catálogo, resposta atual, status e origem. Com onlyOpen=true, só as que não estão respondidas: é o ponto de partida para propor respostas a partir de uma gravação.',
    inputSchema: { type: 'object', properties: { sessionId: SESSION_PROP, language: LANG_PROP, onlyOpen: { type: 'boolean' } }, required: ['sessionId'], additionalProperties: false },
    annotations: READ_ONLY,
    input: getSessionInput,
    run: scopingGetSession,
  },
  {
    name: 'scoping_propose_answers',
    title: 'Scoping: propor respostas',
    description: 'Grava PROPOSTAS de resposta tiradas de uma gravação ou das notas, inclusive para COMPLEMENTAR perguntas que o pré-vendas já respondeu (mode complement: proponha só o que falta, sem repetir o que já está anotado). Nada vira resposta: um humano aceita, edita ou rejeita na aba "Para revisar". Cada proposta precisa de citação literal (source.quote); sem ela é recusada. Proponha só o que o cliente disse de fato, no formato do tipo da pergunta (valueFormats de scoping_get_session). Não chute contagens de configuração (gatilhos, macros etc.) que o cliente não falou.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: SESSION_PROP,
        proposals: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              questionKey: { type: 'string' },
              value: { description: 'Valor no formato do tipo da pergunta.' },
              note: { type: 'string', description: 'Comentário que acompanha a resposta (ex.: contexto, ressalva).' },
              confidence: { type: 'string', enum: ['alta', 'media', 'baixa'] },
              rationale: { type: 'string', description: 'Por que esta resposta, em uma frase.' },
              mode: { type: 'string', enum: ['complement', 'replace'], description: 'complement (padrão quando já há resposta): junta com o que o pré-vendas anotou (texto acrescentado, opções e linhas somadas). replace: substitui, use só se a gravação contradiz a anotação, e diga isso no rationale.' },
              source: {
                type: 'object',
                properties: {
                  provider: { type: 'string', enum: ['tldv', 'claude_meetings', 'notes', 'other'] },
                  meetingTitle: { type: 'string' },
                  meetingDate: { type: 'string', description: 'AAAA-MM-DD' },
                  url: { type: 'string', description: 'Link da gravação (de preferência já no minuto do trecho).' },
                  timestamp: { type: 'string', description: 'Minuto do trecho, ex.: "00:23:41".' },
                  quote: { type: 'string', description: 'Citação literal da transcrição. Obrigatória.' },
                },
                required: ['provider', 'quote'],
                additionalProperties: false,
              },
            },
            required: ['questionKey', 'value', 'confidence', 'source'],
            additionalProperties: false,
          },
        },
      },
      required: ['sessionId', 'proposals'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: proposeInput,
    run: scopingProposeAnswers,
  },
  {
    name: 'scoping_set_pending',
    title: 'Scoping: marcar pendência',
    description: 'Marca uma pergunta como pendente, com dono e prazo (ex.: "o cliente vai confirmar com a TI até sexta"). Não age sobre pergunta já respondida.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: SESSION_PROP,
        questionKey: { type: 'string' },
        owner: { type: 'string', description: 'Pessoa ou área do cliente ou da Aktie.' },
        dueDate: { type: 'string', description: 'AAAA-MM-DD' },
        note: { type: 'string' },
      },
      required: ['sessionId', 'questionKey', 'owner', 'dueDate'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: setPendingInput,
    run: scopingSetPending,
  },
  {
    name: 'scoping_append_notes',
    title: 'Scoping: complementar as notas',
    description: 'Acrescenta um bloco ao fim das notas da sessão (nunca apaga): o que a gravação trouxe e não cabe em nenhuma pergunta, como participantes e cargos, contexto do negócio e próximos passos combinados. Não repita o que já está nas notas (veja scoping_get_notes).',
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: SESSION_PROP,
        text: { type: 'string' },
        sourceLabel: { type: 'string', description: 'Ex.: "tl;dv · Discovery 24/11".' },
      },
      required: ['sessionId', 'text'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: appendNotesInput,
    run: scopingAppendNotes,
  },
  {
    name: 'scoping_preview_estimate',
    title: 'Scoping: simular horas',
    description: 'Simula as horas com as respostas ACEITAS da sessão, no mesmo motor do simulate_estimate. Não grava nada.',
    inputSchema: { type: 'object', properties: { sessionId: SESSION_PROP }, required: ['sessionId'], additionalProperties: false },
    annotations: READ_ONLY,
    input: sessionIdInput,
    run: scopingPreviewEstimate,
  },
  {
    name: 'scoping_get_notes',
    title: 'Scoping: notas da reunião',
    description: 'Notas livres que o pré-vendas escreveu na sessão. Úteis para propor respostas (provider "notes").',
    inputSchema: { type: 'object', properties: { sessionId: SESSION_PROP }, required: ['sessionId'], additionalProperties: false },
    annotations: READ_ONLY,
    input: sessionIdInput,
    run: scopingGetNotes,
  },
  {
    name: 'scoping_export',
    title: 'Scoping: exportar',
    description: 'A sessão em Markdown (respostas, status e pendências), e o link do .xlsx no formato do template.',
    inputSchema: { type: 'object', properties: { sessionId: SESSION_PROP, language: LANG_PROP }, required: ['sessionId'], additionalProperties: false },
    annotations: READ_ONLY,
    input: exportInput,
    run: scopingExport,
  },
];

const LOCALIZED_PROP = { type: 'object', properties: { pt: { type: 'string' }, en: { type: 'string' }, es: { type: 'string' } }, additionalProperties: false };

const CHANGELOG_ITEMS_PROP = {
  type: 'array',
  description: 'Itens da publicação. kind: new (novidade), improved (melhoria) ou fixed (correção). feature: área do Tool Center. date: dia da mudança (AAAA-MM-DD). text: o texto em pt, en e es.',
  items: {
    type: 'object',
    properties: {
      kind: { type: 'string', enum: CHANGELOG_KINDS },
      feature: { type: 'string', enum: FEATURE_KEYS },
      date: { type: 'string', description: 'AAAA-MM-DD' },
      text: LOCALIZED_PROP,
    },
    required: ['kind', 'feature', 'text'],
    additionalProperties: false,
  },
};

const CHANGELOG_TOOLS: Tool[] = [
  {
    name: 'changelog_list',
    title: 'Changelog: listar',
    description: 'Rascunhos (padrão) ou publicações do changelog, mais recentes primeiro, com título, resumo e itens nos 3 idiomas. Use antes de criar, para não duplicar.',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['draft', 'published'], description: 'Padrão: draft.' },
        limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Padrão: 10.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: changelogListInput,
    run: changelogList,
  },
  {
    name: 'changelog_create_draft',
    title: 'Changelog: criar rascunho',
    description: 'Cria um RASCUNHO no changelog do Tool Center (título, resumo e itens em pt, en e es). Não publica: um SE ou admin revisa e publica pela tela do Changelog.',
    inputSchema: {
      type: 'object',
      properties: {
        release: { type: 'string', description: 'Rótulo opcional (ex.: "15/12/2026").' },
        title: LOCALIZED_PROP,
        summary: LOCALIZED_PROP,
        items: CHANGELOG_ITEMS_PROP,
      },
      required: ['title'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: changelogCreateInput,
    run: changelogCreateDraft,
  },
  {
    name: 'changelog_update_draft',
    title: 'Changelog: editar rascunho',
    description: 'Edita um rascunho do changelog (id de changelog_list). Campo omitido continua como está; items, se enviado, substitui a lista inteira. Publicações não se editam por aqui.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer' },
        release: { type: 'string' },
        title: LOCALIZED_PROP,
        summary: LOCALIZED_PROP,
        items: CHANGELOG_ITEMS_PROP,
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input: changelogUpdateInput,
    run: changelogUpdateDraft,
  },
];

const PLAN_CATEGORY = { type: 'string', enum: PLANEJAMENTO_CATEGORIAS, description: 'TOOL_CENTER, ESTRUTURACAO (Estruturação), PROCESSOS ou DOCUMENTACOES (Documentações).' };
const PLAN_STATUS = { type: 'string', enum: PLANEJAMENTO_STATUS, description: 'BACKLOG (a fazer), DOING (em andamento) ou DONE (concluído).' };

const PLANEJAMENTO_TOOLS: Tool[] = [
  {
    name: 'planejamento_list',
    title: 'Planejamento: listar itens',
    description: 'Itens do kanban do Planejamento (Pre Sales Ops), mais novos primeiro, com contagem por coluna. Filtros opcionais por status, categoria, responsável e texto.',
    inputSchema: {
      type: 'object',
      properties: {
        status: PLAN_STATUS,
        category: PLAN_CATEGORY,
        assignee: { type: 'string', description: 'id do responsável (planejamento_people), "me" ou "none" (sem responsável).' },
        query: { type: 'string', description: 'Busca no título e na descrição.' },
        limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Padrão: 50.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: planejamentoListInput,
    run: planejamentoList,
  },
  {
    name: 'planejamento_check_duplicates',
    title: 'Planejamento: checar duplicidade',
    description: 'Procura itens com título parecido (sem acento, caixa ou palavras vazias; inclui concluídos). Use antes de criar ou renomear um item.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        ignoreId: { type: 'string', description: 'Ao renomear: id do próprio item, para não comparar com ele mesmo.' },
      },
      required: ['title'],
      additionalProperties: false,
    },
    annotations: READ_ONLY,
    input: planejamentoCheckInput,
    run: planejamentoCheckDuplicates,
  },
  {
    name: 'planejamento_create',
    title: 'Planejamento: criar item',
    description: 'Cria um card no Planejamento. Se já existir item com título parecido, NÃO cria e devolve os parecidos; só repita com allowDuplicate: true se o usuário confirmar que é outro trabalho.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Título curto e específico (até 200 caracteres).' },
        description: { type: 'string' },
        category: PLAN_CATEGORY,
        status: { ...PLAN_STATUS, description: 'Padrão: BACKLOG.' },
        assigneeId: { type: 'string', description: 'id de planejamento_people ou "me". Omitido: sem responsável.' },
        allowDuplicate: { type: 'boolean', description: 'Criar mesmo havendo item parecido (só com confirmação do usuário).' },
      },
      required: ['title', 'category'],
      additionalProperties: false,
    },
    annotations: CREATES,
    input: planejamentoCreateInput,
    run: planejamentoCreate,
  },
  {
    name: 'planejamento_update',
    title: 'Planejamento: editar ou mover item',
    description: 'Edita um card (id de planejamento_list) ou o move de coluna pelo status. Campo omitido continua como está. Renomear para um título parecido com outro item exige allowDuplicate: true.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        description: { type: ['string', 'null'] },
        category: PLAN_CATEGORY,
        status: PLAN_STATUS,
        assigneeId: { type: ['string', 'null'], description: 'id, "me", ou null para tirar o responsável.' },
        allowDuplicate: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    input: planejamentoUpdateInput,
    run: planejamentoUpdate,
  },
  {
    name: 'planejamento_people',
    title: 'Planejamento: pessoas',
    description: 'Quem pode ser responsável por um item (usuários com acesso ao Pre-Sales Ops), com o seu id em "me".',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY,
    input: planejamentoPeopleInput,
    run: planejamentoPeople,
  },
];

const ALL_TOOLS: Tool[] = [
  ...TOOLS,
  ...(scopingToolsEnabled ? SCOPING_TOOLS : []),
  ...(changelogToolsEnabled ? CHANGELOG_TOOLS : []),
  ...PLANEJAMENTO_TOOLS,
];

/**
 * Ferramentas que escrevem, e a área de cada uma: quem tem só leitura nessa
 * área (Admin › Permissões por segmento) não as vê em tools/list, e a chamada
 * é recusada em lib/toolcenter*.ts de qualquer forma.
 */
const WRITE_TOOLS: Record<string, AccessArea> = {
  create_project: 'scopes',
  create_estimate_version: 'scopes',
  scoping_create_session: 'scoping',
  scoping_propose_answers: 'scoping',
  scoping_set_pending: 'scoping',
  scoping_append_notes: 'scoping',
  planejamento_create: 'preSalesOps',
  planejamento_update: 'preSalesOps',
};

function toolsFor(ctx: ToolCenterContext): Tool[] {
  return ALL_TOOLS.filter((tool) => {
    // Changelog: só para quem escreve no changelog (ferramentas do SE / admin).
    if (tool.name.startsWith('changelog_')) return canEditChangelog(ctx);
    // Planejamento: só para quem tem acesso ao Pre-Sales Ops.
    if (tool.name.startsWith('planejamento_') && !canReadPlanejamento(ctx)) return false;
    const area = WRITE_TOOLS[tool.name];
    return !area || canWriteArea(ctx.user as any, area);
  });
}

// ---------------------------------------------------------------------------
// JSON-RPC
// ---------------------------------------------------------------------------

type JsonRpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: any };

const rpcResult = (id: JsonRpcMessage['id'], result: unknown) => ({ jsonrpc: '2.0', id, result });
const rpcError = (id: JsonRpcMessage['id'], code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

function appOrigin(req: Request): string {
  const configured = String(process.env.NEXTAUTH_URL || '').replace(/\/$/, '');
  if (configured && !configured.includes('localhost')) return configured;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (host) return `${req.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https')}://${host}`;
  return configured || new URL(req.url).origin;
}

async function callTool(ctx: ToolCenterContext, params: any) {
  const tool = ALL_TOOLS.find((t) => t.name === params?.name);
  if (!tool) return null;
  const parsed = tool.input.safeParse(params?.arguments ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.') || '(argumentos)'}: ${i.message}`).join('; ');
    return { content: [{ type: 'text', text: `Argumentos inválidos — ${issues}` }], isError: true };
  }
  try {
    const result = await tool.run(ctx, parsed.data);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      structuredContent: Array.isArray(result) ? { results: result } : result,
    };
  } catch (e: any) {
    if (e instanceof ToolCenterError) return { content: [{ type: 'text', text: e.message }], isError: true };
    console.error(`[mcp] ${tool.name} falhou:`, e);
    return { content: [{ type: 'text', text: 'Erro interno no Tool Center. Tente de novo; se persistir, avise o time.' }], isError: true };
  }
}

async function handleMessage(ctx: ToolCenterContext, msg: JsonRpcMessage) {
  // Notificações e respostas não levam resposta.
  if (msg.id === undefined || msg.id === null || !msg.method) return null;
  switch (msg.method) {
    case 'initialize': {
      const requested = msg.params?.protocolVersion;
      return rpcResult(msg.id, {
        protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : SUPPORTED_PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return rpcResult(msg.id, {});
    case 'tools/list':
      return rpcResult(msg.id, {
        tools: toolsFor(ctx).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
      });
    case 'tools/call': {
      const result = await callTool(ctx, msg.params);
      return result ? rpcResult(msg.id, result) : rpcError(msg.id, -32602, `Ferramenta desconhecida: ${msg.params?.name}`);
    }
    default:
      return rpcError(msg.id, -32601, `Método não suportado: ${msg.method}`);
  }
}

export async function POST(req: Request) {
  const user = await authenticateApiKey(req);
  if (!user) {
    return NextResponse.json(rpcError(null, -32001, 'Chave de API ausente, inválida ou revogada. Gere uma no Perfil do Tool Center.'), {
      status: 401,
      headers: { 'WWW-Authenticate': 'Bearer realm="toolcenter"' },
    });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(rpcError(null, -32700, 'JSON inválido.'), { status: 400 });
  }

  const ctx: ToolCenterContext = { user, origin: appOrigin(req) };
  const messages: JsonRpcMessage[] = Array.isArray(body) ? body : [body];
  const responses = (await Promise.all(messages.map((m) => handleMessage(ctx, m)))).filter(Boolean);

  if (!responses.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? responses : responses[0]);
}

// Sem SSE nem sessão: GET e DELETE não se aplicam no modo sem estado.
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}

export async function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
