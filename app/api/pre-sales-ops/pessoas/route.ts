/**
 * GET /api/pre-sales-ops/pessoas — quem pode ser dono de artefato ou
 * responsável por atividade: os usuários do portal com acesso ao módulo.
 */
import { prisma } from '@/lib/psops/lib/db';
import { exigirUsuario } from '@/lib/psops/lib/auth';
import { handler, ok } from '@/lib/psops/lib/http';
import { pessoasComAcessoAoModulo } from '@/lib/psops/services/pessoas-modulo';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handler(async () => {
    const eu = await exigirUsuario();
    const itens = (await pessoasComAcessoAoModulo(prisma)).map(({ id, nome, iniciais }) => ({ id, nome, iniciais }));
    return ok({ itens, euId: eu.id });
  });
}
