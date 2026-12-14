/**
 * GET  /api/pre-sales-ops/planejamento — itens do kanban do Planejamento.
 * POST /api/pre-sales-ops/planejamento — cria um item.
 */
import { prisma } from '@/lib/psops/lib/db';
import { exigirUsuario } from '@/lib/psops/lib/auth';
import { criado, handler, lerBody, ok } from '@/lib/psops/lib/http';
import { bodyCriarPlanejamento, criarPlanejamento, listarPlanejamento } from '@/lib/psops/services/planejamento';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handler(async () => {
    await exigirUsuario();
    return ok({ itens: await listarPlanejamento(prisma) });
  });
}

export async function POST(req: Request) {
  return handler(async () => {
    const u = await exigirUsuario('escrita');
    const body = await lerBody(req, bodyCriarPlanejamento);
    return criado(await criarPlanejamento(prisma, body, u.id));
  });
}
