/**
 * Planejamento: checagem de duplicidade de títulos (lib/planejamento-duplicados.ts)
 * e o bloqueio no serviço (lib/psops/services/planejamento.ts).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { encontrarDuplicados, normalizarTitulo, semelhancaTitulos } from '../planejamento-duplicados';
import { TituloDuplicado, criarPlanejamento, editarPlanejamento } from '../psops/services/planejamento';

const itens = [
  { id: 'a', titulo: 'Documentar o processo de triagem do Radar', status: 'BACKLOG' },
  { id: 'b', titulo: 'Criar MCP do Planejamento', status: 'DOING' },
  { id: 'c', titulo: 'Revisar playbook de discovery', status: 'DONE' },
];

test('normaliza acento, caixa e pontuação', () => {
  assert.equal(normalizarTitulo('  Revisão: Playbook — Discovery! '), 'revisao playbook discovery');
});

test('mesmo título com outra grafia é duplicado (100%)', () => {
  assert.equal(semelhancaTitulos('criar mcp do planejamento', 'Criar MCP do Planejamento.'), 1);
  assert.equal(semelhancaTitulos('Criar MCP planejamento', 'Criar o MCP do Planejamento'), 1);
});

test('título contido em outro (3+ palavras) conta como duplicado', () => {
  const r = encontrarDuplicados('Documentar processo de triagem', itens);
  assert.equal(r[0]?.id, 'a');
  assert.ok(r[0]!.semelhanca >= 0.6);
});

test('títulos diferentes não são duplicados', () => {
  assert.deepEqual(encontrarDuplicados('Organizar treinamento de Copilot', itens), []);
  assert.deepEqual(encontrarDuplicados('MCP', itens), []); // uma palavra em comum não basta
});

test('ignorarId tira o próprio item (renomear)', () => {
  assert.deepEqual(encontrarDuplicados('Criar MCP do Planejamento', itens, { ignorarId: 'b' }), []);
});

test('concluídos também entram, com o status', () => {
  const r = encontrarDuplicados('Revisar o playbook de Discovery', itens);
  assert.equal(r[0]?.id, 'c');
  assert.equal(r[0]?.status, 'DONE');
});

// Prisma mínimo em memória para o serviço.
function fakePrisma() {
  const linhas: any[] = itens.map((i) => ({ ...i, descricao: null, categoria: 'TOOL_CENTER', responsavelId: null, criadoPor: '1', criadoEm: new Date(), concluidoEm: null }));
  return {
    linhas,
    psOpsPlanejamentoItem: {
      findMany: async () => linhas,
      findUnique: async ({ where }: any) => linhas.find((l) => l.id === where.id) ?? null,
      create: async ({ data }: any) => { const l = { id: `n${linhas.length}`, criadoEm: new Date(), ...data }; linhas.push(l); return l; },
      update: async ({ where, data }: any) => Object.assign(linhas.find((l) => l.id === where.id), data),
    },
    user: { findMany: async () => [] },
  } as any;
}

test('serviço: criar com título parecido é recusado com a lista; com permitirDuplicado cria', async () => {
  const prisma = fakePrisma();
  await assert.rejects(
    criarPlanejamento(prisma, { titulo: 'criar mcp do planejamento', categoria: 'TOOL_CENTER' }, '1'),
    (e: any) => e instanceof TituloDuplicado && e.duplicados[0].id === 'b' && (e.detalhe as any).duplicados.length === 1,
  );
  assert.equal(prisma.linhas.length, 3);
  const criado = await criarPlanejamento(prisma, { titulo: 'criar mcp do planejamento', categoria: 'TOOL_CENTER', permitirDuplicado: true }, '1');
  assert.equal(criado.titulo, 'criar mcp do planejamento');
  assert.equal(prisma.linhas.length, 4);
});

test('serviço: renomear para título de outro item é recusado; mover sem renomear não checa', async () => {
  const prisma = fakePrisma();
  await assert.rejects(editarPlanejamento(prisma, 'c', { titulo: 'Criar MCP do Planejamento' }), TituloDuplicado);
  const movido = await editarPlanejamento(prisma, 'a', { status: 'DOING' });
  assert.equal(movido.status, 'DOING');
});
