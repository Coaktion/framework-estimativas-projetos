import { NextResponse } from 'next/server';
import { exigirAcesso, semCache } from '@/lib/zdcfg/acesso';
import { bibliotecaDoServidor } from '@/lib/zdcfg/biblioteca-fs';

export const dynamic = 'force-dynamic';

/**
 * Biblioteca de demos padrão: as entradas válidas (para o seletor) e as que
 * ficaram de fora, com o motivo. A pasta library/ é só leitura; o estado é
 * lido uma vez por instância do servidor.
 */
export async function GET() {
  const quem = await exigirAcesso();
  if (quem instanceof NextResponse) return quem;
  try {
    const est = bibliotecaDoServidor();
    return NextResponse.json({ ok: true, ...est }, { headers: semCache });
  } catch (e) {
    console.error('[zd-auto-config] biblioteca', e);
    return NextResponse.json({ ok: false, erro: 'biblioteca indisponível (detalhes no log do servidor)' }, { status: 500 });
  }
}
