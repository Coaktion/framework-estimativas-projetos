/**
 * PATCH  /api/pre-sales-ops/planejamento/:id — mover o card ou editar campos.
 * DELETE /api/pre-sales-ops/planejamento/:id — apaga o item.
 */
import { prisma } from '@/lib/psops/lib/db';
import { exigirUsuario } from '@/lib/psops/lib/auth';
import { handler, lerBody, ok } from '@/lib/psops/lib/http';
import { apagarPlanejamento, bodyEditarPlanejamento, editarPlanejamento } from '@/lib/psops/services/planejamento';

export const dynamic = 'force-dynamic';

export async function PATCH(req: Request, { params }: { params: { id: string } }) {
  return handler(async () => {
    await exigirUsuario('escrita');
    const body = await lerBody(req, bodyEditarPlanejamento);
    return ok(await editarPlanejamento(prisma, params.id, body));
  });
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  return handler(async () => {
    await exigirUsuario('escrita');
    return ok(await apagarPlanejamento(prisma, params.id));
  });
}
