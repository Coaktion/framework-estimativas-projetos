/**
 * Planejamento do time de pré-vendas (menu Pre Sales Ops › Planejamento).
 *
 * Um kanban simples, irmão do Backlog do Radar: Backlog → Em andamento →
 * Concluído. Cada item tem título, descrição, responsável (um SC) e a frente a
 * que pertence.
 *
 * Constantes e regra de acesso, sem banco: serve ao cliente e ao servidor.
 */
import { canAccessPreSalesOps, type PermissionUser } from '@/lib/segments';

export const PLANEJAMENTO_STATUS = ['BACKLOG', 'DOING', 'DONE'] as const;
export type PlanejamentoStatus = (typeof PLANEJAMENTO_STATUS)[number];

export const PLANEJAMENTO_CATEGORIAS = ['TOOL_CENTER', 'ESTRUTURACAO', 'PROCESSOS', 'DOCUMENTACOES'] as const;
export type PlanejamentoCategoria = (typeof PLANEJAMENTO_CATEGORIAS)[number];

/** Mesmo público do Radar: o time de pré-vendas. */
export function canAccessPlanejamento(user?: PermissionUser | null): boolean {
  return canAccessPreSalesOps(user);
}

export interface PlanejamentoItem {
  id: string;
  titulo: string;
  descricao: string | null;
  categoria: PlanejamentoCategoria;
  status: PlanejamentoStatus;
  responsavelId: string | null;
  responsavelNome: string | null;
  responsavelIniciais: string | null;
  criadoPorNome: string | null;
  criadoEm: string;
  concluidoEm: string | null;
}
