/**
 * Biblioteca de demos padrão (pasta library/ + manifest.json): tipos e regras
 * de validação. Código compartilhado entre navegador, servidor e CLI: não
 * importe nada de Node aqui (a leitura dos arquivos fica em biblioteca-fs.ts).
 *
 * Chave de uma demo: id + idioma. O identificador (id + emoji) é o mesmo nos
 * três idiomas e o nome da marca pode se repetir: nenhum dos dois é único.
 */
import type { Blueprint } from './blueprint';
import type { Aba } from './planilha';

export const IDIOMAS = ['pt-br', 'en-us', 'es'] as const;
export type IdiomaDemo = (typeof IDIOMAS)[number];
export const VERSOES_SUPORTADAS = ['v5'];

/** Sufixo obrigatório do tag_prefix e sufixo de nome usado entre idiomas. */
export const SUFIXO_TAG: Record<IdiomaDemo, string> = { 'pt-br': '_pt', 'en-us': '_en', es: '_es' };
export const SUFIXO_NOME: Record<IdiomaDemo, string> = { 'pt-br': 'pt-br', 'en-us': 'en', es: 'es' };

/**
 * Abas do zd_auto_template_v5 exigidas nas planilhas da biblioteca (mais a
 * 3b_Views_Caso_Uso). No upload só as essenciais são exigidas: o leitor trata
 * as demais como opcionais e planilhas personalizadas antigas seguem aceitas.
 */
export const ABAS_ESSENCIAIS = ['_Controle', '0_Marca', '1_Grupos', '2_Campos_Ticket'];
export const ABAS_OBRIGATORIAS_V5 = [
  '_Controle', '0_Marca', '1_Grupos', '2_Campos_Ticket', '2b_Condicionais', '3_Views', '4_Gatilhos_Padrao',
  '5_Campos_Usuario', '6_Campos_Org', '8_Macros', '9_SLA', '10_Guide_Secoes', '10_Guide_Artigos',
];

type PorIdioma = Record<IdiomaDemo, string>;

/** Público da demo: atendimento ao cliente (externa) ou ao colaborador (interna). */
export const TIPOS_DEMO = ['externa', 'interna'] as const;
export type TipoDemo = (typeof TIPOS_DEMO)[number];
/** Manifest antigo, sem o campo: a demo é externa. Valor desconhecido: null (recusar). */
export function tipoDemo(v: unknown): TipoDemo | null {
  if (v === undefined || v === null || v === '') return 'externa';
  return (TIPOS_DEMO as readonly string[]).includes(String(v)) ? (v as TipoDemo) : null;
}

export type EntradaManifest = {
  id: string;
  emoji: string;
  /** Ausente nos manifests antigos (= externa); depois de carregada a demo sempre tem. */
  tipo?: TipoDemo;
  segmento: PorIdioma;
  idioma: IdiomaDemo;
  arquivo: string;
  dor_principal: PorIdioma;
  cena_principal: PorIdioma;
  atualizado_em: string;
  sha256?: string;
};
export type Manifest = { template_version: string; demos: EntradaManifest[] };

/** Nomes que ganham o sufixo do idioma por se repetirem em outro idioma da mesma demo. */
export type Renomeacao = {
  marca?: string;
  grupos: Record<string, string>;
  campos: Record<string, string>;
  macros: Record<string, string>;
  views_caso_uso: Record<string, string>;
};

/** Demo válida, como a tela e a CLI recebem. */
export type DemoBiblioteca = EntradaManifest & { tipo: TipoDemo; sha256: string; renomear: Renomeacao };
export type Invalida = { arquivo: string; id?: string; idioma?: string; motivo: string };
export type EstadoBiblioteca = { versao: string; demos: DemoBiblioteca[]; invalidas: Invalida[]; orfaos: string[] };

export const nfc = (s: string) => String(s ?? '').normalize('NFC');
export const chaveDemo = (id: string, idioma: string) => `${id}|${idioma}`;

/** Abas obrigatórias que faltam: 'upload' (essenciais) ou 'biblioteca' (v5 completo + 3b_Views_Caso_Uso). */
export function abasFaltando(abas: Aba[], modo: 'upload' | 'biblioteca' = 'upload'): string[] {
  const tem = new Set(abas.map((a) => a.sheet));
  const exigidas = modo === 'biblioteca' ? [...ABAS_OBRIGATORIAS_V5, '3b_Views_Caso_Uso'] : ABAS_ESSENCIAIS;
  return exigidas.filter((n) => !tem.has(n));
}

/** Confere uma planilha da biblioteca contra a entrada do manifest. Devolve os motivos de recusa. */
export function validarDemo(e: EntradaManifest, abas: Aba[], bp: Blueprint | null): string[] {
  const erros: string[] = [];
  const falta = abasFaltando(abas, 'biblioteca');
  if (falta.length) erros.push(`abas obrigatórias ausentes: ${falta.join(', ')}`);
  if (!bp) return erros;
  // comparação EXATA (sem remover o seletor de variação U+FE0F de 🛡️ ✈️ 🏛️)
  if (bp.identificador !== `${e.id}${e.emoji}`) {
    erros.push(`identificador da _Controle "${bp.identificador}" diferente de id+emoji do manifest "${e.id}${e.emoji}"`);
  }
  const suf = SUFIXO_TAG[e.idioma];
  if (!suf) erros.push(`idioma desconhecido no manifest: "${e.idioma}"`);
  else if (!bp.tag_prefix.endsWith(suf)) erros.push(`tag_prefix "${bp.tag_prefix}" não termina com "${suf}"`);
  if (bp.idioma !== e.idioma) erros.push(`idioma da planilha "${bp.idioma}" diferente do manifest "${e.idioma}"`);
  return erros;
}

/**
 * Mesmo segmento em dois idiomas no mesmo ambiente: o identificador é igual,
 * então um nome repetido entre idiomas (marca, grupo, campo, macro, view de
 * caso de uso) colidiria. A versão pt-br mantém o nome; as outras ganham
 * " (es)" / " (en)" nos nomes que existem em outro idioma da mesma demo.
 */
export function calcularRenomeacao(idioma: IdiomaDemo, bp: Blueprint, irmaos: Blueprint[]): Renomeacao {
  const r: Renomeacao = { grupos: {}, campos: {}, macros: {}, views_caso_uso: {} };
  if (idioma === 'pt-br' || !irmaos.length) return r;
  const suf = ` (${SUFIXO_NOME[idioma]})`;
  const em = (f: (b: Blueprint) => string[]) => new Set(irmaos.flatMap(f));
  if (bp.marca && irmaos.some((b) => b.marca?.nome === bp.marca!.nome)) r.marca = bp.marca.nome + suf;
  const marcar = (dest: Record<string, string>, nomes: string[], outros: Set<string>) => {
    for (const n of nomes) if (outros.has(n)) dest[n] = n + suf;
  };
  marcar(r.grupos, bp.grupos.map((g) => g.nome), em((b) => b.grupos.map((g) => g.nome)));
  marcar(r.campos, bp.campos_ticket.map((f) => f.nome), em((b) => b.campos_ticket.map((f) => f.nome)));
  marcar(r.macros, bp.macros.map((m) => m.nome), em((b) => b.macros.map((m) => m.nome)));
  marcar(r.views_caso_uso, bp.views_caso_uso.map((v) => v.nome), em((b) => b.views_caso_uso.map((v) => v.nome)));
  return r;
}

/** Aplica a renomeação no blueprint (inclusive nas referências de grupo das macros). Devolve uma CÓPIA. */
export function aplicarRenomeacao(bp: Blueprint, r: Renomeacao | null | undefined): Blueprint {
  const b: Blueprint = JSON.parse(JSON.stringify(bp));
  if (!r) return b;
  const g = (n: string | null | undefined) => (n && r.grupos[n]) || n;
  if (r.marca && b.marca) { b.marca.nome = r.marca; b.cliente = r.marca; }
  b.grupos = b.grupos.map((x) => ({ ...x, nome: g(x.nome)! }));
  b.campos_ticket = b.campos_ticket.map((f) => ({ ...f, nome: r.campos[f.nome] || f.nome }));
  b.macros = b.macros.map((m) => ({
    ...m, nome: r.macros[m.nome] || m.nome, grupo_destino: g(m.grupo_destino) ?? null, grupo_visualizador: g(m.grupo_visualizador) ?? null,
  }));
  b.views_caso_uso = (b.views_caso_uso || []).map((v) => ({ ...v, nome: r.views_caso_uso[v.nome] || v.nome }));
  return b;
}

export const totalRenomeados = (r: Renomeacao) =>
  (r.marca ? 1 : 0) + Object.keys(r.grupos).length + Object.keys(r.campos).length
  + Object.keys(r.macros).length + Object.keys(r.views_caso_uso).length;

/** Agrupa as demos válidas por segmento (id), com os idiomas disponíveis. */
export function porSegmento(demos: DemoBiblioteca[]) {
  const m = new Map<string, { id: string; emoji: string; tipo: TipoDemo; segmento: PorIdioma; dor_principal: PorIdioma; cena_principal: PorIdioma; idiomas: DemoBiblioteca[] }>();
  for (const d of demos) {
    const x = m.get(d.id) ?? { id: d.id, emoji: d.emoji, tipo: d.tipo, segmento: d.segmento, dor_principal: d.dor_principal, cena_principal: d.cena_principal, idiomas: [] };
    x.idiomas.push(d);
    m.set(d.id, x);
  }
  return Array.from(m.values()).sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
}

/**
 * Código da demo escolhido por quem executa (a biblioteca só SUGERE 101..118).
 * Troca o número do identificador (o emoji fica), o número do subdomínio da
 * marca (zddemo<código><nnn>) e, se o código for diferente do sugerido, o
 * tag_prefix (varejo_pt -> varejo201_pt), para duas cópias da mesma demo no
 * mesmo ambiente não dividirem tags nem campos. Devolve uma CÓPIA.
 */
export function aplicarCodigo(bp: Blueprint, idSugerido: string, codigo: number): Blueprint {
  const b: Blueprint = JSON.parse(JSON.stringify(bp));
  const novo = String(codigo);
  if (novo === String(parseInt(idSugerido, 10))) return b;
  const emoji = b.identificador.startsWith(idSugerido) ? b.identificador.slice(idSugerido.length) : b.identificador.replace(/^\d+/, '');
  b.identificador = `${novo}${emoji}`;
  if (b.marca?.subdominio) {
    const antigo = `zddemo${idSugerido}`;
    b.marca.subdominio = b.marca.subdominio.startsWith(antigo)
      ? `zddemo${novo}${b.marca.subdominio.slice(antigo.length)}`
      : b.marca.subdominio;
  }
  const m = /^(.*?)(_(?:pt|en|es))$/.exec(b.tag_prefix);
  b.tag_prefix = m ? `${m[1]}${novo}${m[2]}` : `${b.tag_prefix}${novo}`;
  return b;
}
