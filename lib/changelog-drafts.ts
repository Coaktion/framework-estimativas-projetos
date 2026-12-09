/**
 * Rascunhos do changelog escritos junto com o código.
 *
 * Toda mudança de código acrescenta aqui um rascunho (pt, en, es) descrevendo
 * as novidades, melhorias e correções. Ao abrir /changelog, um SE ou admin
 * importa os rascunhos novos como RASCUNHO, para alguém revisar, ajustar e
 * publicar pela tela. A exceção é o que já foi revisado e anunciado: com
 * `publishedAt`, a publicação entra no ar sozinha (ex.: o changelog que
 * acompanha uma subida para a produção). A `key` nunca muda (é ela que impede
 * importar o mesmo rascunho duas vezes); rascunho descartado na tela não volta.
 *
 * Cada item pode ter `date` (AAAA-MM-DD): a tela agrupa a publicação por dia.
 */
import type { ChangelogItem, ChangelogKind, CodeChangelogDraft } from './changelog';

/**
 * Rascunhos antigos que foram juntados numa publicação nova: se ainda estiverem
 * no banco (rascunho ou publicados), vão para descartados ao abrir /changelog.
 */
export const CODE_CHANGELOG_SUPERSEDED: string[] = [
  '2026-11-tool-center-v3',
  '2026-12-training-tiers-segment-permissions',
];

const item = (date: string, kind: ChangelogKind, feature: string, pt: string, en: string, es: string): ChangelogItem => ({
  date, kind, feature, text: { pt, en, es },
});

export const CODE_CHANGELOG_DRAFTS: CodeChangelogDraft[] = [
  {
    key: '2026-12-09-master-desde-18-11',
    publishedAt: '2026-12-09',
    release: '18/11 a 09/12/2026',
    title: {
      pt: 'Tudo o que mudou no Tool Center de 18/11 a 09/12',
      en: 'Everything that changed in the Tool Center from Nov 18 to Dec 9',
      es: 'Todo lo que cambió en el Tool Center del 18/11 al 09/12',
    },
    summary: {
      pt: 'O resumo completo desde a subida de 18/11, dia a dia: faseamento e região nas estimativas, migração de dados na Calculadora AE, treinamento em níveis, permissões por segmento, a biblioteca de demos do ZD Auto Config e, a partir de hoje, Sugestões/Bugs e este changelog para todos.',
      en: 'The full summary since the Nov 18 release, day by day: phasing and region in estimates, data migration in the AE Calculator, training tiers, segment permissions, the ZD Auto Config demo library and, from today, Suggestions/Bugs and this changelog for everyone.',
      es: 'El resumen completo desde la publicación del 18/11, día a día: fases y región en las estimaciones, migración de datos en la Calculadora AE, capacitación por niveles, permisos por segmento, la biblioteca de demos del ZD Auto Config y, desde hoy, Sugerencias/Bugs y este changelog para todos.',
    },
    items: [
      // ── 09/12 ──────────────────────────────────────────────────────────────
      item('2026-12-09', 'new', 'changelog',
        'Sugestões/Bugs e Changelog liberados para todos: o botão no cabeçalho abre uma janela para enviar bug ou sugestão (com anexos e prints colados direto no texto); SE e admin acompanham em Relatos, com status; e esta página reúne as novidades.',
        'Suggestions/Bugs and Changelog are now open to everyone: the header button opens a window to send a bug or suggestion (with attachments and screenshots pasted right into the text); SEs and admins follow them up in Reports, with a status; and this page gathers what is new.',
        'Sugerencias/Bugs y Changelog disponibles para todos: el botón del encabezado abre una ventana para enviar un bug o una sugerencia (con adjuntos y capturas pegadas directo en el texto); los SE y admins los siguen en Reportes, con estado; y esta página reúne las novedades.'),
      item('2026-12-09', 'new', 'website',
        'O sininho avisa quando um relato seu é resolvido, com a nota de quem resolveu e o link para a página de onde ele foi enviado.',
        'The bell tells you when one of your reports is solved, with the note from whoever solved it and a link to the page it was sent from.',
        'La campanita avisa cuando un reporte tuyo se resuelve, con la nota de quien lo resolvió y el enlace a la página desde donde se envió.'),
      item('2026-12-09', 'new', 'estimates',
        'Região do projeto no cabeçalho da versão: LATAM BR, SSAC, AMER ou EMEA (estimativa nova começa em LATAM BR). LATAM BR soma um buffer sobre o total de horas, em linha própria no Resumo de Horas, nos detalhamentos, na exportação, no prompt e no MCP. O percentual é a variável REGION_BUFFER_BR do Admin (10%) e fica gravado na versão.',
        'Project region in the version header: LATAM BR, SSAC, AMER or EMEA (new estimates start in LATAM BR). LATAM BR adds a buffer on the total hours, on its own line in the Hours Summary, breakdowns, export, prompt and MCP. The percentage is the REGION_BUFFER_BR variable in Admin (10%) and is saved in the version.',
        'Región del proyecto en el encabezado de la versión: LATAM BR, SSAC, AMER o EMEA (la estimación nueva empieza en LATAM BR). LATAM BR suma un buffer sobre el total de horas, en línea propia en el Resumen de Horas, los detalles, la exportación, el prompt y el MCP. El porcentaje es la variable REGION_BUFFER_BR del Admin (10%) y queda guardado en la versión.'),
      item('2026-12-09', 'new', 'estimates',
        'Fase do item com duas opções novas: "Todas as fases" (horas divididas igualmente, como o Go-Live) e "Dividir por fase…" (a quantidade de cada fase, com aviso se a soma não bater). O seletor em lote do módulo e da subcategoria também ganhou "Todas as fases".',
        'Item phase has two new options: "All phases" (hours split evenly, like Go-Live) and "Split by phase…" (the quantity in each phase, with a warning if the sum does not match). The batch selector for modules and subcategories also gained "All phases".',
        'La fase del ítem tiene dos opciones nuevas: "Todas las fases" (horas divididas en partes iguales, como el Go-Live) y "Dividir por fase…" (la cantidad de cada fase, con aviso si la suma no coincide). El selector en lote del módulo y de la subcategoría también ganó "Todas las fases".'),
      item('2026-12-09', 'new', 'zdAutoConfig',
        'Biblioteca de demos padrão: 18 demos prontas (15 de atendimento ao cliente e 3 de atendimento interno: ITSM, RH e CSC) em pt-br, en-us e es, com busca, filtro por tipo de atendimento, prévia, download da planilha original e uso direto no fluxo de provisionamento. A planilha personalizada continua disponível.',
        'Standard demo library: 18 ready-made demos (15 customer service and 3 internal service: ITSM, HR and Shared Services) in pt-br, en-us and es, with search, a service-type filter, preview, download of the original spreadsheet and direct use in the provisioning flow. Custom spreadsheets are still available.',
        'Biblioteca de demos estándar: 18 demos listas (15 de atención al cliente y 3 de atención interna: ITSM, RR. HH. y CSC) en pt-br, en-us y es, con búsqueda, filtro por tipo de atención, vista previa, descarga de la planilla original y uso directo en el flujo de aprovisionamiento. La planilla personalizada sigue disponible.'),
      item('2026-12-09', 'improved', 'zdAutoConfig',
        'O código da demo é escolhido por quem executa (o da biblioteca é só sugestão). Com código diferente, mudam o identificador, o subdomínio da marca e o prefixo das tags, para duas cópias da mesma demo conviverem no mesmo ambiente.',
        'Whoever runs it chooses the demo code (the library one is only a suggestion). With a different code, the identifier, the brand subdomain and the tag prefix change, so two copies of the same demo can live in the same environment.',
        'Quien ejecuta elige el código de la demo (el de la biblioteca es solo una sugerencia). Con un código distinto cambian el identificador, el subdominio de la marca y el prefijo de las etiquetas, para que dos copias de la misma demo convivan en el mismo entorno.'),
      item('2026-12-09', 'improved', 'zdAutoConfig',
        'Escolha da demo guiada pela lateral: idioma (com bandeiras), código, passos manuais, Copilot e AI Agents da demo escolhida; tutorial "Como usar" com balão na primeira visita e o guia de configuração do OAuth.',
        'Demo selection guided by the side panel: language (with flags), code, manual steps, Copilot and AI Agents for the chosen demo; a "How to use" tutorial with a first-visit tip and the OAuth setup guide.',
        'Elección de la demo guiada por el panel lateral: idioma (con banderas), código, pasos manuales, Copilot y AI Agents de la demo elegida; tutorial "Cómo usar" con globo en la primera visita y la guía de configuración del OAuth.'),
      // ── 08/12 ──────────────────────────────────────────────────────────────
      item('2026-12-08', 'new', 'estimates',
        'Nível de treinamento na seção Treinamentos: Handover soma duas sessões fixas (2 h para admins e 1 h para agentes, ajustáveis); Enablement e Ownership mantêm a escolha de itens, cada um com as horas do nível. Projetos novos começam em Enablement; versões antigas ficam como estavam até alguém escolher um nível.',
        'Training tier in the Training section: Handover adds two fixed sessions (2 h for admins and 1 h for agents, adjustable); Enablement and Ownership keep the item picking, each with the tier\'s hours. New projects start in Enablement; older versions stay as they were until someone picks a tier.',
        'Nivel de capacitación en la sección Capacitación: Handover suma dos sesiones fijas (2 h para administradores y 1 h para agentes, ajustables); Enablement y Ownership mantienen la selección de ítems, cada uno con las horas del nivel. Los proyectos nuevos empiezan en Enablement; las versiones anteriores siguen como estaban hasta que alguien elija un nivel.'),
      item('2026-12-08', 'improved', 'estimates',
        'Os treinamentos de CallWe, Condicionais avançadas e Gerenciador de tickets saíram das estimativas com nível.',
        'CallWe, Advanced conditions and Ticket manager trainings were removed from estimates with a tier.',
        'Las capacitaciones de CallWe, Condicionales avanzadas y Gestor de tickets salieron de las estimaciones con nivel.'),
      item('2026-12-08', 'new', 'aeCalculator',
        'A Calculadora pede o nível de treinamento (Sem treinamento, Handover, Enablement ou Ownership), com uma descrição curta de cada um e aviso em destaque para "Sem treinamento". As horas vêm dos mesmos níveis da estimativa, e a estimativa criada a partir da Calculadora já sai com o nível escolhido.',
        'The Calculator asks for the training level (No training, Handover, Enablement or Ownership), with a short description of each and a prominent warning for "No training". Hours come from the same tiers as estimates, and an estimate created from the Calculator keeps the chosen tier.',
        'La Calculadora pide el nivel de capacitación (Sin capacitación, Handover, Enablement u Ownership), con una descripción corta de cada uno y una advertencia destacada para "Sin capacitación". Las horas vienen de los mismos niveles de la estimación, y la estimación creada desde la Calculadora ya sale con el nivel elegido.'),
      item('2026-12-08', 'new', 'admin',
        'Admin › Biblioteca › Treinamentos: horas de cada item no Enablement e no Ownership, horas padrão do Handover, e incluir, criar ou tirar itens de treinamento.',
        'Admin › Library › Training: each item\'s hours in Enablement and Ownership, default Handover hours, and adding, creating or removing training items.',
        'Admin › Biblioteca › Capacitación: horas de cada ítem en Enablement y Ownership, horas predeterminadas del Handover, y agregar, crear o quitar ítems de capacitación.'),
      item('2026-12-08', 'new', 'admin',
        'Admin › Usuários › Permissões por segmento: a matriz de quem vê cada área (Projetos, Calculadora, Agendamento, Estudos...), quem vê as estimativas dos AEs, o Relatório Executivo e as ferramentas do SE. ADMIN tem sempre todas as permissões.',
        'Admin › Users › Segment permissions: the matrix of who sees each area (Projects, Calculator, Booking, Studies...), who sees AEs\' estimates, the Executive report and the SE tools. ADMIN always has every permission.',
        'Admin › Usuarios › Permisos por segmento: la matriz de quién ve cada área (Proyectos, Calculadora, Agendamiento, Estudios...), quién ve las estimaciones de los AE, el Informe Ejecutivo y las herramientas del SE. ADMIN siempre tiene todos los permisos.'),
      // ── 03/12 ──────────────────────────────────────────────────────────────
      item('2026-12-03', 'new', 'zdAutoConfig',
        'Aba "Excluir demo": analisa tudo o que pertence a um código de demo (gatilhos, macros, views, formulários, campos, SLAs, grupos, marca...), pede backup e confirmação e exclui na ordem certa, com log ao vivo e botão Interromper. Em ambiente compartilhado, só o dono ou um admin.',
        '"Delete demo" tab: analyzes everything that belongs to a demo code (triggers, macros, views, forms, fields, SLAs, groups, brand...), asks for a backup and confirmation, and deletes in the right order, with a live log and a Stop button. In a shared environment, only the owner or an admin.',
        'Pestaña "Eliminar demo": analiza todo lo que pertenece a un código de demo (disparadores, macros, vistas, formularios, campos, SLA, grupos, marca...), pide respaldo y confirmación, y elimina en el orden correcto, con registro en vivo y botón Interrumpir. En un entorno compartido, solo el dueño o un admin.'),
      // ── 02/12 ──────────────────────────────────────────────────────────────
      item('2026-12-02', 'improved', 'zdAutoConfig',
        'Gatilhos de roteamento usam a marca da demo (ticket criado + canal + marca) e não roteiam mais tickets de outras marcas; gatilho novo para e-mail, com escolha de cada gatilho no painel de seleção.',
        'Routing triggers use the demo brand (ticket created + channel + brand) and no longer route other brands\' tickets; a new email trigger, with each trigger selectable in the selection panel.',
        'Los disparadores de enrutamiento usan la marca de la demo (ticket creado + canal + marca) y ya no enrutan tickets de otras marcas; nuevo disparador de correo, con la elección de cada disparador en el panel de selección.'),
      item('2026-12-02', 'new', 'zdAutoConfig',
        'Views de caso de uso (aba 3b da planilha), com módulo e seleção próprios, filtro pela marca e por opção de campo, colunas, agrupamento e ordenação.',
        'Use-case views (sheet tab 3b), with their own module and selection, filtering by brand and field option, columns, grouping and sorting.',
        'Vistas de caso de uso (pestaña 3b de la planilla), con módulo y selección propios, filtro por marca y por opción de campo, columnas, agrupación y orden.'),
      // ── 01/12 ──────────────────────────────────────────────────────────────
      item('2026-12-01', 'new', 'estimates',
        'Faseamento do projeto: "Número de fases" no cabeçalho da versão; com 2 ou mais fases, cada item (da biblioteca, personalizado ou app do Marketplace) escolhe a sua fase, e o cabeçalho de cada módulo e subcategoria tem "Fase de todos".',
        'Project phasing: "Number of phases" in the version header; with 2 or more phases, each item (library, custom or Marketplace app) picks its phase, and each module and subcategory header has "Phase for all".',
        'Fases del proyecto: "Número de fases" en el encabezado de la versión; con 2 o más fases, cada ítem (de la biblioteca, personalizado o app del Marketplace) elige su fase, y el encabezado de cada módulo y subcategoría tiene "Fase de todos".'),
      item('2026-12-01', 'new', 'estimates',
        'Detalhamento por Categoria por Fase, em acordeão: a aba "Todas as fases" mostra a matriz categoria × fase e cada "Fase N" traz Base, Discovery, Validação, GP, DRN e Total. As horas de Go-Live são divididas igualmente entre as fases; exportação e prompt trazem as fases.',
        'Breakdown by Category by Phase, as an accordion: the "All phases" tab shows the category × phase matrix and each "Phase N" shows Base, Discovery, Validation, PM, DRN and Total. Go-Live hours are split evenly across phases; export and prompt include the phases.',
        'Detalle por Categoría por Fase, en acordeón: la pestaña "Todas las fases" muestra la matriz categoría × fase y cada "Fase N" trae Base, Discovery, Validación, GP, DRN y Total. Las horas de Go-Live se dividen en partes iguales entre las fases; la exportación y el prompt traen las fases.'),
      item('2026-12-01', 'improved', 'estimates',
        'Os detalhamentos seguem uma ordem fixa: Workshop, Solution Design, os demais módulos (do maior para o menor), Treinamento e Go-Live.',
        'Breakdowns follow a fixed order: Workshop, Solution Design, the other modules (largest to smallest), Training and Go-Live.',
        'Los detalles siguen un orden fijo: Workshop, Solution Design, los demás módulos (del mayor al menor), Capacitación y Go-Live.'),
      item('2026-12-01', 'new', 'estimates',
        'MCP do Tool Center: simular e criar versões com fases (número de fases, fase de cada item e padrão por módulo ou subcategoria), com as horas por fase no resultado.',
        'Tool Center MCP: simulate and create versions with phases (number of phases, each item\'s phase and defaults by module or subcategory), with hours by phase in the result.',
        'MCP del Tool Center: simular y crear versiones con fases (número de fases, fase de cada ítem y valor predeterminado por módulo o subcategoría), con las horas por fase en el resultado.'),
      // ── 30/11 ──────────────────────────────────────────────────────────────
      item('2026-11-30', 'new', 'aeCalculator',
        'Seção "Migração de dados" com o discovery do Playbook do AE: plataforma de origem, guia de levantamento, volumetria, perguntas que mudam o esforço e exceções. Estimativa com migração sempre pede o SC ("CONSULTAR SC", com o motivo).',
        '"Data migration" section with the AE Playbook discovery: source platform, survey guide, volumes, questions that change the effort and exceptions. An estimate with migration always calls for the SC ("CONSULT SC", with the reason).',
        'Sección "Migración de datos" con el discovery del Playbook del AE: plataforma de origen, guía de relevamiento, volumetría, preguntas que cambian el esfuerzo y excepciones. Una estimación con migración siempre pide al SC ("CONSULTAR SC", con el motivo).'),
      item('2026-11-30', 'new', 'estimates',
        'Módulo "Migração de dados" no escopo: "Criar estimativa" a partir da estimativa do AE marca o módulo, cria as linhas a partir do discovery e mostra ao SC e ao Dev o resumo do que o AE preencheu, com aviso enquanto a estimativa técnica não tem horas.',
        '"Data migration" module in the scope: "Create estimate" from the AE estimate selects the module, creates the lines from the discovery and shows the SC and Dev a summary of what the AE filled in, with a warning while the technical estimate has no hours.',
        'Módulo "Migración de datos" en el alcance: "Crear estimación" desde la estimación del AE marca el módulo, crea las líneas a partir del discovery y muestra al SC y al Dev el resumen de lo que completó el AE, con aviso mientras la estimación técnica no tenga horas.'),
      // ── 23/11 ──────────────────────────────────────────────────────────────
      item('2026-11-23', 'new', 'estimates',
        'Alerta vermelho acima do Resumo de Horas sempre que a estimativa tem AI Agents: o serviço gerenciado é obrigatório na proposta.',
        'A red alert above the Hours Summary whenever the estimate has AI Agents: managed service is mandatory in the proposal.',
        'Alerta rojo arriba del Resumen de Horas siempre que la estimación tiene AI Agents: el servicio gestionado es obligatorio en la propuesta.'),
      // ── 18/11 ──────────────────────────────────────────────────────────────
      item('2026-11-18', 'new', 'estimates',
        'Botão na barra inferior para ocultar ou mostrar as linhas vazias, e a identificação da versão pode ser editada a qualquer momento, sem criar versão nova.',
        'A button in the bottom bar hides or shows empty lines, and the version identification can be edited at any time, without creating a new version.',
        'Botón en la barra inferior para ocultar o mostrar las líneas vacías, y la identificación de la versión se puede editar en cualquier momento, sin crear una versión nueva.'),
      item('2026-11-18', 'new', 'estimates',
        'Quem criou (ou um admin) pode excluir um projeto, uma versão ou uma estimativa da Calculadora. Os admins veem e restauram tudo em Admin › Estimativas excluídas.',
        'Whoever created it (or an admin) can delete a project, a version or a Calculator estimate. Admins see and restore everything in Admin › Deleted estimates.',
        'Quien lo creó (o un admin) puede eliminar un proyecto, una versión o una estimación de la Calculadora. Los admins ven y restauran todo en Admin › Estimaciones eliminadas.'),
      item('2026-11-18', 'new', 'estimates',
        'Copiar como prompt (v3): sai no idioma da tela e traz mais detalhes (canais, integrações, horas por fase, a origem de cada número, outras versões, itens que não contam) e as notas do Zoho como contexto interno; as flags de supressão agora batem com os itens.',
        'Copy as prompt (v3): follows the screen language and includes more detail (channels, integrations, hours by phase, where each number comes from, other versions, items that do not count) and Zoho notes as internal context; suppression flags now match the items.',
        'Copiar como prompt (v3): sale en el idioma de la pantalla y trae más detalles (canales, integraciones, horas por fase, el origen de cada número, otras versiones, ítems que no cuentan) y las notas de Zoho como contexto interno; las flags de supresión ahora coinciden con los ítems.'),
      item('2026-11-18', 'improved', 'aeCalculator',
        '"Intents" agora é "Tópicos", como na Zendesk, e os fatores de plano ficaram separados por SKU (Customer Service e Employee Service).',
        '"Intents" is now "Topics", as in Zendesk, and plan factors are now separate by SKU (Customer Service and Employee Service).',
        '"Intents" ahora es "Temas", como en Zendesk, y los factores de plan quedaron separados por SKU (Customer Service y Employee Service).'),
      item('2026-11-18', 'new', 'aeCalculator',
        '"Criar estimativa" leva as quantidades da Calculadora para um projeto do Framework (novo ou versão nova), e o SC passa a ver as estimativas dos AEs no histórico da Calculadora.',
        '"Create estimate" takes the Calculator quantities into a Framework project (new or a new version), and SCs now see AEs\' estimates in the Calculator history.',
        '"Crear estimación" lleva las cantidades de la Calculadora a un proyecto del Framework (nuevo o versión nueva), y el SC pasa a ver las estimaciones de los AE en el historial de la Calculadora.'),
      item('2026-11-18', 'new', 'admin',
        'Atalhos configuráveis (Treinamento, Workshop, Go-live e os que o admin criar) com regras por módulo, item, subcategoria, tipo de projeto, plano e SKU.',
        'Configurable shortcuts (Training, Workshop, Go-live and any the admin creates) with rules by module, item, subcategory, project type, plan and SKU.',
        'Atajos configurables (Capacitación, Workshop, Go-live y los que cree el admin) con reglas por módulo, ítem, subcategoría, tipo de proyecto, plan y SKU.'),
      item('2026-11-18', 'improved', 'website',
        'Foto do Google no avatar e menu reorganizado: Estimativas, Calculadora, Agendamento e Criador de Pastas | Radar, Estudos e ZD Auto Config.',
        'Google photo in the avatar and a reorganized menu: Estimates, Calculator, Booking and Folder Creator | Radar, Studies and ZD Auto Config.',
        'Foto de Google en el avatar y menú reorganizado: Estimaciones, Calculadora, Agendamiento y Creador de Carpetas | Radar, Estudios y ZD Auto Config.'),
      item('2026-11-18', 'new', 'radar',
        'Fila de triagem com abas por módulo (AI Agents, Copilot, Support, Voz, WFM, QA…) e uma aba de EAPs, título com o nome da feature, links em pt-br e leitura em espanhol para quem usa o portal em es; ordenação por relevância ou por data de publicação.',
        'Triage queue with tabs by module (AI Agents, Copilot, Support, Voice, WFM, QA…) and an EAP tab, the feature name as the title, pt-br links and Spanish reading for those using the portal in es; sorting by relevance or publication date.',
        'Cola de triaje con pestañas por módulo (AI Agents, Copilot, Support, Voz, WFM, QA…) y una pestaña de EAP, título con el nombre de la feature, enlaces en pt-br y lectura en español para quien usa el portal en es; orden por relevancia o por fecha de publicación.'),
      item('2026-11-18', 'new', 'radar',
        'Cada dono decide a sua frente (Demo, Estimativa, Escopo, Estudo); marcar a frente de outra pessoa vira sugestão para ela, com aviso e "Sugerido por…".',
        'Each owner decides their own front (Demo, Estimate, Scope, Study); marking someone else\'s front becomes a suggestion to them, with a notification and "Suggested by…".',
        'Cada dueño decide su frente (Demo, Estimación, Alcance, Estudio); marcar el frente de otra persona se vuelve una sugerencia para ella, con aviso y "Sugerido por…".'),
      item('2026-11-18', 'new', 'radar',
        'Backlog com o score de cada item (vermelho, amarelo, verde), filtro por pessoa e por módulo, cards arrastáveis e arquivamento; Mapa de Artefatos com última atualização e histórico, e atualizar um documento de Estimativa ou de Escopo gera a tarefa de atualizar a skill.',
        'Backlog with each item\'s score (red, yellow, green), filters by person and module, draggable cards and archiving; Artifact Map with the last update and history, and updating an Estimate or Scope document creates the task to update the skill.',
        'Backlog con el puntaje de cada ítem (rojo, amarillo, verde), filtro por persona y por módulo, tarjetas arrastrables y archivo; Mapa de Artefactos con la última actualización y el historial, y actualizar un documento de Estimación o de Alcance genera la tarea de actualizar la skill.'),
      item('2026-11-18', 'new', 'estudos',
        'A planilha de acompanhamento de estudos do time agora vive no portal (matriz, resumo e relatório), e estudo concluído no Radar entra na matriz sozinho.',
        'The team\'s study tracking spreadsheet now lives in the portal (matrix, summary and report), and a study completed in Radar goes into the matrix automatically.',
        'La planilla de seguimiento de estudios del equipo ahora vive en el portal (matriz, resumen e informe), y un estudio terminado en el Radar entra en la matriz solo.'),
      item('2026-11-18', 'new', 'website',
        'Sininho de notificações: avisa quando chega atividade nova no seu Backlog e quando alguém sugere uma frente para você na triagem.',
        'Notification bell: tells you when a new activity arrives in your Backlog and when someone suggests a front to you in triage.',
        'Campanita de notificaciones: avisa cuando llega una actividad nueva a tu Backlog y cuando alguien te sugiere un frente en el triaje.'),
      item('2026-11-18', 'fixed', 'booking',
        'Agendamento: a regra de "espaço livre" ignora maiúsculas, espaços extras e variações de emoji, e a tela de agendar ficou mais limpa.',
        'Booking: the "free time" rule ignores letter case, extra spaces and emoji variations, and the booking screen is cleaner.',
        'Agendamiento: la regla de "tiempo libre" ignora mayúsculas, espacios extra y variaciones de emoji, y la pantalla de agendar quedó más limpia.'),
    ],
  },
];
