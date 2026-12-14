import { NextResponse } from 'next/server';
import { exigirAcesso, semCache } from '@/lib/zdcfg/acesso';
import { ErroCofre, credenciaisParaExcluir } from '@/lib/zdcfg/cofre';
import { type TipoExclusao, validarCodigo } from '@/lib/zdcfg/excluir';
import { respostaPasso } from '@/lib/zdcfg/excluir-servidor';
import { ZendeskClient } from '@/lib/zdcfg/zendesk';

export const dynamic = 'force-dynamic';
export const maxDuration = 26;

/**
 * Excluir demo: apaga UM item (o servidor relê o item e revalida o código antes).
 * Auditoria: uma linha estruturada por item no log de funções do Netlify.
 */
export async function POST(req: Request) {
  const quem = await exigirAcesso('escrita');
  if (quem instanceof NextResponse) return quem;
  const b = (await req.json().catch(() => ({}))) as {
    envId?: string; codigo?: unknown; item?: { tipo: TipoExclusao; id: number | string; nome?: string };
  };
  const codigo = validarCodigo(b.codigo);
  if (!codigo || !b.item) return NextResponse.json({ ok: false, erro: 'pedido inválido (código ou item)' }, { status: 400 });
  const auditar = (resultado: string, detalhe?: string) => console.info(JSON.stringify({
    evento: 'zdcfg.excluir_demo', usuario: quem.email, ambiente: b.envId, codigo,
    tipo: b.item?.tipo, id: b.item?.id, nome: b.item?.nome, resultado, ...(detalhe ? { detalhe } : {}),
  }));
  try {
    const c = new ZendeskClient(await credenciaisParaExcluir(quem, String(b.envId || '')), false);
    const r = await respostaPasso(c, codigo, b.item);
    if (r.ok) auditar(r.resultado);
    else if ('erro' in r) auditar('falha', r.erro);
    return NextResponse.json(r, { headers: semCache });
  } catch (e) {
    if (e instanceof ErroCofre) return NextResponse.json({ ok: false, erro: e.message }, { status: e.status });
    console.error('[zd-auto-config] excluir/passo', b?.item?.tipo, e);
    auditar('erro_interno');
    return NextResponse.json({ ok: false, erro: 'erro interno (detalhes no log do servidor)' }, { status: 500 });
  }
}
