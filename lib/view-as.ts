/**
 * "Ver como" (simulação de segmento) para admins: o admin escolhe um segmento
 * e passa a usar o Tool Center como alguém daquele segmento — menu, páginas,
 * permissões, níveis de acesso e o que pode ver/editar — para validar
 * mudanças (ex.: Admin › Permissões por segmento).
 *
 * A escolha fica num cookie httpOnly. Ele só vale para quem é ADMIN de verdade
 * no banco (conferido no callback de sessão, lib/auth.ts): um usuário comum
 * que forjar o cookie é ignorado. Chave de API / MCP não usam cookie.
 */
import { CONFIGURABLE_SEGMENTS, type ConfigurableSegment } from '@/lib/segments';

export const VIEW_AS_COOKIE = 'tc_view_as';
/** A simulação expira sozinha (o admin não fica "preso" num segmento). */
export const VIEW_AS_MAX_AGE_S = 8 * 60 * 60;

export function parseViewAs(value: string | null | undefined): ConfigurableSegment | null {
  const v = String(value || '').trim().toUpperCase();
  return (CONFIGURABLE_SEGMENTS as readonly string[]).includes(v) ? (v as ConfigurableSegment) : null;
}

/** Segmento simulado do pedido atual (cookie), ou null. Só servidor. */
export function readViewAsCookie(): ConfigurableSegment | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { cookies } = require('next/headers') as typeof import('next/headers');
    return parseViewAs(cookies().get(VIEW_AS_COOKIE)?.value);
  } catch {
    return null; // fora de um pedido (script, teste)
  }
}
