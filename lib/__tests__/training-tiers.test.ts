/**
 * Níveis de treinamento (Handover, Enablement, Ownership) na estimativa e na
 * Calculadora AE, e o vínculo entre as duas (lib/training-tiers.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  TRAINING_TIER_KEY, calculatorTrainingNumbers, carryTierSelection, defaultTrainingTiers, handoverHours,
  handoverOverrideCheckKey, handoverOverrideValKey, isHiddenByTier, normalizeCalculatorTrainingLevel,
  normalizeTrainingTiers, resolveCatalogTrainingTiers, tierHoursOf, trainingLevelText, trainingPackagesOf,
} from '../training-tiers';
import { buildCalcLines } from '../framework-estimate';
import { buildVersionData, simulateInput } from '../toolcenter';
import { DEFAULT_AE_CONFIG, DEFAULT_AE_NUMBERS, resolveAEConfig, type AELibraryItem } from '../ae-config';
import { calculateAEEstimate } from '../ae-engine';
import { buildEngineInputs } from '../ae-inputs';
import { aeToFrameworkItems } from '../ae-to-framework';
import { buildScopePrompt } from '../scope-export';

const catalog = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'framework-catalog.json'), 'utf8'));
const TRAINING = 'Treinamentos';
const config = resolveCatalogTrainingTiers(catalog);
const library: AELibraryItem[] = Object.entries(catalog.packagesByCategory as Record<string, any[]>)
  .flatMap(([cat, pkgs]) => pkgs.map((p) => ({ id: Number(p.id), name: String(p.name), hours: Number(p.hours) || 0, categoryName: cat })));

// Ids da fixture (biblioteca de produção).
const SUPPORT_ADMIN = 178;
const SUPPORT_AGENT = 193;
const KNOWLEDGE_ADMIN = 179;
const KNOWLEDGE_AGENT = 194;
const ANALYTICS_BASIC = 182;
const ANALYTICS_FULL = 183;
const CALLWE_ADMIN = 190;
const CONDICIONAIS = 191;
const TICKET_MANAGER = 192;

// ---------------------------------------------------------------- padrões

test('padrão: valores de Enablement e Ownership do pedido, por item', () => {
  assert.equal(tierHoursOf(config, SUPPORT_ADMIN, 'enablement'), 2);
  assert.equal(tierHoursOf(config, SUPPORT_ADMIN, 'ownership'), 4);
  assert.equal(tierHoursOf(config, SUPPORT_AGENT, 'enablement'), 1);
  assert.equal(tierHoursOf(config, KNOWLEDGE_ADMIN, 'enablement'), 0.5);
  assert.equal(tierHoursOf(config, KNOWLEDGE_ADMIN, 'ownership'), 1);
  // Agente de Knowledge não está na lista do Enablement: não é oferecido.
  assert.equal(tierHoursOf(config, KNOWLEDGE_AGENT, 'enablement'), null);
  // Analytics: básico no Enablement (2 h), completo no Ownership (8 h).
  assert.equal(tierHoursOf(config, ANALYTICS_BASIC, 'enablement'), 2);
  assert.equal(tierHoursOf(config, ANALYTICS_BASIC, 'ownership'), null);
  assert.equal(tierHoursOf(config, ANALYTICS_FULL, 'enablement'), null);
  assert.equal(tierHoursOf(config, ANALYTICS_FULL, 'ownership'), 8);
  assert.deepEqual(config.handover, { admin: 2, agent: 1 });
});

test('CallWe, Condicionais avançadas e Gerenciador de tickets saem dos níveis', () => {
  for (const id of [CALLWE_ADMIN, 198, CONDICIONAIS, TICKET_MANAGER]) {
    assert.equal(config.items.find((i) => i.packageId === id), undefined, `item ${id} ainda nos níveis`);
    assert.equal(isHiddenByTier(config, id, 'enablement'), true);
    assert.equal(isHiddenByTier(config, id, 'ownership'), true);
  }
  // Continuam na biblioteca (o main usa os treinamentos como itens comuns).
  assert.ok(trainingPackagesOf(catalog).some((p: any) => Number(p.id) === CALLWE_ADMIN));
});

test('Handover esconde todos os itens de treinamento', () => {
  for (const item of config.items) assert.equal(isHiddenByTier(config, item.packageId, 'handover'), true);
});

test('normalizeTrainingTiers: descarta lixo e mantém o que é válido', () => {
  const raw = {
    v: 1,
    handover: { admin: '3', agent: -1 },
    items: [
      { packageId: SUPPORT_ADMIN, module: 'Support', audience: 'admin', enablement: 2.5, ownership: '' },
      { packageId: 'x' },
      { packageId: SUPPORT_ADMIN, module: 'Support', audience: 'admin', enablement: 9, ownership: 9 },
    ],
  };
  const clean = normalizeTrainingTiers(raw)!;
  assert.equal(clean.items.length, 1, 'id inválido e duplicado saem');
  assert.equal(clean.items[0].enablement, 2.5);
  assert.equal(clean.items[0].ownership, null);
  assert.equal(clean.handover.admin, 3);
  assert.ok(clean.handover.agent >= 0);
  assert.equal(normalizeTrainingTiers(null), null);
});

test('defaultTrainingTiers casa os itens pelo nome', () => {
  const fresh = defaultTrainingTiers(trainingPackagesOf(catalog));
  assert.deepEqual(fresh.items.map((i) => i.packageId).sort(), config.items.map((i) => i.packageId).sort());
});

// ----------------------------------------------------------- estimativa

const versionData = (input: Record<string, unknown>) => buildVersionData(catalog, simulateInput.parse(input)).data;
const trainingLines = (data: Record<string, any>) =>
  buildCalcLines(catalog, data).lines.filter((l) => l.category === TRAINING);

test('Enablement: o item conta com a hora do nível, não a da biblioteca', () => {
  const data = versionData({ trainingTier: 'enablement', items: [{ id: SUPPORT_ADMIN, quantity: 1 }] });
  assert.equal(data[TRAINING_TIER_KEY], 'enablement');
  const lines = trainingLines(data);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].hours, 2); // biblioteca: 4 h
});

test('Ownership: hora do Ownership; item fora do nível não conta', () => {
  const data = versionData({
    trainingTier: 'ownership',
    items: [{ id: SUPPORT_ADMIN, quantity: 1 }, { id: ANALYTICS_BASIC, quantity: 1 }, { id: ANALYTICS_FULL, quantity: 1 }],
  });
  const byId = Object.fromEntries(trainingLines(data).map((l) => [l.packageId, l.hours]));
  assert.equal(byId[SUPPORT_ADMIN], 4);
  assert.equal(byId[ANALYTICS_FULL], 8);
  assert.equal(byId[ANALYTICS_BASIC], undefined);
});

test('Handover: duas linhas fixas (2 h admin, 1 h agente) e nenhum item', () => {
  const data = versionData({ trainingTier: 'handover', items: [{ id: SUPPORT_ADMIN, quantity: 1 }] });
  const lines = trainingLines(data);
  assert.deepEqual(lines.map((l) => [l.kind, l.key, l.hours]), [
    ['training', 'training:handover_admin', 2],
    ['training', 'training:handover_agent', 1],
  ]);
});

test('Handover: ajuste manual das horas', () => {
  const data = versionData({ trainingTier: 'handover', handoverHours: { admin: 4 } });
  assert.equal(data[handoverOverrideCheckKey('admin')], 'on');
  assert.equal(data[handoverOverrideValKey('admin')], '4');
  assert.deepEqual(handoverHours(config, data, 'admin'), { hours: 4, standard: 2, manual: true });
  assert.deepEqual(handoverHours(config, data, 'agent'), { hours: 1, standard: 1, manual: false });
  const lines = trainingLines(data);
  assert.deepEqual(lines.map((l) => l.hours), [4, 1]);
});

test('versão antiga (sem nível): comportamento de antes, horas da biblioteca', () => {
  const data = versionData({ items: [{ id: SUPPORT_ADMIN, quantity: 1 }, { id: CALLWE_ADMIN, quantity: 1 }] });
  delete data[TRAINING_TIER_KEY];
  const byId = Object.fromEntries(trainingLines(data).map((l) => [l.packageId, l.hours]));
  assert.equal(byId[SUPPORT_ADMIN], 4);
  assert.equal(byId[CALLWE_ADMIN], 3);
});

test('trocar de nível leva a seleção para o item equivalente', () => {
  const from = { [TRAINING_TIER_KEY]: 'enablement', [`item_${ANALYTICS_BASIC}_qty`]: '1', [`item_${KNOWLEDGE_ADMIN}_qty`]: '1' };
  const next = carryTierSelection(config, from, 'enablement', 'ownership');
  // Analytics básico (só Enablement) → Analytics completo (Ownership); Knowledge admin existe nos dois e fica.
  assert.deepEqual(next, { [`item_${ANALYTICS_FULL}_qty`]: '1' });
  assert.deepEqual(carryTierSelection(config, from, 'enablement', 'handover'), {});
});

// ---------------------------------------------------------- Calculadora

test('Calculadora: níveis vinculados aos da estimativa (soma admin + agente)', () => {
  const numbers = calculatorTrainingNumbers(config, library.map((i) => i.id));
  assert.deepEqual(numbers, DEFAULT_AE_NUMBERS.treinamentos_niveis);
  // Mudou na estimativa, muda na Calculadora.
  const edited = { ...config, items: config.items.map((i) => (i.packageId === SUPPORT_ADMIN ? { ...i, enablement: 5 } : i)) };
  const resolved = resolveAEConfig(DEFAULT_AE_CONFIG, library, edited);
  assert.equal(resolved.numbers.treinamentos_niveis.enablement.support, 6);
});

const aeInputs = (extra: Record<string, unknown>) => buildEngineInputs({
  agents: 20, brands: 1, areas: 1, zendeskPlan: 'professional', skuType: 'CS', operationTypes: ['B2C'],
  selectedModules: ['Support', 'Knowledge'], selectedChannels: ['email'], channelQuantities: { email: 1 },
  knowledgeArticles: 10, ...extra,
});
const aeConfig = resolveAEConfig(DEFAULT_AE_CONFIG, library, config);
const trainingOf = (level?: string) => calculateAEEstimate(aeInputs(level ? { trainingLevel: level } : {}), aeConfig).details?.training || [];

test('Calculadora: Sem treinamento, Handover, Enablement e Ownership', () => {
  assert.deepEqual(trainingOf('none'), []);
  assert.deepEqual(trainingOf('handover').map((l) => [l.key, l.hours]), [['handover_admin', 2], ['handover_agent', 1]]);
  assert.deepEqual(trainingOf('enablement').map((l) => [l.key, l.hours]), [['support', 3], ['knowledge', 0.5]]);
  assert.deepEqual(trainingOf('ownership').map((l) => [l.key, l.hours]), [['support', 6], ['knowledge', 1.5]]);
});

test('Calculadora: estimativa antiga (sem nível) mantém o cálculo de antes', () => {
  assert.deepEqual(trainingOf().map((l) => l.key), ['suite']);
  assert.equal(normalizeCalculatorTrainingLevel('bogus'), null);
});

test('Calculadora → estimativa: itens do nível e o nível da versão', () => {
  const map = (level: string) => {
    const inputs = aeInputs({ trainingLevel: level });
    return aeToFrameworkItems({ estimate: calculateAEEstimate(inputs, aeConfig), inputs, config: aeConfig, library, trainingTiers: config });
  };
  const trainingIds = new Set(config.items.map((i) => i.packageId));
  const enablement = map('enablement');
  assert.equal(enablement.trainingTier, 'enablement');
  const ids = enablement.items.filter((i) => trainingIds.has(i.id)).map((i) => i.id).sort((a, b) => a - b);
  assert.deepEqual(ids, [SUPPORT_ADMIN, KNOWLEDGE_ADMIN, SUPPORT_AGENT].sort((a, b) => a - b));

  const handover = map('handover');
  assert.equal(handover.trainingTier, 'handover');
  assert.equal(handover.items.filter((i) => trainingIds.has(i.id)).length, 0);

  const none = map('none');
  assert.equal(none.items.filter((i) => trainingIds.has(i.id)).length, 0);
});

test('textos do nível nos três idiomas; Sem treinamento tem texto próprio', () => {
  for (const locale of ['pt', 'en', 'es']) {
    for (const level of ['none', 'handover', 'enablement', 'ownership'] as const) {
      const text = trainingLevelText(level, locale);
      assert.ok(text.label && text.description, `${locale}/${level}`);
      assert.ok(!/\d\s*h\b/.test(text.description), `${locale}/${level}: descrição não fala de horas`);
    }
  }
});

test('prompt de escopo: linha do nível de treinamento', () => {
  const base = { origin: 'framework' as const, locale: 'en' as const, clientName: 'Acme', totalHours: 10, items: [] } as any;
  const withLevel = buildScopePrompt({ ...base, trainingLevel: trainingLevelText('ownership', 'en') });
  assert.match(withLevel, /Training level: Ownership — /);
  assert.doesNotMatch(buildScopePrompt(base), /Training level:/);
});
