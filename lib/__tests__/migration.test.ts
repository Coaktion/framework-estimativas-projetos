/**
 * Módulo de Migração da Calculadora AE: normalização do discovery, campos
 * obrigatórios, fator sugerido e total da avaliação.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_MIGRATION,
  MIGRATION_GUIDES,
  MIGRATION_PLAYBOOK_URL,
  migrationGuideLanguage,
  migrationGuideFor,
  migrationPlaybookUrl,
  migrationHasAttachments,
  migrationHasCustomFields,
  migrationHasMessages,
  MIGRATION_SCOPE_CATEGORY,
  MIGRATION_SCOPE_ITEMS,
  migrationScopeLines,
  writeAeMigrationCopy,
  readAeMigrationCopy,
  isMigrationHoursMissing,
  missingMigrationFields,
  needsSCWithMigration,
  normalizeMigration,
} from '../migration';

const complete = () =>
  normalizeMigration({
    enabled: true,
    platform: 'zendesk',
    entities: ['tickets', 'users', 'organizations'],
    tickets: 150000,
    users: 50000,
    organizations: 10,
    period: 'Todo o histórico',
    attachmentsGb: 40,
    customFields: 12,
    dataQuality: 'good',
    testCycles: 2,
  });

test('normalizeMigration: entrada vazia ou torta vira o padrão desligado', () => {
  assert.deepEqual(normalizeMigration(undefined), EMPTY_MIGRATION);
  const m = normalizeMigration({
    enabled: true,
    platform: 'nao-existe',
    tickets: -5,
    attachmentsGb: 'abc',
    exceptions: ['csat', 'x', 'csat'],
  });
  assert.equal(m.platform, '');
  assert.equal(m.tickets, null);
  assert.equal(m.attachmentsGb, null);
  assert.deepEqual(m.exceptions, ['csat']);
});

test('normalizeMigration: a plataforma define a forma de acesso; "Outra" mantém a escolha do AE', () => {
  assert.equal(normalizeMigration({ platform: 'intercom', access: 'file' }).access, 'api');
  assert.equal(normalizeMigration({ platform: 'osticket' }).access, 'file');
  assert.equal(
    normalizeMigration({ platform: 'other', access: 'api', platformOther: 'Movidesk' }).access,
    'api',
  );
  assert.equal(
    normalizeMigration({ platform: 'zendesk', platformOther: 'ignorado' }).platformOther,
    '',
  );
});

test('missingMigrationFields: desligado não cobra nada; completo não falta nada', () => {
  assert.deepEqual(missingMigrationFields(EMPTY_MIGRATION), []);
  assert.deepEqual(missingMigrationFields(complete()), []);
});

test('missingMigrationFields: artigos só são cobrados quando a entidade está marcada', () => {
  const m = { ...complete(), entities: [...complete().entities, 'articles' as const] };
  assert.deepEqual(missingMigrationFields(m), ['articles']);
  const other = { ...complete(), platform: 'other' as const, platformOther: '' };
  assert.ok(missingMigrationFields(other).includes('platformOther'));
});

test('needsSCWithMigration: migração habilitada exige SC mesmo abaixo dos limites', () => {
  assert.equal(needsSCWithMigration(false, { migration: { enabled: true } }), true);
  assert.equal(needsSCWithMigration(false, {}), false);
  assert.equal(needsSCWithMigration(true, {}), true);
});

test('anexos e média de mensagens: JSON antigo vira sim/não sem quebrar', () => {
  const antigoComGb = normalizeMigration({
    enabled: true,
    attachmentsGb: 40,
    avgMessagesPerTicket: 4.5,
  });
  assert.equal(antigoComGb.hasAttachments, true);
  assert.equal(antigoComGb.migratesConversations, true);
  const antigoSemGb = normalizeMigration({ enabled: true });
  assert.equal(antigoSemGb.hasAttachments, null);
  assert.equal(antigoSemGb.migratesConversations, false);
});

test('responder "não" limpa o valor e conta como respondido', () => {
  const m = normalizeMigration({
    enabled: true,
    hasAttachments: false,
    attachmentsGb: 40,
    migratesConversations: false,
    avgMessagesPerTicket: 3,
  });
  assert.equal(m.attachmentsGb, null);
  assert.equal(m.avgMessagesPerTicket, null);
  const semAnexos = { ...complete(), hasAttachments: false, attachmentsGb: null };
  assert.deepEqual(missingMigrationFields(semAnexos), []);
});

test('anexos: sem resposta cobra a pergunta; "sim" sem GB cobra o volume', () => {
  const semResposta = { ...complete(), hasAttachments: null, attachmentsGb: null };
  assert.deepEqual(missingMigrationFields(semResposta), ['hasAttachments']);
  const simSemGb = { ...complete(), hasAttachments: true, attachmentsGb: null };
  assert.deepEqual(missingMigrationFields(simSemGb), ['attachmentsGb']);
});

test('migração ligada sempre exige SC, mesmo abaixo dos limites do engine', () => {
  assert.equal(needsSCWithMigration(false, { migration: { enabled: true } }), true);
  assert.equal(needsSCWithMigration(false, { migration: { enabled: false } }), false);
  assert.equal(needsSCWithMigration(false, {}), false);
  assert.equal(needsSCWithMigration(true, {}), true);
});

test('guias de levantamento: todos existem em português e inglês', () => {
  for (const [key, guide] of Object.entries(MIGRATION_GUIDES)) {
    for (const lang of ['pt', 'en'] as const) {
      assert.ok(guide[lang].title, `${key}.${lang} sem título`);
      assert.match(guide[lang].url, /^https:\/\/docs\.google\.com\/document\/d\/[\w-]+\/edit$/);
    }
    assert.notEqual(guide.pt.url, guide.en.url, `${key}: pt e en com o mesmo link`);
  }
});

test('migrationGuideFor devolve os dois idiomas; sem conector cai no CSV, BMC Helix no PDF', () => {
  assert.equal(migrationGuideFor('jira_sm'), MIGRATION_GUIDES.csv);
  assert.equal(migrationGuideFor('freshdesk'), MIGRATION_GUIDES.csv);
  assert.equal(migrationGuideFor('bmc_helix'), MIGRATION_GUIDES.pdf);
  assert.match(migrationGuideFor('jira_sm')!.pt.title, /Planilha CSV/);
  assert.match(migrationGuideFor('bmc_helix')!.en.title, /PDF/);
  assert.equal(migrationGuideFor('nao-existe'), null);
});

test('migrationPlaybookUrl: português para pt; inglês para en e es', () => {
  assert.notEqual(migrationPlaybookUrl('pt'), migrationPlaybookUrl('en'));
  assert.equal(migrationPlaybookUrl('es'), migrationPlaybookUrl('en'));
  assert.equal(migrationPlaybookUrl(undefined), MIGRATION_PLAYBOOK_URL.pt);
  assert.equal(migrationGuideLanguage('es'), 'en');
  assert.equal(migrationGuideLanguage('en-US'), 'en');
  assert.equal(migrationGuideLanguage('pt-BR'), 'pt');
});

test('campos personalizados só valem para tickets, usuários e organizações', () => {
  assert.equal(migrationHasCustomFields(['articles']), false);
  assert.equal(migrationHasCustomFields([]), false);
  assert.equal(migrationHasCustomFields(['articles', 'users']), true);
  assert.equal(migrationHasCustomFields(['tickets']), true);
  assert.equal(migrationHasCustomFields(['organizations']), true);
});

test('migração só de artigos: campos personalizados não são cobrados nem salvos', () => {
  const soArtigos = normalizeMigration({
    enabled: true,
    platform: 'bmc_helix',
    entities: ['articles'],
    articles: 300,
    period: 'Todo o histórico',
    hasAttachments: false,
    dataQuality: 'good',
    customFields: 35,
  });
  assert.equal(soArtigos.customFields, null);
  assert.deepEqual(missingMigrationFields(soArtigos), []);
  const comUsuarios = {
    ...soArtigos,
    entities: ['articles' as const, 'users' as const],
    users: 10,
  };
  assert.deepEqual(missingMigrationFields(comUsuarios), ['customFields']);
});

test('média de mensagens só com tickets; anexos só com tickets ou artigos', () => {
  assert.equal(migrationHasMessages(['tickets']), true);
  assert.equal(migrationHasMessages(['users', 'organizations', 'articles']), false);
  assert.equal(migrationHasAttachments(['tickets']), true);
  assert.equal(migrationHasAttachments(['articles']), true);
  assert.equal(migrationHasAttachments(['users', 'organizations']), false);
});

test('migração só de usuários e organizações: anexos e mensagens não são cobrados nem salvos', () => {
  const semTickets = normalizeMigration({
    enabled: true,
    platform: 'zendesk',
    entities: ['users', 'organizations'],
    users: 10,
    organizations: 2,
    period: 'Todo o histórico',
    customFields: 3,
    dataQuality: 'good',
    hasAttachments: true,
    attachmentsGb: 40,
    migratesConversations: true,
    avgMessagesPerTicket: 4,
  });
  assert.equal(semTickets.hasAttachments, null);
  assert.equal(semTickets.attachmentsGb, null);
  assert.equal(semTickets.migratesConversations, false);
  assert.equal(semTickets.avgMessagesPerTicket, null);
  assert.deepEqual(missingMigrationFields(semTickets), []);
});

test('migração só de artigos ainda pergunta sobre anexos, mas não sobre mensagens', () => {
  const soArtigos = normalizeMigration({
    enabled: true,
    entities: ['articles'],
    migratesConversations: true,
    avgMessagesPerTicket: 4,
  });
  assert.equal(soArtigos.avgMessagesPerTicket, null);
  assert.equal(soArtigos.migratesConversations, false);
  assert.ok(missingMigrationFields(soArtigos).includes('hasAttachments'));
  const comAnexos = normalizeMigration({
    enabled: true,
    entities: ['articles'],
    hasAttachments: true,
    attachmentsGb: 5,
  });
  assert.equal(comAnexos.hasAttachments, true);
  assert.equal(comAnexos.attachmentsGb, 5);
});

const scopeIds: Record<string, number> = {
  [MIGRATION_SCOPE_ITEMS.technical]: 100,
  [MIGRATION_SCOPE_ITEMS.delta]: 101,
};

test('migrationScopeLines: sem delta nem exceções, só a estimativa técnica', () => {
  assert.deepEqual(migrationScopeLines(complete(), scopeIds), {
    items: [{ id: 100, quantity: 1 }],
    unmapped: [],
  });
});

test('migrationScopeLines: delta vira linha; exceções ficam só no discovery', () => {
  const m = { ...complete(), needsDelta: true, exceptions: ['csat' as const, 'sla' as const] };
  assert.deepEqual(migrationScopeLines(m, scopeIds), {
    items: [
      { id: 100, quantity: 1 },
      { id: 101, quantity: 1 },
    ],
    unmapped: [],
  });
  assert.deepEqual(Object.keys(MIGRATION_SCOPE_ITEMS).sort(), ['delta', 'technical']);
});

test('migrationScopeLines: item que não existe na biblioteca vai para unmapped', () => {
  const m = { ...complete(), needsDelta: true };
  const r = migrationScopeLines(m, { [MIGRATION_SCOPE_ITEMS.technical]: 100 });
  assert.deepEqual(r.items, [{ id: 100, quantity: 1 }]);
  assert.deepEqual(r.unmapped, [MIGRATION_SCOPE_ITEMS.delta]);
});

test('migrationScopeLines: sem migração, nada entra no escopo', () => {
  assert.deepEqual(migrationScopeLines({ ...complete(), enabled: false }, scopeIds), {
    items: [],
    unmapped: [],
  });
});

test('cópia do discovery na versão do escopo: grava, lê e ignora o que estiver torto', () => {
  const copy = { estimateId: 12, version: 3, discovery: complete() };
  assert.deepEqual(readAeMigrationCopy({ ae_migration: writeAeMigrationCopy(copy) }), copy);
  assert.equal(readAeMigrationCopy({ ae_migration: '{x' }), null);
  assert.equal(readAeMigrationCopy({}), null);
  assert.equal(readAeMigrationCopy(null), null);
  assert.deepEqual(
    readAeMigrationCopy({ ae_migration: JSON.stringify({ discovery: complete() }) }),
    {
      estimateId: 0,
      version: 1,
      discovery: complete(),
    },
  );
  const off = writeAeMigrationCopy({ ...copy, discovery: { ...complete(), enabled: false } });
  assert.equal(readAeMigrationCopy({ ae_migration: off }), null);
});

test('isMigrationHoursMissing: só avisa com o módulo marcado e sem ajuste manual > 0', () => {
  const area = `check_area_${MIGRATION_SCOPE_CATEGORY}`;
  assert.equal(isMigrationHoursMissing({}, 100), false);
  assert.equal(isMigrationHoursMissing({ [area]: 'on' }, 100), true);
  assert.equal(
    isMigrationHoursMissing(
      { [area]: 'on', item_override_check_100: 'on', item_override_val_100: '0' },
      100,
    ),
    true,
  );
  assert.equal(
    isMigrationHoursMissing(
      { [area]: 'on', item_override_check_100: 'on', item_override_val_100: '40' },
      100,
    ),
    false,
  );
  assert.equal(isMigrationHoursMissing({ [area]: 'on' }, null), false);
  assert.equal(isMigrationHoursMissing({ [area]: 'on', item_override_val_100: '40' }, 100), true);
});

test('histórico de conversas: no "sim" a média de mensagens é obrigatória', () => {
  const sim = { ...complete(), migratesConversations: true, avgMessagesPerTicket: null };
  assert.deepEqual(missingMigrationFields(sim), ['avgMessagesPerTicket']);
  assert.deepEqual(missingMigrationFields({ ...sim, avgMessagesPerTicket: 4.5 }), []);
  assert.deepEqual(missingMigrationFields({ ...complete(), migratesConversations: false }), []);
});
