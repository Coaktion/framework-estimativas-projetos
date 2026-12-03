/**
 * Excluir demo por código — orquestração. Roda no NAVEGADOR: chama o servidor
 * uma leitura/um item por vez. Recebe as funções de chamada para poder ser
 * testado no Node contra um Zendesk simulado.
 */
import {
  type IdsDemo, type ItemExclusao, type Leitura, type PlanoExclusao, type RespostaLeitura,
  LEITURAS, NOME_TIPO, idsDemo, planoVazio,
} from './excluir';

type Espera = { ok: false; tenteEm: number };
type Erro = { ok: false; erro: string };
export type RespostaPlano = ({ ok: true } & RespostaLeitura) | Erro | Espera;
export type RespostaPassoExclusao =
  | { ok: true; logs: string[]; resultado: 'apagado' | 'ja_nao_existia' | 'mantido' }
  | Erro | Espera;

const dormirPadrao = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MAX_ESPERAS = 8;

/** Erro que interrompe a análise (acesso recusado, falha de leitura). */
export class ErroAnalise extends Error {}

export async function analisar(o: {
  codigo: number;
  subdominio: string;
  ler: (leitura: Leitura, ids: IdsDemo) => Promise<RespostaPlano>;
  log?: (m: string) => void;
  dormir?: (ms: number) => Promise<void>;
}): Promise<PlanoExclusao> {
  const dormir = o.dormir ?? dormirPadrao;
  const plano = planoVazio(o.codigo, o.subdominio);
  for (const leitura of LEITURAS) {
    let r: RespostaPlano | null = null;
    for (let i = 0; ; i++) {
      r = await o.ler(leitura, idsDemo(plano));
      if (r.ok || !('tenteEm' in r)) break;
      if (i >= MAX_ESPERAS) throw new ErroAnalise('Limite de requisições do Zendesk persistente. Tente de novo em alguns minutos.');
      o.log?.(`(limite de requisições do Zendesk; aguardando ${r.tenteEm}s)`);
      await dormir(r.tenteEm * 1000);
    }
    if (!r.ok) throw new ErroAnalise((r as Erro).erro);
    if (r.conectado) plano.conectado = r.conectado;
    if (leitura !== 'acesso' && leitura !== 'apps') {
      plano.itens[leitura] = r.itens;
      plano.brutos[leitura] = r.brutos;
    }
    plano.relacionados.push(...(r.relacionados || []));
    plano.avisos.push(...(r.avisos || []));
    if (r.bloqueio) {
      plano.bloqueio = r.bloqueio;
      return plano;
    }
  }
  return plano;
}

export type Falha = { item: ItemExclusao; erro: string };
export type ResumoExclusao = {
  apagados: ItemExclusao[];
  jaNaoExistiam: ItemExclusao[];
  mantidos: ItemExclusao[];
  falhas: Falha[];
  interrompido: boolean;
};

export async function executarExclusao(o: {
  fila: ItemExclusao[];
  chamar: (item: ItemExclusao) => Promise<RespostaPassoExclusao>;
  log: (m: string) => void;
  cancelado: () => boolean;
  progresso?: (feitos: number, total: number) => void;
  dormir?: (ms: number) => Promise<void>;
}): Promise<ResumoExclusao> {
  const dormir = o.dormir ?? dormirPadrao;
  const res: ResumoExclusao = { apagados: [], jaNaoExistiam: [], mantidos: [], falhas: [], interrompido: false };
  o.progresso?.(0, o.fila.length);
  for (let i = 0; i < o.fila.length; i++) {
    if (o.cancelado()) { res.interrompido = true; break; }
    const it = o.fila[i];
    let r: RespostaPassoExclusao;
    try {
      for (let tentativa = 0; ; tentativa++) {
        r = await o.chamar(it);
        if (r.ok || !('tenteEm' in r)) break;
        if (tentativa >= MAX_ESPERAS) { r = { ok: false, erro: 'limite de requisições do Zendesk persistente' }; break; }
        o.log(`(limite de requisições do Zendesk; aguardando ${r.tenteEm}s e repetindo o mesmo item)`);
        await dormir(r.tenteEm * 1000);
        if (o.cancelado()) break;
      }
    } catch (e) {
      r = { ok: false, erro: `falha de comunicação com o servidor: ${(e as Error).message}` };
    }
    if (!r!.ok && 'tenteEm' in r!) { res.interrompido = true; break; } // cancelado durante a espera
    if (r!.ok) {
      r!.logs.forEach(o.log);
      if (r!.resultado === 'apagado') res.apagados.push(it);
      else if (r!.resultado === 'ja_nao_existia') res.jaNaoExistiam.push(it);
      else res.mantidos.push(it);
    } else {
      const erro = (r as Erro).erro;
      o.log(`! ${erro.startsWith('FALHOU') || erro.startsWith('RECUSADO') ? erro : `FALHOU ${NOME_TIPO[it.tipo]} ${it.nome}: ${erro}`}`);
      res.falhas.push({ item: it, erro });
    }
    o.progresso?.(i + 1, o.fila.length);
  }
  const ok = res.apagados.length + res.jaNaoExistiam.length;
  if (res.interrompido) o.log(`INTERROMPIDO pelo usuário. O que já foi apagado não volta.`);
  o.log(`CONCLUÍDO: ${ok} apagado(s), ${res.falhas.length} falha(s)`
    + `${res.jaNaoExistiam.length ? ` (${res.jaNaoExistiam.length} já não existia(m))` : ''}`
    + `${res.mantidos.length ? `, ${res.mantidos.length} mantido(s)` : ''}.`);
  return res;
}
