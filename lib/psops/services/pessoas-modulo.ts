/**
 * Quem pode ser responsável no Pre-Sales Ops (atividades, artefatos e
 * Planejamento): os usuários do portal com acesso ao módulo, pela MESMA regra
 * do menu (lib/segments.ts e a matriz do Admin), inclusive segmentos legados.
 * Usado pela rota /api/pre-sales-ops/pessoas e pelo MCP.
 */
import type { PrismaClient } from '@prisma/client';
import { canAccessPreSalesOps, normalizeSegment, permissionsForSegment } from '@/lib/segments';
import { loadSegmentPermissions } from '@/lib/segment-permissions-server';
import { iniciaisDe, type Pessoa } from './usuarios';

export async function pessoasComAcessoAoModulo(prisma: PrismaClient): Promise<Array<Pessoa & { email: string }>> {
  // A tabela de usuários do portal é pequena.
  const usuarios = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, isAdmin: true },
    orderBy: { name: 'asc' },
  });
  const { matrix } = await loadSegmentPermissions();
  return usuarios
    .filter((u) => canAccessPreSalesOps({
      isAdmin: u.isAdmin,
      role: u.role,
      permissions: permissionsForSegment(matrix, normalizeSegment(u.role), u.isAdmin),
    }))
    .map((u) => {
      const nome = u.name?.trim() || u.email.split('@')[0]!;
      return { id: String(u.id), nome, iniciais: iniciaisDe(nome), email: u.email };
    });
}
