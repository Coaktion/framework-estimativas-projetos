/**
 * Quem pode usar as rotas do ZD Auto Config: a sessão do NextAuth (o login do
 * site) + o segmento ADMIN/SC, relido do banco a cada pedido pelo callback de
 * sessão. SÓ SERVIDOR.
 */
import { getServerSession } from 'next-auth';
import { NextResponse } from 'next/server';
import { authOptions } from '@/lib/auth';
import { getAccessLevel, type AccessLevel } from '@/lib/segments';

export type Quem = { id: number; email: string; isAdmin: boolean; nivel: AccessLevel };

/**
 * Sessão + nível no ZD Auto Config (Admin › Permissões por segmento).
 * 'leitura' (padrão): Só leitura ou Total. 'escrita': só Total — criar, editar
 * e excluir ambientes, aplicar passos, rollback e exclusão de demo.
 */
export async function exigirAcesso(modo: 'leitura' | 'escrita' = 'leitura'): Promise<Quem | NextResponse> {
  const session: any = await getServerSession(authOptions);
  const u = session?.user;
  if (!u?.email || !u?.id) return NextResponse.json({ ok: false, erro: 'não autenticado' }, { status: 401 });
  const nivel = getAccessLevel(u, 'zdAutoConfig');
  if (nivel === 'NONE') return NextResponse.json({ ok: false, erro: 'sem permissão para o ZD Auto Config' }, { status: 403 });
  if (modo === 'escrita' && nivel !== 'FULL') return somenteLeitura();
  return { id: parseInt(String(u.id), 10), email: String(u.email).toLowerCase(), isAdmin: Boolean(u.isAdmin), nivel };
}

/** Resposta padrão para escrita negada a quem tem Só leitura. */
export function somenteLeitura() {
  return NextResponse.json({ ok: false, erro: 'acesso somente leitura ao ZD Auto Config' }, { status: 403 });
}

export const semCache = { 'Cache-Control': 'no-store' };
