/**
 * MCP (lib/toolcenter.ts): o JSON da versão montado com fases tem o formato
 * que o editor lê — __phaseCount, item_phase_{id}, fase dos personalizados e
 * dos apps —, com a precedência item > subcategoria > módulo.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildVersionData, simulateInput } from '../toolcenter';
import { parseCustomPackages, parseMarketplaceApps } from '../framework-estimate';

const catalog = JSON.parse(readFileSync(join(__dirname, 'fixtures', 'framework-catalog.json'), 'utf8'));
const SUPPORT = 'Zendesk Support';
const support = catalog.packagesByCategory[SUPPORT] as any[];
const inSub = (sub: string) => support.filter((p) => p.__subcategory === sub).map((p) => Number(p.id));

test('sem fases: o JSON não ganha nenhuma chave de fase', () => {
  const { data } = buildVersionData(catalog, simulateInput.parse({ items: [{ id: 17, quantity: 10 }] }));
  assert.equal(data.__phaseCount, undefined);
  assert.ok(!Object.keys(data).some((k) => k.startsWith('item_phase_')));
});

test('fases: módulo, subcategoria e item, com a mais específica vencendo', () => {
  const canais = inSub('Canais');
  assert.ok(canais.length > 0);
  const input = simulateInput.parse({
    phaseCount: 3,
    items: [{ id: 17, quantity: 10, phase: 3 }, { id: canais[0], quantity: 1 }],
    customItems: [{ module: SUPPORT, name: 'Extra', unitHours: 2 }],
    marketplaceApps: [{ name: 'App A', phase: 2 }],
    phaseDefaults: [
      { module: SUPPORT, subcategory: 'canais', phase: 1 },
      { module: SUPPORT, phase: 2 },
    ],
  });
  const { data, warnings } = buildVersionData(catalog, input);
  assert.equal(data.__phaseCount, 3);
  assert.equal(data.item_phase_17, '3'); // fase do item
  canais.forEach((id) => assert.equal(data[`item_phase_${id}`], undefined)); // subcategoria → Fase 1 (não gravada)
  const other = support.find((p) => !p.__subcategory && Number(p.id) !== 17)!;
  assert.equal(data[`item_phase_${other.id}`], '2'); // módulo
  assert.equal(parseCustomPackages(data)[0].phase, '2'); // personalizado herda o módulo
  assert.equal(parseMarketplaceApps(data)[0].phase, '2');
  assert.deepEqual(warnings.filter((w) => /fase|phase/i.test(w)), []);
});

test('fase acima de phaseCount vai para a Fase 1 com aviso; sem phaseCount usa a maior fase', () => {
  const a = buildVersionData(catalog, simulateInput.parse({ phaseCount: 2, items: [{ id: 17, quantity: 1, phase: 4 }] }));
  assert.equal(a.data.item_phase_17, undefined);
  assert.ok(a.warnings.some((w) => w.includes('maior que phaseCount')));

  const b = buildVersionData(catalog, simulateInput.parse({ items: [{ id: 17, quantity: 1, phase: 2 }] }));
  assert.equal(b.data.__phaseCount, 2);
  assert.equal(b.data.item_phase_17, '2');
});

test("MCP: phase \"all\" e phaseQuantities gravam no formato do editor", () => {
  const { data, warnings } = buildVersionData(catalog, simulateInput.parse({
    phaseCount: 2,
    items: [{ id: 17, quantity: 5, phaseQuantities: [{ phase: 1, quantity: 3 }, { phase: 2, quantity: 2 }] }],
    customItems: [{ module: SUPPORT, name: "Extra", unitHours: 2, quantity: 2, phase: "all" }],
    marketplaceApps: [{ name: "App A", phase: "all" }],
  }));
  assert.equal(data.item_phase_17, "split:1=3;2=2");
  assert.equal(parseCustomPackages(data)[0].phase, "all");
  assert.equal(parseMarketplaceApps(data)[0].phase, "all");
  assert.deepEqual(warnings.filter((w) => /fase|phase/i.test(w)), []);
  const bad = buildVersionData(catalog, simulateInput.parse({
    phaseCount: 2, items: [{ id: 17, quantity: 5, phaseQuantities: [{ phase: 1, quantity: 1 }, { phase: 2, quantity: 1 }] }],
  }));
  assert.ok(bad.warnings.some((w) => w.includes("não bate com quantity")));
});
