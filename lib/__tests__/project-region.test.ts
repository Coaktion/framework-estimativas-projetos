/**
 * Região do projeto: LATAM BR leva um buffer (% do Admin, padrão 10%) sobre o
 * total de horas do projeto inteiro, numa linha própria. Outras regiões e
 * versões sem região não mudam nada.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateVersion, parseCustomPackages, parseMarketplaceApps } from '../framework-estimate';
import { buildFrameworkScopeInput } from '../scope-framework';
import { buildScopePrompt } from '../scope-export';
import { buildVersionData } from '../toolcenter';
import {
  adminRegionBufferPct, normalizeRegion, regionBufferPct, REGION_BUFFER_PCT_KEY, REGION_BUFFER_VARIABLE, REGION_KEY,
} from '../project-region';

const FIX = join(__dirname, 'fixtures');
const catalog = JSON.parse(readFileSync(join(FIX, 'framework-catalog.json'), 'utf8'));
const logos = JSON.parse(readFileSync(join(FIX, 'logos-v1.json'), 'utf8'));

function logosData(extra: Record<string, any> = {}) {
  const data: Record<string, any> = { __planTier: logos.plan, __skuType: logos.sku };
  logos.modules.forEach((m: string) => { data[`check_area_${m}`] = 'on'; });
  Object.entries(logos.quantities).forEach(([id, qty]) => { data[`item_${id}_qty`] = String(qty); });
  return { ...data, ...extra };
}

const est = (data: Record<string, any>, variables = catalog.variables) =>
  estimateVersion({ ...catalog, variables }, { data, gpPercent: logos.percents.gp, discoveryPercent: logos.percents.discovery, validationPercent: logos.percents.validation }, { priceMode: 'current' });

test('região: normalização e percentual', () => {
  assert.equal(normalizeRegion('br'), 'BR');
  assert.equal(normalizeRegion('xx'), null);
  assert.equal(normalizeRegion('emea'), 'EMEA');
  assert.equal(adminRegionBufferPct([]), 10);
  assert.equal(adminRegionBufferPct([{ key: REGION_BUFFER_VARIABLE, value: '12.5' }]), 12.5);
  assert.equal(regionBufferPct('AMER', 10, []), 0);
  assert.equal(regionBufferPct(null, 10, []), 0);
  // % gravado na versão vale mais que o do Admin (mudar o Admin não mexe nas salvas).
  assert.equal(regionBufferPct('BR', 8, [{ key: REGION_BUFFER_VARIABLE, value: '15' }]), 8);
  assert.equal(regionBufferPct('BR', undefined, [{ key: REGION_BUFFER_VARIABLE, value: '15' }]), 15);
});

test('buffer Brasil: % sobre o total do projeto inteiro, somado ao total geral', () => {
  const base = est(logosData());
  assert.equal(base.bufferVal, 0);
  assert.equal(base.grandTotal, base.totalBeforeBuffer);

  const outra = est(logosData({ [REGION_KEY]: 'EMEA' }));
  assert.equal(outra.grandTotal, base.grandTotal);

  const br = est(logosData({ [REGION_KEY]: 'BR', [REGION_BUFFER_PCT_KEY]: 10 }));
  const projectHours = Object.values(base.skillTotals).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(br.bufferVal - projectHours * 0.1) < 0.051);
  assert.equal(br.grandTotal, Math.round(projectHours + br.bufferVal));
  // Skills e categorias continuam iguais: o buffer é uma linha à parte.
  assert.deepEqual(br.skillTotals, base.skillTotals);
  assert.deepEqual(br.catTotals, base.catTotals);

  // Sem % gravado, usa o do Admin.
  const admin = est(logosData({ [REGION_KEY]: 'BR' }), [...catalog.variables, { key: REGION_BUFFER_VARIABLE, value: '20' }]);
  assert.ok(Math.abs(admin.bufferVal - projectHours * 0.2) < 0.051);
});

test('prompt: linha do buffer só para o Brasil; sem região, prompt igual ao de antes', () => {
  const args = (data: Record<string, any>, region?: string) => {
    const totals = est(data);
    return buildScopePrompt(buildFrameworkScopeInput({
      locale: 'pt', catalog, data, totals, percents: logos.percents,
      overrides: { discovery: null, validation: null, gp: null }, gpDefault: 25,
      customPackages: parseCustomPackages(data), marketplaceApps: parseMarketplaceApps(data), hiddenIds: [],
      planTier: logos.plan, sku: logos.sku, region,
      project: logos.project, version: logos.version, versions: logos.versions,
      baseUrl: 'https://aktienowtc.netlify.app', generatedAt: new Date(2026, 10, 11, 12, 0, 0),
    } as any));
  };
  const plain = args(logosData());
  assert.ok(!plain.includes('Buffer de região'));
  assert.ok(!plain.includes('Região do projeto'));
  const br = args(logosData({ [REGION_KEY]: 'BR', [REGION_BUFFER_PCT_KEY]: 10 }), 'BR');
  assert.ok(br.includes('Região do projeto: LATAM BR'));
  assert.match(br, /Buffer de região Brasil \(10%\)/);
  assert.ok(br.includes('Total antes do buffer'));
});

test('MCP: versão nova grava região BR e o % do Admin; outra região sem buffer', () => {
  const content = { items: [], customItems: [], marketplaceApps: [], phaseDefaults: [], modules: [] } as any;
  const br = buildVersionData({ ...catalog, variables: [...catalog.variables, { key: REGION_BUFFER_VARIABLE, value: '10' }] }, content);
  assert.equal(br.data[REGION_KEY], 'BR');
  assert.equal(br.data[REGION_BUFFER_PCT_KEY], 10);
  const na = buildVersionData(catalog, { ...content, region: 'SSAC' });
  assert.equal(na.data[REGION_KEY], 'SSAC');
  assert.equal(na.data[REGION_BUFFER_PCT_KEY], null);
});
