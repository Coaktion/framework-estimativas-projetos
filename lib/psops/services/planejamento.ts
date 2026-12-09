/**
 * Planejamento (Pre Sales Ops › Planejamento): criar, listar, mover, editar e
 * apagar os itens do kanban. Recebe o client por parâmetro, como os demais
 * serviços do módulo.
 */
import type { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { PLANEJAMENTO_CATEGORIAS, PLANEJAMENTO_STATUS, type PlanejamentoItem } from '@/lib/planejamento';
import { NaoEncontrado } from '../lib/http';
import { pessoasPorId } from './usuarios';

const texto = (max: number) => z.string().trim().max(max);

export const bodyCriarPlanejamento = z.object({
  titulo: texto(200).min(1, 'Informe o título.'),
  descricao: texto(5000).nullish(),
  categoria: z.enum(PLANEJAMENTO_CATEGORIAS),
  responsavelId: z.string().min(1).nullish(),
  status: z.enum(PLANEJAMENTO_STATUS).optional(),
});

export const bodyEditarPlanejamento = z
  .object({
    titulo: texto(200).min(1, 'Informe o título.'),
    descricao: texto(5000).nullable(),
    categoria: z.enum(PLANEJAMENTO_CATEGORIAS),
    responsavelId: z.string().min(1).nullable(),
    status: z.enum(PLANEJAMENTO_STATUS),
  })
  .partial();

type Linha = {
  id: string;
  titulo: string;
  descricao: string | null;
  categoria: string;
  status: string;
  responsavelId: string | null;
  criadoPor: string | null;
  criadoEm: Date;
  concluidoEm: Date | null;
};

async function montar(prisma: PrismaClient, linhas: Linha[]): Promise<PlanejamentoItem[]> {
  const pessoas = await pessoasPorId(prisma, linhas.flatMap((l) => [l.responsavelId, l.criadoPor]));
  return linhas.map((l) => {
    const resp = l.responsavelId ? pessoas[l.responsavelId] : undefined;
    return {
      id: l.id,
      titulo: l.titulo,
      descricao: l.descricao,
      categoria: l.categoria as PlanejamentoItem['categoria'],
      status: l.status as PlanejamentoItem['status'],
      responsavelId: l.responsavelId,
      responsavelNome: resp?.nome ?? null,
      responsavelIniciais: resp?.iniciais ?? null,
      criadoPorNome: l.criadoPor ? (pessoas[l.criadoPor]?.nome ?? null) : null,
      criadoEm: l.criadoEm.toISOString(),
      concluidoEm: l.concluidoEm ? l.concluidoEm.toISOString() : null,
    };
  });
}

export async function listarPlanejamento(prisma: PrismaClient) {
  const linhas = await prisma.psOpsPlanejamentoItem.findMany({ orderBy: { criadoEm: 'desc' } });
  return montar(prisma, linhas);
}

export async function criarPlanejamento(
  prisma: PrismaClient,
  dados: z.infer<typeof bodyCriarPlanejamento>,
  usuarioId: string,
) {
  const status = dados.status ?? 'BACKLOG';
  const linha = await prisma.psOpsPlanejamentoItem.create({
    data: {
      titulo: dados.titulo,
      descricao: dados.descricao?.trim() || null,
      categoria: dados.categoria,
      responsavelId: dados.responsavelId ?? null,
      status,
      criadoPor: usuarioId,
      concluidoEm: status === 'DONE' ? new Date() : null,
    },
  });
  return (await montar(prisma, [linha]))[0]!;
}

export async function editarPlanejamento(
  prisma: PrismaClient,
  id: string,
  dados: z.infer<typeof bodyEditarPlanejamento>,
) {
  const atual = await prisma.psOpsPlanejamentoItem.findUnique({ where: { id } });
  if (!atual) throw new NaoEncontrado('Item do planejamento');
  const mudouStatus = dados.status !== undefined && dados.status !== atual.status;
  const linha = await prisma.psOpsPlanejamentoItem.update({
    where: { id },
    data: {
      ...(dados.titulo !== undefined ? { titulo: dados.titulo } : {}),
      ...(dados.descricao !== undefined ? { descricao: dados.descricao?.trim() || null } : {}),
      ...(dados.categoria !== undefined ? { categoria: dados.categoria } : {}),
      ...(dados.responsavelId !== undefined ? { responsavelId: dados.responsavelId } : {}),
      ...(mudouStatus
        ? { status: dados.status, concluidoEm: dados.status === 'DONE' ? new Date() : null }
        : {}),
    },
  });
  return (await montar(prisma, [linha]))[0]!;
}

export async function apagarPlanejamento(prisma: PrismaClient, id: string) {
  const atual = await prisma.psOpsPlanejamentoItem.findUnique({ where: { id }, select: { id: true } });
  if (!atual) throw new NaoEncontrado('Item do planejamento');
  await prisma.psOpsPlanejamentoItem.delete({ where: { id } });
  return { ok: true };
}
