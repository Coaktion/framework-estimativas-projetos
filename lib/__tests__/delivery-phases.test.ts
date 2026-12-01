/**
 * Faseamento do projeto: as fases só agrupam as linhas. A soma das fases tem
 * de fechar com o detalhamento por categoria e com o total geral, e uma
 * versão sem fases tem de gerar exatamente o mesmo prompt de antes.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeFrameworkTotals, VARIABLE_KEYS } from '../framework-calc';
import { buildCalcLines, parseCustomPackages, parseMarketplaceApps } from '../framework-estimate';
import { buildFrameworkScopeInput, categoryBreakdownOf } from '../scope-framework';
import { buildScopePrompt } from '../scope-export';
import {
  deliveryPhaseOfLine, itemPhaseKey, normalizeItemPhase, normalizePhaseCount, phaseBreakdownOf, PHASE_COUNT_KEY,
} from '../delivery-phases';

const FIX = join(__dirname, 'fixtures');
const catalog = JSON.parse(readFileSync(join(FIX, 'framework-catalog.json'), 'utf8'));
const logos = JSON.parse(readFileSync(join(FIX, 'logos-v1.json'), 'utf8'));

function logosData(extra: Record<string, any> = {}) {
  const data: Record<string, any> = { __planTier: logos.plan, __skuType: logos.sku };
  logos.modules.forEach((m: string) => { data[`check_area_${m}`] = 'on'; });
  Object.entries(logos.quantities).forEach(([id, qty]) => { data[`item_${id}_qty`] = String(qty); });
  Object.entries(logos.manualHours).forEach(([id, hours]) => {
    data[`item_override_check_${id}`] = 'on';
    data[`item_override_val_${id}`] = String(hours);
  });
  return { ...data, ...extra };
}

function run(data: Record<string, any>) {
  const { lines, drnPct } = buildCalcLines(catalog, data, { priceMode: 'current' });
  const defOf = (key: string) => catalog.variables.find((v: any) => v.key === key) || null;
  const totals = computeFrameworkTotals({
    lines,
    percents: logos.percents,
    drnPct,
    overrides: { discovery: null, validation: null, gp: null },
    variableDefs: { discovery: defOf(VARIABLE_KEYS.discovery), validation: defOf(VARIABLE_KEYS.validation), gp: defOf(VARIABLE_KEYS.gp) },
  });
  const phaseCount = normalizePhaseCount(data[PHASE_COUNT_KEY]);
  const input = buildFrameworkScopeInput({
    locale: 'pt',
    catalog,
    data,
    totals,
    percents: logos.percents,
    overrides: { discovery: null, validation: null, gp: null },
    gpDefault: 25,
    customPackages: parseCustomPackages(data),
    marketplaceApps: parseMarketplaceApps(data),
    hiddenIds: [],
    planTier: logos.plan,
    sku: logos.sku,
    deploymentType: logos.deploymentType,
    phaseCount,
    project: logos.project,
    version: logos.version,
    versions: logos.versions,
    baseUrl: 'https://aktienowtc.netlify.app',
    generatedAt: new Date(2026, 10, 11, 12, 0, 0),
  });
  return { totals, input, text: buildScopePrompt(input), phaseCount, data };
}

const close = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} ${a} ≠ ${b}`);

test('normalização: número de fases e fase do item', () => {
  assert.equal(normalizePhaseCount(undefined), 1);
  assert.equal(normalizePhaseCount('3'), 3);
  assert.equal(normalizePhaseCount(0), 1);
  assert.equal(normalizePhaseCount(99), 8);
  assert.equal(normalizeItemPhase(undefined, 3), 1);
  assert.equal(normalizeItemPhase('2', 3), 2);
  // Fase acima do número atual de fases volta para a Fase 1.
  assert.equal(normalizeItemPhase('3', 2), 1);
});

test('versão sem fases gera o mesmo prompt que antes (sem seção nem sufixo)', () => {
  const plain = run(logosData());
  const one = run(logosData({ [PHASE_COUNT_KEY]: 1, [itemPhaseKey(17)]: '2' }));
  assert.equal(one.text, plain.text);
  assert.ok(!plain.text.includes('[FASEAMENTO DO PROJETO]'));
});

test('2 fases: soma das fases fecha com o detalhamento por categoria e o total geral', () => {
  // Metade dos itens na Fase 2.
  const ids = Object.keys(logos.quantities);
  const extra: Record<string, any> = { [PHASE_COUNT_KEY]: 2 };
  ids.slice(0, Math.floor(ids.length / 2)).forEach((id) => { extra[itemPhaseKey(id)] = '2'; });
  const r = run(logosData(extra));

  const phaseOf = (line: any) => deliveryPhaseOfLine(line, { data: r.data, phaseCount: r.phaseCount });
  const byPhase = phaseBreakdownOf(r.totals, phaseOf, r.phaseCount);
  const byCategory = categoryBreakdownOf(r.totals);

  assert.equal(byPhase.phases.length, 2);
  assert.ok(byPhase.phases.every((p) => p.total > 0));
  close(byPhase.grand, byCategory.grand, 'horas dos itens');
  close(byPhase.grandWithVariables, byCategory.grandWithVariables, 'com rateio');
  // O total geral do motor é arredondado; o detalhamento (e as fases) não.
  assert.ok(Math.abs(byPhase.grandWithVariables - r.totals.grandTotal) < 0.5, 'total geral');
  byCategory.rows.forEach((row) => {
    const sum = byPhase.phases.reduce((acc, p) => acc + (p.rows.find((x) => x.cat === row.cat)?.totalWithVariables || 0), 0);
    close(sum, row.totalWithVariables, row.cat);
  });

  // Prompt: seção nova, sufixo de fase nos itens; o total geral não muda.
  const plain = run(logosData());
  assert.ok(r.text.includes('[FASEAMENTO DO PROJETO]'));
  assert.ok(/^Fase 1 — /m.test(r.text) && /^Fase 2 — /m.test(r.text));
  assert.ok(r.text.includes(' · Fase 2'));
  assert.equal(r.input.totalHours, plain.input.totalHours);
});
