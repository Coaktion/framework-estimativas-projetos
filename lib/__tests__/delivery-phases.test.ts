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
  sortBreakdownRows, parsePhaseAssignment, phaseSharesOf, encodePhaseAssignment, defaultSplit, deliveryPhaseAssignmentOfLine,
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

test('ordem fixa: Workshop, Solution Design, demais, Treinamento, Go-Live', () => {
  const rows = [
    { cat: 'Go-Live', total: 50 }, { cat: 'Treinamentos', total: 40 }, { cat: 'Zendesk Support', total: 30 },
    { cat: 'Solution Design', total: 5 }, { cat: 'AI Agents Advanced', total: 60 }, { cat: 'Workshop', total: 1 },
  ];
  const phase: Record<string, string> = { 'Go-Live': 'GOLIVE', Treinamentos: 'TRAINING', Workshop: 'WORKSHOP' };
  const sorted = sortBreakdownRows(rows, (cat) => phase[cat] || 'SETUP').map((r) => r.cat);
  assert.deepEqual(sorted, ['Workshop', 'Solution Design', 'AI Agents Advanced', 'Zendesk Support', 'Treinamentos', 'Go-Live']);
});

test('Go-Live é dividido igualmente entre as fases, qualquer que seja a fase do item', () => {
  const extra: Record<string, any> = { [PHASE_COUNT_KEY]: 3 };
  Object.keys(logos.quantities).forEach((id) => { extra[itemPhaseKey(id)] = '2'; });
  const r = run(logosData(extra));
  const phaseOf = (line: any) => deliveryPhaseOfLine(line, { data: r.data, phaseCount: r.phaseCount });
  const byPhase = phaseBreakdownOf(r.totals, phaseOf, r.phaseCount);
  const goLive = byPhase.phases.map((p) => p.rows.find((x) => x.cat === 'Go-Live'));
  assert.ok(goLive.every(Boolean));
  close(goLive[0]!.total, goLive[2]!.total);
  const goLiveTotal = categoryBreakdownOf(r.totals).rows.find((x) => x.cat === 'Go-Live')!.totalWithVariables;
  close(goLive.reduce((acc, x) => acc + x!.totalWithVariables, 0), goLiveTotal, 'Go-Live');
  // Fase 1 e Fase 3 só têm Go-Live (todo o resto está na Fase 2), e ele vem por último na Fase 2.
  assert.deepEqual(byPhase.phases[0].rows.map((x) => x.cat), ['Go-Live']);
  const phase2 = byPhase.phases[1].rows.map((x) => x.cat);
  assert.equal(phase2[0], 'Workshop');
  assert.equal(phase2[phase2.length - 2], 'Treinamentos');
  assert.equal(phase2[phase2.length - 1], 'Go-Live');
  assert.ok(r.text.includes(' · dividido entre todas as fases'));
});

test("valor de fase: uma fase, todas ou dividido por quantidade", () => {
  assert.deepEqual(parsePhaseAssignment("", 2), { kind: "single", phase: 1 });
  assert.deepEqual(parsePhaseAssignment("all", 3), { kind: "all" });
  assert.deepEqual(parsePhaseAssignment("all", 1), { kind: "single", phase: 1 });
  const split = parsePhaseAssignment("split:1=3;2=2;5=9", 2);
  assert.deepEqual(split, { kind: "split", parts: [{ phase: 1, qty: 3 }, { phase: 2, qty: 2 }] });
  assert.equal(encodePhaseAssignment(split), "split:1=3;2=2");
  assert.deepEqual(phaseSharesOf(split, 2), [{ phase: 1, share: 0.6 }, { phase: 2, share: 0.4 }]);
  assert.deepEqual(phaseSharesOf({ kind: "all" }, 4).map((x) => x.share), [0.25, 0.25, 0.25, 0.25]);
  // Divisão sem quantidade: horas na Fase 1. Divisão inicial: 5 em 2 fases = 3 + 2.
  assert.deepEqual(phaseSharesOf(parsePhaseAssignment("split:1=0;2=0", 2), 2), [{ phase: 1, share: 1 }]);
  assert.deepEqual(defaultSplit(5, 2), { kind: "split", parts: [{ phase: 1, qty: 3 }, { phase: 2, qty: 2 }] });
  assert.deepEqual(defaultSplit(1, 2), { kind: "split", parts: [{ phase: 1, qty: 1 }, { phase: 2, qty: 0 }] });
});

test("item em todas as fases e item dividido: horas repartidas e soma fechando com o total", () => {
  const ids = Object.keys(logos.quantities);
  const [allId, splitId] = ids;
  const extra: Record<string, any> = { [PHASE_COUNT_KEY]: 2, [itemPhaseKey(allId)]: "all", [itemPhaseKey(splitId)]: "split:1=1;2=3" };
  const r = run(logosData(extra));
  const src = { data: r.data, phaseCount: r.phaseCount };
  const byPhase = phaseBreakdownOf(r.totals, (line: any) => deliveryPhaseAssignmentOfLine(line, src), r.phaseCount);
  const byCategory = categoryBreakdownOf(r.totals);
  close(byPhase.grand, byCategory.grand, "horas dos itens");
  close(byPhase.grandWithVariables, byCategory.grandWithVariables, "com rateio");
  const lineOf = (id: string) => r.totals.lines.find((l: any) => String(l.packageId) === id)!;
  const allLine = lineOf(allId);
  const splitLine = lineOf(splitId);
  assert.ok(allLine && splitLine);
  assert.deepEqual(deliveryPhaseAssignmentOfLine(allLine, src), { kind: "all" });
  // Só esses dois itens fora da Fase 1: a Fase 2 tem metade do primeiro e 3/4 do segundo (fora o Go-Live).
  const goLive = (p: any) => p.rows.find((x: any) => x.cat === "Go-Live")?.total || 0;
  close(byPhase.phases[1].total - goLive(byPhase.phases[1]), allLine.hours / 2 + splitLine.hours * 0.75, "Fase 2");
  // Prompt: "dividido entre todas as fases" e "Fase 1: 1, Fase 2: 3".
  assert.ok(r.text.includes("Fase 1: 1, Fase 2: 3"));
});
