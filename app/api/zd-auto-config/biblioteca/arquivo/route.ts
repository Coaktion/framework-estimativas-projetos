import { readFileSync } from 'fs';
import { NextResponse } from 'next/server';
import { exigirAcesso } from '@/lib/zdcfg/acesso';
import { PASTA_BIBLIOTECA, bibliotecaDoServidor, caminhoDemo } from '@/lib/zdcfg/biblioteca-fs';

export const dynamic = 'force-dynamic';

/**
 * Planilha original de uma demo da biblioteca (?id=109&idioma=es), com o nome
 * original (acentos preservados via filename* em UTF-8). Serve tanto para
 * "Baixar planilha" quanto para a tela ler a prévia e usar a demo.
 */
export async function GET(req: Request) {
  const quem = await exigirAcesso();
  if (quem instanceof NextResponse) return quem;
  const u = new URL(req.url);
  const id = u.searchParams.get('id') || '';
  const idioma = u.searchParams.get('idioma') || '';
  const d = bibliotecaDoServidor().demos.find((x) => x.id === id && x.idioma === idioma);
  if (!d) return NextResponse.json({ ok: false, erro: 'demo não encontrada ou inválida' }, { status: 404 });
  const caminho = caminhoDemo(PASTA_BIBLIOTECA, d);
  if (!caminho) return NextResponse.json({ ok: false, erro: 'arquivo não encontrado' }, { status: 404 });
  const bytes = readFileSync(caminho);
  const ascii = d.arquivo.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(d.arquivo)}`,
      'Cache-Control': 'private, max-age=3600',
      ETag: `"${d.sha256}"`,
      'X-Sha256': d.sha256,
    },
  });
}
