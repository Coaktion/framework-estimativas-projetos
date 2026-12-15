'use server';

/**
 * Liga/desliga o "Ver como" (lib/view-as.ts). Confere o admin REAL
 * (realIsAdmin, relido do banco na sessão): durante a simulação isAdmin é
 * false, e sair precisa continuar funcionando.
 */
import { cookies } from 'next/headers';
import { getServerSession } from 'next-auth';
import { revalidatePath } from 'next/cache';
import { authOptions } from '@/lib/auth';
import { recordAdminChange } from '@/lib/admin-audit';
import { VIEW_AS_COOKIE, VIEW_AS_MAX_AGE_S, parseViewAs } from '@/lib/view-as';

export async function setViewAsAction(segment: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const session: any = await getServerSession(authOptions);
  if (!session?.user?.realIsAdmin) return { ok: false, error: 'forbidden' };
  const target = segment ? parseViewAs(segment) : null;
  if (segment && !target) return { ok: false, error: 'invalid_segment' };

  if (target) {
    cookies().set(VIEW_AS_COOKIE, target, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: VIEW_AS_MAX_AGE_S,
    });
  } else {
    cookies().delete(VIEW_AS_COOKIE);
  }
  await recordAdminChange({
    userId: Number(session.user.id) || null,
    area: 'permissions',
    action: target ? 'view_as_start' : 'view_as_stop',
    summary: target ? `Ver como: ${target}` : 'Ver como: encerrado',
    details: { segment: target },
  }).catch(() => {});
  revalidatePath('/', 'layout');
  return { ok: true };
}
