/**
 * Biblioteca de demos padrão: leitura e validação da pasta library/. SÓ NODE
 * (servidor e CLI). Uma planilha com problema fica fora do seletor e vai para
 * o log com o motivo; ela nunca derruba a aplicação.
 */
import { createHash } from 'crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { Blueprint } from './blueprint';
import {
  type DemoBiblioteca, type EntradaManifest, type EstadoBiblioteca, type IdiomaDemo, type Invalida, type Manifest,
  IDIOMAS, TIPOS_DEMO, VERSOES_SUPORTADAS, calcularRenomeacao, chaveDemo, nfc, tipoDemo, validarDemo,
} from './biblioteca';
import { type Aba, planilhaParaBlueprint } from './planilha';
import { lerXlsx } from './xlsx';

export const PASTA_BIBLIOTECA = join(process.cwd(), 'library');

export const sha256 = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

/** Arquivo da pasta cujo nome casa (em NFC) com o nome do manifest. */
function acharArquivo(dir: string, nome: string, nomesNaPasta: string[]): string | null {
  const alvo = nfc(nome);
  const achado = nomesNaPasta.find((f) => nfc(f) === alvo);
  return achado ? join(dir, achado) : null;
}

export function lerManifest(dir: string): Manifest {
  const bruto = readFileSync(join(dir, 'manifest.json'), 'utf8').replace(/^﻿/, '');
  return JSON.parse(bruto) as Manifest;
}

/** Lê e valida a biblioteca inteira. `log` recebe uma linha por problema. */
export function carregarBiblioteca(dir = PASTA_BIBLIOTECA, log: (m: string) => void = () => {}): EstadoBiblioteca {
  const estado: EstadoBiblioteca = { versao: '', demos: [], invalidas: [], orfaos: [] };
  const recusar = (x: Invalida) => { estado.invalidas.push(x); log(`biblioteca: FORA do seletor ${x.arquivo}: ${x.motivo}`); };
  if (!existsSync(join(dir, 'manifest.json'))) {
    recusar({ arquivo: 'manifest.json', motivo: `manifest.json não encontrado em ${dir}` });
    return estado;
  }
  let man: Manifest;
  try { man = lerManifest(dir); } catch (e) {
    recusar({ arquivo: 'manifest.json', motivo: `manifest.json inválido: ${(e as Error).message}` });
    return estado;
  }
  estado.versao = String(man.template_version || '');
  if (!VERSOES_SUPORTADAS.includes(estado.versao)) {
    recusar({ arquivo: 'manifest.json', motivo: `template_version "${estado.versao}" não suportado (aceitos: ${VERSOES_SUPORTADAS.join(', ')})` });
    return estado;
  }
  const naPasta = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.xlsx'));
  const usados = new Set<string>();
  const lidos: { e: EntradaManifest; bp: Blueprint; sha: string }[] = [];
  const vistos = new Set<string>();

  for (const e of man.demos || []) {
    const arquivo = nfc(e.arquivo || '');
    const base = { arquivo, id: e.id, idioma: e.idioma };
    if (!e.id || !e.emoji || !(IDIOMAS as readonly string[]).includes(e.idioma)) {
      recusar({ ...base, motivo: 'entrada do manifest sem id, emoji ou com idioma inválido' });
      continue;
    }
    const tipo = tipoDemo(e.tipo);
    if (!tipo) { recusar({ ...base, motivo: `tipo "${e.tipo}" inválido (aceitos: ${TIPOS_DEMO.join(', ')})` }); continue; }
    const k = chaveDemo(e.id, e.idioma);
    if (vistos.has(k)) { recusar({ ...base, motivo: `entrada duplicada para ${e.id} ${e.idioma}` }); continue; }
    vistos.add(k);
    const caminho = acharArquivo(dir, arquivo, naPasta);
    if (!caminho) { recusar({ ...base, motivo: 'arquivo não encontrado na pasta' }); continue; }
    usados.add(nfc(caminho.split(/[\\/]/).pop()!));
    const bytes = new Uint8Array(readFileSync(caminho));
    const sha = sha256(bytes);
    if (!e.sha256) { recusar({ ...base, motivo: 'manifest sem sha256 (rode --update-manifest)' }); continue; }
    if (e.sha256 !== sha) { recusar({ ...base, motivo: `sha256 não confere (manifest ${e.sha256.slice(0, 12)}…, arquivo ${sha.slice(0, 12)}…)` }); continue; }
    let abas: Aba[];
    let bp: Blueprint | null = null;
    try {
      abas = lerXlsx(bytes);
    } catch (err) { recusar({ ...base, motivo: `não abriu como .xlsx: ${(err as Error).message}` }); continue; }
    try { bp = planilhaParaBlueprint(abas); } catch (err) {
      recusar({ ...base, motivo: `planilha inválida: ${(err as Error).message}` });
      continue;
    }
    const erros = validarDemo(e, abas, bp);
    if (erros.length) { recusar({ ...base, motivo: erros.join('; ') }); continue; }
    lidos.push({ e: { ...e, tipo, arquivo }, bp, sha });
  }

  for (const f of naPasta) {
    if (!usados.has(nfc(f))) { estado.orfaos.push(nfc(f)); log(`biblioteca: arquivo órfão ignorado (sem entrada no manifest): ${nfc(f)}`); }
  }

  for (const { e, bp, sha } of lidos) {
    const irmaos = lidos.filter((x) => x.e.id === e.id && x.e.idioma !== e.idioma).map((x) => x.bp);
    const demo: DemoBiblioteca = { ...e, tipo: e.tipo ?? 'externa', sha256: sha, renomear: calcularRenomeacao(e.idioma as IdiomaDemo, bp, irmaos) };
    estado.demos.push(demo);
  }
  estado.demos.sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }) || IDIOMAS.indexOf(a.idioma) - IDIOMAS.indexOf(b.idioma));
  return estado;
}

/** Caminho do .xlsx de uma demo válida (para baixar ou carregar). */
export function caminhoDemo(dir: string, d: { arquivo: string }): string | null {
  const naPasta = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.xlsx'));
  return acharArquivo(dir, d.arquivo, naPasta);
}

/**
 * Atualiza o sha256 de cada entrada (e o atualizado_em das que mudaram). Usado
 * pela CLI depois de copiar uma planilha nova ou corrigida para library/.
 */
export function atualizarManifest(dir = PASTA_BIBLIOTECA, hoje = new Date().toISOString().slice(0, 10)): string[] {
  const man = lerManifest(dir);
  const naPasta = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.xlsx'));
  const mudou: string[] = [];
  for (const e of man.demos) {
    e.arquivo = nfc(e.arquivo);
    const c = acharArquivo(dir, e.arquivo, naPasta);
    if (!c) continue;
    const sha = sha256(new Uint8Array(readFileSync(c)));
    if (e.sha256 !== sha) {
      if (e.sha256) e.atualizado_em = hoje;
      e.sha256 = sha;
      mudou.push(e.arquivo);
    }
  }
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man, null, 1) + '\n', 'utf8');
  return mudou;
}

// ---------------------------------------------------------------- cache do servidor
let cache: { estado: EstadoBiblioteca; em: number } | null = null;

/** Estado da biblioteca, lido uma vez por instância do servidor (a pasta é só leitura). */
export function bibliotecaDoServidor(): EstadoBiblioteca {
  if (!cache) {
    const estado = carregarBiblioteca(PASTA_BIBLIOTECA, (m) => console.warn(`[zd-auto-config] ${m}`));
    console.info(`[zd-auto-config] biblioteca: ${estado.demos.length} demo(s) válida(s), ${estado.invalidas.length} fora do seletor, ${estado.orfaos.length} órfão(s)`);
    cache = { estado, em: Date.now() };
  }
  return cache.estado;
}
