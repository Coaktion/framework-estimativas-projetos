/**
 * Ferramentas do MCP do Tool Center para o Planejamento (Pre Sales Ops ›
 * Planejamento): listar, checar duplicidade, criar e editar/mover itens do
 * kanban, e listar quem pode ser responsável.
 *
 * Mesmas regras da tela (lib/psops/services/planejamento.ts):
 *  - ler: nível Só leitura ou Total no Pre-Sales Ops (Admin › Permissões);
 *  - criar e editar: só Total;
 *  - criar (ou renomear) com título parecido com outro item é RECUSADO até o
 *    usuário confirmar (allowDuplicate: true), como a tela faz.
 * Apagar não existe por aqui: só na tela.
 */
import { z } from 'zod';
import prisma from '@/lib/prisma';
import { getAccessLevel } from '@/lib/segments';
import { PLANEJAMENTO_CATEGORIAS, PLANEJAMENTO_STATUS, type PlanejamentoItem } from '@/lib/planejamento';
import {
  TituloDuplicado, criarPlanejamento, duplicadosDoPlanejamento, editarPlanejamento, listarPlanejamento,
  type PlanejamentoDuplicado,
} from '@/lib/psops/services/planejamento';
import { pessoasComAcessoAoModulo } from '@/lib/psops/services/pessoas-modulo';
import { NaoEncontrado } from '@/lib/psops/lib/http';
import { ToolCenterError, type ToolCenterContext } from '@/lib/toolcenter';

const nivel = (ctx: ToolCenterContext) => getAccessLevel(ctx.user as any, 'preSalesOps');

export function canReadPlanejamento(ctx: ToolCenterContext) {
  return nivel(ctx) !== 'NONE';
}

function assertPode(ctx: ToolCenterContext, modo: 'read' | 'write' = 'read') {
  const n = nivel(ctx);
  if (n === 'NONE') throw new ToolCenterError('Seu usuário não tem acesso ao Planejamento (Pre-Sales Ops).', 'forbidden');
  if (modo === 'write' && n !== 'FULL') {
    throw new ToolCenterError('Seu acesso ao Planejamento é somente leitura: não é possível criar nem editar itens.', 'forbidden');
  }
}

const boardUrl = (ctx: ToolCenterContext) => `${ctx.origin}/planejamento`;

/** "me" vira o id de quem chamou; e o id tem que ser de alguém com acesso ao módulo. */
async function resolverResponsavel(ctx: ToolCenterContext, valor: string | null | undefined) {
  if (valor === undefined) return undefined;
  if (valor === null || valor === '') return null;
  const id = valor === 'me' ? String(ctx.user.id) : String(valor);
  const pessoas = await pessoasComAcessoAoModulo(prisma);
  if (!pessoas.some((p) => p.id === id)) {
    throw new ToolCenterError(`Responsável ${valor} não encontrado entre as pessoas com acesso ao Pre-Sales Ops (veja planejamento_people).`, 'invalid');
  }
  return id;
}

const saida = (i: PlanejamentoItem) => ({
  id: i.id,
  title: i.titulo,
  description: i.descricao,
  category: i.categoria,
  status: i.status,
  assignee: i.responsavelId ? { id: i.responsavelId, name: i.responsavelNome } : null,
  createdBy: i.criadoPorNome,
  createdAt: i.criadoEm,
  doneAt: i.concluidoEm,
});

const saidaDuplicado = (d: PlanejamentoDuplicado) => ({
  id: d.id, title: d.titulo, status: d.status, category: d.categoria, assignee: d.responsavelNome, similarity: d.semelhanca,
});

function duplicadoParaErro(e: TituloDuplicado, acao: 'create' | 'update'): ToolCenterError {
  const lista = e.duplicados.map((d) => `- ${d.id}: "${d.titulo}" (${d.status}, ${Math.round(d.semelhanca * 100)}% parecido)`).join('\n');
  return new ToolCenterError(
    `${acao === 'create' ? 'Não criei' : 'Não salvei'}: já existe item parecido no Planejamento.\n${lista}\n`
    + 'Mostre esses itens ao usuário. Se for o mesmo trabalho, use planejamento_update no item existente; '
    + 'se for outro trabalho de verdade, repita com allowDuplicate: true.',
    'invalid',
  );
}

// ---------------------------------------------------------------------------

export const planejamentoListInput = z.object({
  status: z.enum(PLANEJAMENTO_STATUS).optional(),
  category: z.enum(PLANEJAMENTO_CATEGORIAS).optional(),
  /** id do responsável, "me" ou "none" (sem responsável). */
  assignee: z.string().optional(),
  /** Busca no título e na descrição (sem acento, sem caixa). */
  query: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(200).default(50),
});

const semAcento = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export async function planejamentoList(ctx: ToolCenterContext, input: z.infer<typeof planejamentoListInput>) {
  assertPode(ctx);
  const assignee = input.assignee === 'me' ? String(ctx.user.id) : input.assignee;
  const q = input.query ? semAcento(input.query.trim()) : '';
  const itens = (await listarPlanejamento(prisma)).filter((i) =>
    (!input.status || i.status === input.status)
    && (!input.category || i.categoria === input.category)
    && (!assignee || (assignee === 'none' ? !i.responsavelId : i.responsavelId === assignee))
    && (!q || semAcento(`${i.titulo} ${i.descricao ?? ''}`).includes(q)));
  const contagem = { BACKLOG: 0, DOING: 0, DONE: 0 } as Record<string, number>;
  itens.forEach((i) => { contagem[i.status] = (contagem[i.status] ?? 0) + 1; });
  return { url: boardUrl(ctx), total: itens.length, byStatus: contagem, items: itens.slice(0, input.limit).map(saida) };
}

export const planejamentoCheckInput = z.object({
  title: z.string().trim().min(1).max(200),
  /** Ao renomear: o próprio item fica fora da conta. */
  ignoreId: z.string().optional(),
});

export async function planejamentoCheckDuplicates(ctx: ToolCenterContext, input: z.infer<typeof planejamentoCheckInput>) {
  assertPode(ctx);
  const duplicados = await duplicadosDoPlanejamento(prisma, input.title, input.ignoreId);
  return { duplicate: duplicados.length > 0, matches: duplicados.map(saidaDuplicado) };
}

export const planejamentoCreateInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  category: z.enum(PLANEJAMENTO_CATEGORIAS),
  status: z.enum(PLANEJAMENTO_STATUS).optional(),
  /** id de planejamento_people ou "me". Omitido: sem responsável. */
  assigneeId: z.string().optional(),
  allowDuplicate: z.boolean().optional(),
});

export async function planejamentoCreate(ctx: ToolCenterContext, input: z.infer<typeof planejamentoCreateInput>) {
  assertPode(ctx, 'write');
  const responsavelId = await resolverResponsavel(ctx, input.assigneeId);
  try {
    const item = await criarPlanejamento(prisma, {
      titulo: input.title,
      descricao: input.description ?? null,
      categoria: input.category,
      status: input.status,
      responsavelId: responsavelId ?? null,
      permitirDuplicado: Boolean(input.allowDuplicate),
    }, String(ctx.user.id));
    return { created: true, url: boardUrl(ctx), item: saida(item) };
  } catch (e) {
    if (e instanceof TituloDuplicado) throw duplicadoParaErro(e, 'create');
    throw e;
  }
}

export const planejamentoUpdateInput = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  category: z.enum(PLANEJAMENTO_CATEGORIAS).optional(),
  /** Mover o card: BACKLOG → DOING → DONE. */
  status: z.enum(PLANEJAMENTO_STATUS).optional(),
  /** id, "me", ou null para tirar o responsável. */
  assigneeId: z.string().nullable().optional(),
  allowDuplicate: z.boolean().optional(),
});

export async function planejamentoUpdate(ctx: ToolCenterContext, input: z.infer<typeof planejamentoUpdateInput>) {
  assertPode(ctx, 'write');
  const responsavelId = await resolverResponsavel(ctx, input.assigneeId);
  try {
    const item = await editarPlanejamento(prisma, input.id, {
      ...(input.title !== undefined ? { titulo: input.title } : {}),
      ...(input.description !== undefined ? { descricao: input.description } : {}),
      ...(input.category !== undefined ? { categoria: input.category } : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(responsavelId !== undefined ? { responsavelId } : {}),
      permitirDuplicado: Boolean(input.allowDuplicate),
    });
    return { updated: true, url: boardUrl(ctx), item: saida(item) };
  } catch (e) {
    if (e instanceof TituloDuplicado) throw duplicadoParaErro(e, 'update');
    if (e instanceof NaoEncontrado) throw new ToolCenterError(`Item ${input.id} não encontrado no Planejamento.`, 'not_found');
    throw e;
  }
}

export const planejamentoPeopleInput = z.object({});

export async function planejamentoPeople(ctx: ToolCenterContext) {
  assertPode(ctx);
  const pessoas = await pessoasComAcessoAoModulo(prisma);
  return { me: String(ctx.user.id), people: pessoas.map(({ id, nome, email }) => ({ id, name: nome, email })) };
}
