/**
 * CLI da biblioteca de demos do ZD Auto Config.
 *
 *   npm run zdcfg:library -- --list-library [--tipo interna|externa]
 *   npm run zdcfg:library -- --library 109 --lang es [--code 209]  (carrega e mostra a prévia)
 *   npm run zdcfg:library -- --export-library 109 --lang es --out ./saida
 *   npm run zdcfg:library -- --verify-library                 (CI: sai com 1 se houver erro)
 *   npm run zdcfg:library -- --file "minha planilha.xlsx"     (prévia de uma planilha personalizada)
 *   npm run zdcfg:library -- --update-manifest                (recalcula o sha256 depois de trocar planilhas)
 *
 * O provisionamento em si é feito pela tela do ZD Auto Config (passo a passo,
 * pelo servidor); esta CLI cobre carregar, conferir e exportar planilhas.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'fs';
import { basename, join, resolve } from 'path';
import type { Blueprint } from '../lib/zdcfg/blueprint';
import {
  type DemoBiblioteca, IDIOMAS, TIPOS_DEMO, abasFaltando, aplicarCodigo, aplicarRenomeacao, porSegmento, totalRenomeados,
} from '../lib/zdcfg/biblioteca';
import { PASTA_BIBLIOTECA, atualizarManifest, caminhoDemo, carregarBiblioteca, sha256 } from '../lib/zdcfg/biblioteca-fs';
import { validarCodigo } from '../lib/zdcfg/excluir';
import { planilhaParaBlueprint } from '../lib/zdcfg/planilha';
import { lerXlsx } from '../lib/zdcfg/xlsx';

const args = process.argv.slice(2);
const val = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const tem = (k: string) => args.includes(k);
const dir = resolve(val('--dir') || PASTA_BIBLIOTECA);

function previa(bp: Blueprint) {
  const linhas = [
    `marca: ${bp.marca?.nome ?? '-'} (identificador ${bp.identificador}, tag_prefix ${bp.tag_prefix}, idioma ${bp.idioma})`,
    `grupos ${bp.grupos.length} · campos ${bp.campos_ticket.length} · condicionais ${bp.condicionais.length} · macros ${bp.macros.length}`
      + ` · artigos ${bp.guide_artigos.length} · views de caso de uso ${bp.views_caso_uso.length}`,
    `gatilhos: ${bp.gatilhos_padrao.map((g) => `${g.nome} [${g.canal}]`).join(' | ') || '-'}`,
    `Copilot: ${bp.copilots.map((c) => c.titulo).join(' | ') || '-'}`,
    `AI Agents: ${bp.ai_agents.map((a) => a.nome).join(' | ') || '-'}`,
  ];
  console.log(linhas.map((l) => `  ${l}`).join('\n'));
}

function acharDemo(demos: DemoBiblioteca[], id?: string, lang?: string): DemoBiblioteca {
  if (!id || !lang) { console.error('Informe --library/--export-library <ID> e --lang <pt-br|en-us|es>.'); process.exit(2); }
  if (!(IDIOMAS as readonly string[]).includes(lang)) { console.error(`Idioma inválido: ${lang} (use ${IDIOMAS.join(', ')}).`); process.exit(2); }
  const d = demos.find((x) => x.id === id && x.idioma === lang);
  if (!d) { console.error(`Demo ${id} ${lang} não encontrada ou inválida (rode --verify-library para ver o motivo).`); process.exit(1); }
  return d;
}

function main(): number {
  if (tem('--update-manifest')) {
    const mudou = atualizarManifest(dir);
    console.log(mudou.length ? `sha256 atualizado em ${mudou.length} entrada(s):\n  ${mudou.join('\n  ')}` : 'manifest já estava em dia.');
    return 0;
  }

  if (tem('--file')) {
    const f = val('--file')!;
    const bytes = new Uint8Array(readFileSync(f));
    const abas = lerXlsx(bytes);
    const falta = abasFaltando(abas);
    if (falta.length) { console.error(`Planilha fora do formato v5: faltam as abas ${falta.join(', ')}.`); return 1; }
    console.log(`${basename(f)} (origem upload, sha256 ${sha256(bytes)})`);
    previa(planilhaParaBlueprint(abas));
    return 0;
  }

  const logs: string[] = [];
  const est = carregarBiblioteca(dir, (m) => logs.push(m));

  if (tem('--verify-library')) {
    logs.forEach((l) => console.log(l));
    console.log(`biblioteca ${dir}: template ${est.versao || '?'}, ${est.demos.length} válida(s), `
      + `${est.invalidas.length} inválida(s), ${est.orfaos.length} órfão(s)`);
    for (const d of est.demos) {
      const n = totalRenomeados(d.renomear);
      if (n) console.log(`  ${d.id} ${d.idioma}: ${n} nome(s) com sufixo do idioma (repetidos em outro idioma)`);
    }
    return est.invalidas.length ? 1 : 0;
  }

  if (tem('--list-library')) {
    logs.forEach((l) => console.error(l));
    const tipo = val('--tipo');
    if (tem('--tipo') && !(TIPOS_DEMO as readonly string[]).includes(String(tipo))) {
      console.error(`--tipo: use ${TIPOS_DEMO.join(' ou ')}.`);
      return 2;
    }
    console.log('id\temoji\ttipo\tsegmento\tidiomas');
    for (const s of porSegmento(est.demos)) {
      if (tipo && s.tipo !== tipo) continue;
      console.log(`${s.id}\t${s.emoji}\t${s.tipo}\t${s.segmento['pt-br']}\t${s.idiomas.map((d) => d.idioma).join(', ')}`);
    }
    return 0;
  }

  if (tem('--library')) {
    const d = acharDemo(est.demos, val('--library'), val('--lang'));
    const c = caminhoDemo(dir, d)!;
    let bp = aplicarRenomeacao(planilhaParaBlueprint(lerXlsx(new Uint8Array(readFileSync(c)))), d.renomear);
    if (tem('--code')) {
      const cod = validarCodigo(val('--code'));
      if (!cod) { console.error('--code: use um número de 1 a 9999.'); return 2; }
      bp = aplicarCodigo(bp, d.id, cod);
    }
    console.log(`${d.arquivo} (origem library, id ${d.id}, idioma ${d.idioma}, sha256 ${d.sha256})`);
    previa(bp);
    return 0;
  }

  if (tem('--export-library')) {
    const d = acharDemo(est.demos, val('--export-library'), val('--lang'));
    const out = resolve(val('--out') || '.');
    if (!existsSync(out)) mkdirSync(out, { recursive: true });
    const destino = join(out, d.arquivo);
    copyFileSync(caminhoDemo(dir, d)!, destino);
    console.log(`copiado: ${destino}`);
    return 0;
  }

  console.log(readFileSync(__filename, 'utf8').split('*/')[0].replace(/^\/\*\*?/, '').replace(/^ \* ?/gm, ''));
  return 2;
}

process.exit(main());
