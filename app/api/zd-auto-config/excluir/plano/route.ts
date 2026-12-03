import { NextResponse } from 'next/server';
import { exigirAcesso, semCache } from '@/lib/zdcfg/acesso';
import { ErroCofre, credenciaisParaExcluir } from '@/lib/zdcfg/cofre';
import { type IdsDemo, type Leitura, LEITURAS, validarCodigo } from '@/lib/zdcfg/excluir';
import { respostaLeitura } from '@/lib/zdcfg/excluir-servidor';
import { ZendeskClient } from '@/lib/zdcfg/zendesk';

export const dynamic = 'force-dynamic';
export const maxDuration = 26;

const lista = (v: unknown) => (Array.isArray(v) ? v.map(String).filter((x) => /^\d{1,20}$/.test(x)).slice(0, 200) : []);

/**
 * Excluir demo: UMA leitura do plano (só leituras). A tela chama uma vez por
 * tipo, na ordem de LEITURAS, e monta o plano.
 */
export async function POST(req: Request) {
  const quem = await exigirAcesso();
  if (quem instanceof NextResponse) return quem;
  const b = (await req.json().catch(() => ({}))) as { envId?: string; codigo?: unknown; leitura?: string; ids?: Partial<IdsDemo> };
  const codigo = validarCodigo(b.codigo);
  if (!codigo) return NextResponse.json({ ok: false, erro: 'Código inválido: use de 1 a 4 dígitos, diferente de 0.' }, { status: 400 });
  if (!(LEITURAS as readonly string[]).includes(String(b.leitura))) {
    return NextResponse.json({ ok: false, erro: 'leitura inválida' }, { status: 400 });
  }
  const ids: IdsDemo = { brands: lista(b.ids?.brands), forms: lista(b.ids?.forms), groups: lista(b.ids?.groups) };
  try {
    const c = new ZendeskClient(await credenciaisParaExcluir(quem, String(b.envId || '')), false);
    return NextResponse.json(await respostaLeitura(c, b.leitura as Leitura, codigo, ids), { headers: semCache });
  } catch (e) {
    if (e instanceof ErroCofre) return NextResponse.json({ ok: false, erro: e.message }, { status: e.status });
    console.error('[zd-auto-config] excluir/plano', b?.leitura, e);
    return NextResponse.json({ ok: false, erro: 'erro interno (detalhes no log do servidor)' }, { status: 500 });
  }
}
