'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FileSpreadsheet, Server, Activity, ListChecks, Bot, Sparkles, Loader2, Plus, Pencil,
  Trash2, Copy, Check, Play, Square, Undo2, ExternalLink, AlertTriangle, Users, Lock, Library, Upload, GraduationCap, ChevronDown, X,
} from 'lucide-react';
import { lerXlsx } from '@/lib/zdcfg/xlsx';
import { planilhaParaBlueprint } from '@/lib/zdcfg/planilha';
import { aplicarSelecao, secoesStatus, type EscolhaItens, type Secao } from '@/lib/zdcfg/selecao';
import { TEMA_POR_IDIOMA, baseDe, type Origem } from '@/lib/zdcfg/plano';
import { abasFaltando } from '@/lib/zdcfg/biblioteca';
import { executar, rollback } from '@/lib/zdcfg/executor';
import type { Blueprint } from '@/lib/zdcfg/blueprint';
import type { Criado } from '@/lib/zdcfg/passos';
import {
  type Env, EnvPicker, btnDanger, btnGhost, btnPrimary, card, cardHead, detail, h2, iconBox, input, label, muted, pill, sub,
} from './ui';
import ExcluirDemo from './ExcluirDemo';
import BibliotecaDemos from './BibliotecaDemos';
import GuiaOAuth from './GuiaOAuth';

/** sha256 do arquivo enviado (para o registro da origem). */
async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  try {
    const h = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return ''; }
}

/** Tutorial da lateral: chave i18n (zdcfg.tutorial.*) e texto padrão em português. */
const TUTORIAL: [string, string][] = [
  ['origem', 'Escolha a origem: uma demo padrão da biblioteca ou a sua planilha personalizada gerada via skill do Claude aktienow-zd-demo-cfg.'],
  ['card', 'Na biblioteca, clique no card do segmento. A prévia mostra o que será criado, e a lateral mostra os passos manuais, o Copilot e os AI Agents.'],
  ['config', 'Na caixa "Configuração da demo", escolha o idioma e confira o código. O código vai na frente de todos os nomes; use um que ainda não exista no ambiente. Depois clique em "Seguir para seleção do ambiente".'],
  ['ambiente', 'Escolha o ambiente Zendesk, ou cadastre um novo com a configuração do OAuth.'],
  ['selecao', 'Marque o que provisionar. Tudo vem marcado; desmarque o que não quiser.'],
  ['simular', 'Rode primeiro a simulação (com "Executar de verdade" desmarcado) e leia o progresso. Avisos de demo já existente e de idioma do Help Center aparecem ali.'],
  ['executar', 'Marque "Executar de verdade" e clique em Provisionar. Se pedir, ative o Help Center da marca e clique em continuar.'],
  ['depois', 'No fim, siga os passos manuais e copie o Copilot e os AI Agents da lateral. Para remover a demo, use a aba "Excluir demo" com o mesmo código.'],
];

/** Decisão pedida no meio da execução (coexistência ou idioma do Help Center). */
type Decisao = {
  tipo: 'coexistencia' | 'locale';
  linhas: string[];
  url?: string;
  resolver: (v: string) => void;
};

/* -------------------------------------------------------------------------- */
/*  Tipos                                                                     */
/* -------------------------------------------------------------------------- */


type Resumo = {
  cliente: string;
  identificador: string;
  idioma: string;
  grupos: number; campos: number; condicionais: number; views: number; viewsCasoUso: number;
  gatilhos: number; macros: number; secoes: number; artigos: number;
  marca?: string | null;
  lembretes: { titulo: string; detalhe: string }[];
  copilots: { titulo: string; quando_utilizar?: string; corpo: string }[];
  ai_agents: { nome: string; descricao?: string; prompt: string }[];
  secoes_disp: Secao[];
};

type EnvForm = {
  id?: string;
  nome: string;
  subdomain: string;
  auth: 'token' | 'oauth';
  email: string;
  token: string;
  client_id: string;
  client_secret: string;
  compartilhado: boolean;
};

const EMPTY_FORM: EnvForm = {
  nome: '', subdomain: '', auth: 'oauth', email: '', token: '',
  client_id: '', client_secret: '', compartilhado: false,
};



/* -------------------------------------------------------------------------- */

export default function ZdAutoConfigClient({ email }: { email?: string | null }) {
  const { t } = useTranslation();
  const [fatal, setFatal] = useState<string | null>(null);
  const [aba, setAba] = useState<'provisionar' | 'excluir'>('provisionar');

  const jsonOuErro = async (r: Response) => {
    const j = await r.json().catch(() => null);
    if (!r.ok || (j && j.ok === false)) throw new Error((j && (j.erro || j.detail)) || `HTTP ${r.status}`);
    return j;
  };

  // ---------------------------------------------------------------- ambientes
  const [envs, setEnvs] = useState<Env[]>([]);
  const [envId, setEnvId] = useState('');
  const [form, setForm] = useState<EnvForm | null>(null);
  const [envMsg, setEnvMsg] = useState<string | null>(null);
  const [savingEnv, setSavingEnv] = useState(false);

  const loadEnvs = useCallback(async () => {
    try {
      const j = await jsonOuErro(await fetch('/api/zd-auto-config/envs', { cache: 'no-store' }));
      if (!j.configurado) {
        setFatal(t('zdcfg.notConfigured', 'O ZD Auto Config não está configurado neste ambiente (falta a ZDCFG_FERNET_KEY no servidor).'));
        return;
      }
      setEnvs(j.envs || []);
    } catch (e: any) {
      setFatal(`${t('zdcfg.serviceDown', 'Não foi possível carregar os ambientes.')} (${e?.message || e})`);
    }
  }, [t]);

  useEffect(() => { loadEnvs(); }, [loadEnvs]);

  const envSel = envs.find((e) => e.id === envId) || null;
  const meus = envs.filter((e) => e.dono && e.dono.toLowerCase() === (email || '').toLowerCase());
  const compart = envs.filter((e) => e.compartilhado && !meus.includes(e));
  const semDono = envs.filter((e) => !meus.includes(e) && !compart.includes(e));

  const openNew = () => { setForm({ ...EMPTY_FORM }); setEnvMsg(null); };
  const openEdit = () => {
    if (!envSel) return;
    setForm({
      id: envSel.id, nome: envSel.nome, subdomain: envSel.subdomain, auth: envSel.auth,
      email: envSel.email || '', token: '', client_id: envSel.client_id || '', client_secret: '',
      compartilhado: envSel.compartilhado,
    });
    setEnvMsg(null);
  };

  const saveEnv = async () => {
    if (!form) return;
    setSavingEnv(true); setEnvMsg(null);
    try {
      const j = await jsonOuErro(await fetch(form.id ? `/api/zd-auto-config/envs/${form.id}` : '/api/zd-auto-config/envs', {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      }));
      setForm(null);
      await loadEnvs();
      setEnvId(j.id);
    } catch (e: any) {
      setEnvMsg(String(e?.message || e));
    } finally {
      setSavingEnv(false);
    }
  };

  const deleteEnv = async () => {
    if (!envSel) return;
    if (!confirm(t('zdcfg.confirmDeleteEnv', 'Excluir o ambiente "{{nome}}"?', { nome: envSel.nome }))) return;
    try {
      await jsonOuErro(await fetch(`/api/zd-auto-config/envs/${envSel.id}`, { method: 'DELETE' }));
    } catch (e: any) { alert(e?.message || e); return; }
    setEnvId('');
    loadEnvs();
  };

  // ---------------------------------------------------------------- planilha (lida no navegador)
  const [file, setFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [bp, setBp] = useState<Blueprint | null>(null);
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [secoes, setSecoes] = useState<Record<string, boolean>>({});
  const [itensSel, setItensSel] = useState<EscolhaItens>({});
  const [analyzeErr, setAnalyzeErr] = useState<string | null>(null);
  const [fonte, setFonte] = useState<'biblioteca' | 'upload'>('biblioteca');
  const [origem, setOrigem] = useState<Origem | null>(null);
  /** Demo da biblioteca selecionada, antes de "Usar esta demo": já alimenta a lateral. */
  const [previaLateral, setPreviaLateral] = useState<Blueprint | null>(null);
  /** Lugar na lateral onde a biblioteca desenha a caixa de idioma e código. */
  const [slotLateral, setSlotLateral] = useState<HTMLDivElement | null>(null);
  const ambienteRef = useRef<HTMLElement>(null);
  const guiaOAuthRef = useRef<HTMLDivElement>(null);
  const [tutorialAberto, setTutorialAberto] = useState(false);
  const [guiaOAuthAberto, setGuiaOAuthAberto] = useState(false);
  /** Link do formulário de ambiente: abre o "Como usar" já no guia do OAuth. */
  const abrirGuiaOAuth = () => {
    setTutorialAberto(true);
    setGuiaOAuthAberto(true);
    setTimeout(() => guiaOAuthRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
  };
  /** Demo confirmada na lateral: carrega e rola a tela até a escolha do ambiente. */
  const usarDaBiblioteca = (b: Blueprint, o: Origem) => {
    setAnalyzeErr(null);
    carregar(b, o);
    setTimeout(() => ambienteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  /** Mesmo fluxo para as duas origens: a seleção, o dry-run e a execução não mudam. */
  const carregar = (b: Blueprint, o: Origem) => {
    const disp = secoesStatus(b).filter((s) => s.presente);
    setOrigem(o);
    setBp(b);
    setResumo({
      cliente: b.cliente, identificador: b.identificador, idioma: b.idioma,
      grupos: b.grupos.length, campos: b.campos_ticket.length, condicionais: b.condicionais.length,
      views: b.views.length, viewsCasoUso: b.views_caso_uso.length, gatilhos: b.gatilhos_padrao.length, macros: b.macros.length,
      secoes: b.guide_secoes.length, artigos: b.guide_artigos.length, marca: b.marca?.nome ?? null,
      lembretes: b.lembretes, copilots: b.copilots, ai_agents: b.ai_agents, secoes_disp: disp,
    });
    setSecoes(Object.fromEntries(disp.map((s) => [s.key, s.default])));
    setItensSel(Object.fromEntries(disp.filter((s) => s.itens).map((s) => [s.key, s.itens!.map(() => true)])));
  };

  const analyze = async () => {
    if (!file) return;
    setAnalyzing(true); setAnalyzeErr(null);
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('planilha maior que 20 MB');
      const buf = await file.arrayBuffer();
      const abas = lerXlsx(new Uint8Array(buf));
      const falta = abasFaltando(abas);
      if (falta.length) {
        throw new Error(t('zdcfg.missingTabs', 'fora do formato v5: faltam as abas {{abas}}', { abas: falta.join(', ') }));
      }
      carregar(planilhaParaBlueprint(abas), { tipo: 'upload', arquivo: file.name, sha256: await sha256Hex(buf) });
    } catch (e: any) {
      setBp(null); setResumo(null);
      setAnalyzeErr(`${t('zdcfg.invalidSheet', 'Planilha inválida')}: ${e?.message || e}`);
    } finally {
      setAnalyzing(false);
    }
  };

  // ---------------------------------------------------------------- execução (a tela conduz, passo a passo)
  const [apply, setApply] = useState(false);
  const [force, setForce] = useState(false);
  const [running, setRunning] = useState(false);
  const [log, setLog] = useState('');
  const [hcUrl, setHcUrl] = useState<string | null>(null);
  const [decisao, setDecisao] = useState<Decisao | null>(null);
  const decisaoRef = useRef<Decisao | null>(null);
  const perguntar = (d: Omit<Decisao, 'resolver'>) => new Promise<string>((resolve) => {
    const x: Decisao = { ...d, resolver: (v) => { decisaoRef.current = null; setDecisao(null); resolve(v); } };
    decisaoRef.current = x;
    setDecisao(x);
  });
  const [canUndo, setCanUndo] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);
  const cancelRef = useRef(false);
  const hcContinuar = useRef<(() => void) | null>(null);
  const criadosRef = useRef<Criado[]>([]);
  const envDaExecucao = useRef('');

  const addLog = (s: string) => setLog((l) => l + s + '\n');
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [log]);

  // Fechar a aba no meio interrompe a execução: avisa antes.
  useEffect(() => {
    if (!running) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [running]);

  const chamarRollback = (alvo: string) => async (itens: Criado[]) => jsonOuErro(await fetch('/api/zd-auto-config/rollback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ envId: alvo, itens }),
  }));

  const run = async () => {
    if (!bp || !envSel) return;
    if (apply && !confirm(t('zdcfg.confirmApply', 'Executar DE VERDADE em {{sub}}.zendesk.com?', { sub: envSel.subdomain }))) return;
    const sel = aplicarSelecao(bp, secoes as any, itensSel);
    const base = baseDe(sel);
    const alvo = envSel.id;
    const aplicar = apply;
    envDaExecucao.current = alvo;
    cancelRef.current = false;
    criadosRef.current = [];
    setRunning(true); setCanUndo(false); setLog(''); setHcUrl(null);
    try {
      const r = await executar({
        bp: sel,
        aplicar,
        forcar: force,
        origem: origem ?? undefined,
        decidirCoexistencia: async (co) => (await perguntar({ tipo: 'coexistencia', linhas: co.linhas })) as 'abortar' | 'faltantes',
        decidirLocale: async (l) => (await perguntar({
          tipo: 'locale', url: l.url,
          linhas: [t('zdcfg.localeInactive', "O idioma '{{idioma}}' não está ativo no Help Center (ativos: {{ativos}}).",
            { idioma: l.idioma, ativos: l.disponiveis.join(', ') || '-' })],
        })) as 'ativar' | 'pular',
        temaArquivo: TEMA_POR_IDIOMA[sel.idioma] ?? 'tema_hc_br.zip',
        log: addLog,
        cancelado: () => cancelRef.current,
        aoCriar: (todos) => { criadosRef.current = todos; },
        aguardarHelpCenter: (url) => new Promise<void>((resolve) => {
          setHcUrl(url);
          hcContinuar.current = () => { hcContinuar.current = null; setHcUrl(null); resolve(); };
          addLog(t('zdcfg.waitingHc', '[aguardando ativação do Help Center] abra a página de ativação, ative e clique em Continuar.'));
          try { window.open(url, '_blank', 'noopener'); } catch { /* bloqueado pelo navegador: há o botão */ }
        }),
        chamar: async (passo, ctx) => {
          const resp = await fetch('/api/zd-auto-config/passo', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ envId: alvo, aplicar, base, passo, ctx }),
          });
          const j = await resp.json().catch(() => null);
          if (!j) throw new Error(`HTTP ${resp.status}`);
          return j;
        },
        chamarRollback: chamarRollback(alvo),
      });
      addLog(`== ${r.status.toUpperCase()} ==`);
      setCanUndo(aplicar && r.status === 'ok' && r.criados.length > 0);
    } catch (e: any) {
      addLog(`FALHA: ${e?.message || e}`);
      setCanUndo(aplicar && criadosRef.current.length > 0);
    } finally {
      setRunning(false);
      setHcUrl(null);
      hcContinuar.current = null;
      decisaoRef.current = null;
      setDecisao(null);
    }
  };

  const resume = () => hcContinuar.current?.();

  const stop = () => {
    if (!confirm(t('zdcfg.confirmStop', 'Interromper a configuração e desfazer o que já foi criado?'))) return;
    addLog(t('zdcfg.stopping', 'Interrompendo... aguardando o rollback do que já foi criado.'));
    cancelRef.current = true;
    hcContinuar.current?.();   // libera a pausa do Help Center, se estiver aguardando
    decisaoRef.current?.resolver(decisaoRef.current.tipo === 'coexistencia' ? 'abortar' : 'pular');
  };

  const undo = async () => {
    if (!confirm(t('zdcfg.confirmUndo', 'Desfazer tudo que foi criado nesta execução?'))) return;
    setCanUndo(false);
    setRunning(true);
    try {
      await rollback(criadosRef.current, chamarRollback(envDaExecucao.current), addLog);
      addLog('== ROLLBACK ==');
      criadosRef.current = [];
    } finally {
      setRunning(false);
    }
  };

  // ---------------------------------------------------------------- copiar
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (key: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key);
      setTimeout(() => setCopied((k) => (k === key ? null : k)), 1200);
    });
  };

  // lateral: a demo carregada ou, antes disso, a selecionada na biblioteca
  const lateral = resumo ?? (fonte === 'biblioteca' && previaLateral
    ? { lembretes: previaLateral.lembretes, copilots: previaLateral.copilots, ai_agents: previaLateral.ai_agents }
    : null);

  // ================================================================ render
  if (fatal) {
    return (
      <div className="max-w-3xl mx-auto py-16">
        <div className={`${card} p-10 flex items-start gap-4`}>
          <AlertTriangle className="w-6 h-6 text-amber-500 shrink-0" />
          <div>
            <h2 className={h2}>ZD Auto Config</h2>
            <p className={`${muted} mt-2`}>{fatal}</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative left-1/2 -translate-x-1/2 w-[min(1600px,calc(100vw-3rem))] space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-700">
      {/* Título */}
      <div className="space-y-2">
        <h1 className="text-brand-dark dark:text-[color:var(--text-main)] font-heading text-page leading-none">
          ZD <span className="text-brand-primary dark:text-[color:var(--primary)]">Auto Config</span>
        </h1>
        <p className="text-slate-500 dark:text-[color:var(--text-muted)] text-label font-medium ">
          {t('zdcfg.subtitle', 'Provisionador de ambientes de demonstração Zendesk')}
        </p>
      </div>

      <div role="tablist" className="flex gap-2">
        {([['provisionar', t('zdcfg.tabProvision', 'Provisionar demo')], ['excluir', t('zdcfg.tabDelete', 'Excluir demo')]] as const).map(([k, txt]) => (
          <button key={k} type="button" role="tab" aria-selected={aba === k} onClick={() => setAba(k)} disabled={running}
            className={aba === k ? btnPrimary : btnGhost}>
            {k === 'excluir' ? <Trash2 className="w-4 h-4" /> : <Play className="w-4 h-4" />} {txt}
          </button>
        ))}
      </div>

      {aba === 'excluir' ? (
        <ExcluirDemo
          envs={envs}
          groups={[
            { label: t('zdcfg.mine', 'Meus'), envs: meus },
            { label: t('zdcfg.shared', 'Compartilhados'), envs: compart },
            { label: t('zdcfg.noOwner', 'Sem dono (legado)'), envs: semDono },
          ]}
          showOwner={(e) => Boolean(e.dono) && !meus.includes(e)}
        />
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-8 items-start">
        <div className="xl:col-span-3 space-y-8">
          {/* 1. Planilha */}
          <section className={card}>
            <div className={cardHead}>
              <div className={iconBox}><FileSpreadsheet className="w-5 h-5" /></div>
              <div>
                <h2 className={h2}>1 · {t('zdcfg.source', 'Origem da configuração')}</h2>
                <p className={sub}>{t('zdcfg.sourceHint', 'Demo padrão da biblioteca ou planilha personalizada (zd_auto_template v5)')}</p>
              </div>
            </div>
            <div className="p-8 space-y-5">
              <div role="tablist" className="flex flex-wrap gap-2">
                {([['biblioteca', t('zdcfg.sourceLibrary', 'Demo padrão da biblioteca'), <Library key="l" className="w-4 h-4" />],
                  ['upload', t('zdcfg.sourceUpload', 'Planilha personalizada'), <Upload key="u" className="w-4 h-4" />]] as const).map(([k, txt, ic]) => (
                  <button key={k} type="button" role="tab" aria-selected={fonte === k} disabled={running}
                    onClick={() => { setFonte(k); setBp(null); setResumo(null); setOrigem(null); setAnalyzeErr(null); setPreviaLateral(null); }}
                    className={fonte === k ? btnPrimary : btnGhost}>{ic} {txt}</button>
                ))}
              </div>

              {fonte === 'biblioteca' && (
                <BibliotecaDemos
                  disabled={running}
                  slotLateral={slotLateral}
                  confirmada={Boolean(resumo && origem?.tipo === 'library')}
                  onPrevia={setPreviaLateral}
                  onUsar={usarDaBiblioteca}
                  onTrocar={() => { setBp(null); setResumo(null); setOrigem(null); }}
                />
              )}

              {fonte === 'upload' && (
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  ref={fileRef}
                  type="file"
                  accept=".xlsx"
                  className="hidden"
                  onChange={(e) => { setFile(e.target.files?.[0] || null); setResumo(null); setBp(null); }}
                />
                <button type="button" className={`${btnGhost} shrink-0`} onClick={() => fileRef.current?.click()}>
                  <FileSpreadsheet className="w-4 h-4" />
                  {t('zdcfg.chooseFile', 'Escolher arquivo')}
                </button>
                <div className={`${input} flex items-center truncate ${file ? '' : '!text-slate-400 dark:!text-[color:var(--text-muted)] !font-normal'}`}>
                  {file ? file.name : t('zdcfg.noFile', 'Nenhuma planilha selecionada')}
                </div>
                <button className={btnGhost} onClick={analyze} disabled={!file || analyzing}>
                  {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                  {t('zdcfg.analyze', 'Analisar')}
                </button>
              </div>
              )}
              {analyzeErr && <p className="text-label font-bold text-red-500">{analyzeErr}</p>}

              {resumo && (
                <>
                  <div className="flex flex-wrap gap-2 items-center">
                    <span className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)] mr-2">{resumo.cliente}</span>
                    {[
                      `id ${resumo.identificador}`, resumo.idioma,
                      `${resumo.grupos} ${t('zdcfg.groups', 'grupos')}`,
                      `${resumo.campos} ${t('zdcfg.fields', 'campos')}`,
                      `${resumo.condicionais} ${t('zdcfg.conditionals', 'condicionais')}`,
                      `${resumo.views} views`,
                      ...(resumo.viewsCasoUso ? [`${resumo.viewsCasoUso} ${t('zdcfg.useCaseViews', 'views de caso de uso')}`] : []),
                      `${resumo.gatilhos} ${t('zdcfg.triggers', 'gatilhos')}`,
                      `${resumo.macros} macros`,
                      `${resumo.secoes} ${t('zdcfg.sections', 'seções')}`,
                      `${resumo.artigos} ${t('zdcfg.articles', 'artigos')}`,
                    ].map((x) => <span key={x} className={pill}>{x}</span>)}
                  </div>
                  {resumo.secoes_disp.length > 0 && (
                    <div>
                      <span className={label}>{t('zdcfg.whatToProvision', 'O que provisionar')}</span>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {resumo.secoes_disp.map((s) => (
                          <div key={s.key} className={s.itens ? 'sm:col-span-2' : ''}>
                            <label className="flex items-center gap-3 text-body text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(secoes[s.key])}
                                onChange={(e) => setSecoes((p) => ({ ...p, [s.key]: e.target.checked }))}
                                className="w-4 h-4 accent-[color:var(--primary)]"
                              />
                              {s.label} <span className={muted}>({s.qtd})</span>
                            </label>
                            {s.itens && secoes[s.key] && (
                              <div className="mt-2 ml-7 space-y-1.5">
                                {s.itens.map((it, i) => {
                                  const k = s.key as keyof EscolhaItens;
                                  return (
                                    <label key={i} className="flex items-center gap-3 text-label text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={itensSel[k]?.[i] !== false}
                                        onChange={(e) => setItensSel((p) => {
                                          const lista = [...(p[k] ?? s.itens!.map(() => true))];
                                          lista[i] = e.target.checked;
                                          return { ...p, [k]: lista };
                                        })}
                                        className="w-4 h-4 accent-[color:var(--primary)]"
                                      />
                                      <span className="truncate">{it.label}</span>
                                      {it.detalhe && <span className={`${muted} truncate`}>{it.detalhe}</span>}
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {/* 2. Ambiente */}
          <section ref={ambienteRef} className={`${card} scroll-mt-6`}>
            <div className={cardHead}>
              <div className={iconBox}><Server className="w-5 h-5" /></div>
              <div>
                <h2 className={h2}>2 · {t('zdcfg.environment', 'Ambiente Zendesk')}</h2>
                <p className={sub}>{t('zdcfg.environmentHint', 'Seus ambientes e os compartilhados com o time')}</p>
              </div>
            </div>
            <div className="p-8 space-y-5">
              <div className="flex flex-col sm:flex-row gap-3">
                <EnvPicker
                  value={envId}
                  onChange={(id) => { setEnvId(id); setForm(null); }}
                  placeholder={t('zdcfg.chooseEnv', '— escolha um ambiente —')}
                  groups={[
                    { label: t('zdcfg.mine', 'Meus'), envs: meus },
                    { label: t('zdcfg.shared', 'Compartilhados'), envs: compart },
                    { label: t('zdcfg.noOwner', 'Sem dono (legado)'), envs: semDono },
                  ]}
                  showOwner={(e) => Boolean(e.dono) && !meus.includes(e)}
                />
                <div className="flex gap-2 shrink-0">
                  <button className={btnGhost} onClick={openNew} title={t('zdcfg.newEnv', 'Novo ambiente')}><Plus className="w-4 h-4" /></button>
                  <button className={btnGhost} onClick={openEdit} disabled={!envSel?.pode_editar} title={t('zdcfg.editEnv', 'Editar')}><Pencil className="w-4 h-4" /></button>
                  <button className={btnGhost} onClick={deleteEnv} disabled={!envSel?.pode_editar} title={t('zdcfg.deleteEnv', 'Excluir')}><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>

              {envSel && !form && (
                <p className={`${muted} flex items-center gap-2`}>
                  {envSel.compartilhado ? <Users className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                  {envSel.subdomain}.zendesk.com · {envSel.auth === 'oauth' ? 'OAuth' : 'API token'}
                  {envSel.dono ? ` · ${t('zdcfg.owner', 'dono')}: ${envSel.dono}` : ''}
                </p>
              )}

              {form && (
                <div className="rounded-3xl border border-slate-200 dark:border-[color:var(--border-main)] p-6 space-y-4">
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <span className={label}>{t('zdcfg.envName', 'Nome')}</span>
                      <input className={input} value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Prod BR" />
                    </div>
                    <div>
                      <span className={label}>{t('zdcfg.subdomain', 'Subdomínio')}</span>
                      <input className={input} value={form.subdomain} onChange={(e) => setForm({ ...form, subdomain: e.target.value })} placeholder="minhaconta" />
                    </div>
                  </div>
                  <div>
                    <span className={label}>{t('zdcfg.authMode', 'Autenticação')}</span>
                    <select className={input} value={form.auth} onChange={(e) => setForm({ ...form, auth: e.target.value as EnvForm['auth'] })}>
                      <option value="oauth">{t('zdcfg.oauth', 'OAuth — Client Credentials (recomendado)')}</option>
                      <option value="token">{t('zdcfg.apiToken', 'Token de API (legado, até 2027)')}</option>
                    </select>
                  </div>
                  {form.auth === 'oauth' && (
                    <button type="button" className="text-label font-bold text-brand-primary dark:text-[color:var(--primary)] underline underline-offset-2"
                      onClick={abrirGuiaOAuth}>
                      {t('zdcfg.oauthGuideLink', 'Como configurar o OAuth no Zendesk')}
                    </button>
                  )}
                  {form.auth === 'oauth' ? (
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <span className={label}>Client ID</span>
                        <input className={input} value={form.client_id} onChange={(e) => setForm({ ...form, client_id: e.target.value })} />
                      </div>
                      <div>
                        <span className={label}>Client Secret</span>
                        <input className={input} type="password" value={form.client_secret} onChange={(e) => setForm({ ...form, client_secret: e.target.value })}
                          placeholder={form.id ? t('zdcfg.keepSecret', 'em branco = manter o atual') : ''} />
                      </div>
                    </div>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <span className={label}>{t('zdcfg.adminEmail', 'E-mail do admin')}</span>
                        <input className={input} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="admin@empresa.com" />
                      </div>
                      <div>
                        <span className={label}>{t('zdcfg.token', 'Token de API')}</span>
                        <input className={input} type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })}
                          placeholder={form.id ? t('zdcfg.keepSecret', 'em branco = manter o atual') : ''} />
                      </div>
                    </div>
                  )}
                  <label className="flex items-center gap-3 text-body text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                    <input type="checkbox" className="w-4 h-4 accent-[color:var(--primary)]" checked={form.compartilhado}
                      onChange={(e) => setForm({ ...form, compartilhado: e.target.checked })} />
                    {t('zdcfg.shareWithTeam', 'Compartilhar com o time (todos os ADMIN e SC poderão usar)')}
                  </label>
                  {envMsg && <p className="text-label font-bold text-red-500">{envMsg}</p>}
                  <div className="flex gap-2">
                    <button className={btnPrimary} onClick={saveEnv} disabled={savingEnv}>
                      {savingEnv && <Loader2 className="w-4 h-4 animate-spin" />}
                      {t('zdcfg.save', 'Salvar')}
                    </button>
                    <button className={btnGhost} onClick={() => setForm(null)}>{t('zdcfg.cancel', 'Cancelar')}</button>
                  </div>
                </div>
              )}

              <div className="space-y-2 pt-2">
                <label className="flex items-center gap-3 text-body text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-[color:var(--primary)]" checked={apply} onChange={(e) => setApply(e.target.checked)} />
                  {t('zdcfg.applyForReal', 'Executar de verdade (desmarcado = simulação)')}
                </label>
                <label className="flex items-center gap-3 text-body text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                  <input type="checkbox" className="w-4 h-4 accent-[color:var(--primary)]" checked={force} onChange={(e) => setForce(e.target.checked)} />
                  {t('zdcfg.force', 'Prosseguir mesmo com colisões')}
                </label>
              </div>

              <div className="flex flex-wrap gap-3">
                <button className={btnPrimary} onClick={run} disabled={!bp || !envSel || running}>
                  {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                  {apply ? t('zdcfg.provision', 'Provisionar') : t('zdcfg.simulate', 'Simular')}
                </button>
                {hcUrl && (
                  <>
                    <a className={btnGhost} href={hcUrl} target="_blank" rel="noopener noreferrer">
                      <ExternalLink className="w-4 h-4" /> {t('zdcfg.openHc', 'Abrir ativação do Help Center')}
                    </a>
                    <button className={btnPrimary} onClick={resume}>{t('zdcfg.hcDone', 'Ativei — continuar')}</button>
                  </>
                )}
              </div>
              {decisao && (
                <div className="rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-5 space-y-3">
                  <p className="text-body font-bold text-amber-700 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    {decisao.tipo === 'coexistencia'
                      ? t('zdcfg.coexistTitle', 'Esta demo já existe em parte neste ambiente')
                      : t('zdcfg.localeTitle', 'Idioma da demo não ativo no Help Center')}
                  </p>
                  <ul className={`${muted} list-disc ml-5`}>{decisao.linhas.map((l, i) => <li key={i}>{l}</li>)}</ul>
                  <div className="flex flex-wrap gap-3">
                    {decisao.tipo === 'coexistencia' ? (
                      <>
                        <button className={btnGhost} onClick={() => decisao.resolver('abortar')}>{t('zdcfg.coexistAbort', 'Abortar')}</button>
                        <button className={btnPrimary} onClick={() => decisao.resolver('faltantes')}>{t('zdcfg.coexistMissing', 'Criar só o que falta')}</button>
                      </>
                    ) : (
                      <>
                        {decisao.url && (
                          <a className={btnGhost} href={decisao.url} target="_blank" rel="noopener noreferrer">
                            <ExternalLink className="w-4 h-4" /> {t('zdcfg.localeOpen', 'Abrir idiomas do Help Center')}
                          </a>
                        )}
                        <button className={btnGhost} onClick={() => decisao.resolver('pular')}>{t('zdcfg.localeSkip', 'Pular o Help Center')}</button>
                        <button className={btnPrimary} onClick={() => decisao.resolver('ativar')}>{t('zdcfg.localeActivate', 'Vou ativar o idioma')}</button>
                      </>
                    )}
                  </div>
                </div>
              )}
              {!bp && <p className={muted}>{t('zdcfg.needSheet', 'Analise uma planilha para liberar a execução.')}</p>}
            </div>
          </section>

          {/* 3. Progresso */}
          <section className={card}>
            <div className={cardHead}>
              <div className={iconBox}><Activity className="w-5 h-5" /></div>
              <div>
                <h2 className={h2}>3 · {t('zdcfg.progress', 'Progresso')}</h2>
                <p className={sub}>{running ? t('zdcfg.running', 'em execução') : t('zdcfg.idle', 'aguardando')}</p>
              </div>
            </div>
            <div className="p-8 space-y-4">
              <pre ref={logRef}
                className="h-80 overflow-auto rounded-2xl bg-slate-950 text-emerald-100/90 border border-slate-800 p-4 text-label leading-relaxed whitespace-pre-wrap font-mono">
                {log || t('zdcfg.noLog', 'Nada executado ainda.')}
              </pre>
              <div className="flex flex-wrap gap-3">
                {running && apply && (
                  <button className={btnDanger} onClick={stop}><Square className="w-4 h-4" /> {t('zdcfg.stop', 'Interromper e desfazer')}</button>
                )}
                {canUndo && !running && (
                  <button className={btnDanger} onClick={undo}><Undo2 className="w-4 h-4" /> {t('zdcfg.undo', 'Desfazer tudo (rollback)')}</button>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Lateral */}
        <aside className="xl:col-span-2 space-y-8">
          {/* caixa "Configuração da demo" (desenhada pela biblioteca ao clicar num card) */}
          <div ref={setSlotLateral} className="empty:hidden" />

          <TutorialAcordeao
            aberto={tutorialAberto}
            onAlternar={setTutorialAberto}
            guiaOAuth={<GuiaOAuth ref={guiaOAuthRef} aberto={guiaOAuthAberto} onAlternar={() => setGuiaOAuthAberto((v) => !v)} />}
          />
          <SideCard icon={<ListChecks className="w-5 h-5" />} title={t('zdcfg.manualSteps', 'Passos manuais')}
            empty={!lateral?.lembretes?.length} emptyText={t('zdcfg.runAnalysis', 'Rode a análise para ver.')}>
            {lateral?.lembretes?.map((l, i) => (
              <Details key={i} title={l.titulo}>
                <div className={`${detail} whitespace-pre-wrap`}>{l.detalhe}</div>
              </Details>
            ))}
          </SideCard>

          <SideCard icon={<Sparkles className="w-5 h-5" />} title="Copilot"
            empty={!lateral?.copilots?.length} emptyText={t('zdcfg.runAnalysis', 'Rode a análise para ver.')}>
            {lateral?.copilots?.map((c, i) => {
              const proc = `${c.quando_utilizar ? `${t('zdcfg.whenToUse', 'Quando utilizar')}\n${c.quando_utilizar}\n\n` : ''}${c.corpo}`;
              return (
                <Details key={i} title={c.titulo}>
                  <CopyField label={t('zdcfg.procedureName', 'Nome do procedimento')} value={c.titulo}
                    active={copied === `cpn${i}`} onCopy={() => copy(`cpn${i}`, c.titulo)} copyLabel={t('zdcfg.copyName', 'Copiar nome')} />
                  <CopyField label={t('zdcfg.procedure', 'Procedimento')} value={proc} multiline
                    active={copied === `cpp${i}`} onCopy={() => copy(`cpp${i}`, proc)} copyLabel={t('zdcfg.copyProcedure', 'Copiar procedure')} />
                </Details>
              );
            })}
          </SideCard>

          <SideCard icon={<Bot className="w-5 h-5" />} title="AI Agents"
            empty={!lateral?.ai_agents?.length} emptyText={t('zdcfg.runAnalysis', 'Rode a análise para ver.')}>
            {lateral?.ai_agents?.map((a, i) => (
              <Details key={i} title={a.nome}>
                <CopyField label={t('zdcfg.procedureName', 'Nome do procedimento')} value={a.nome}
                  active={copied === `ain${i}`} onCopy={() => copy(`ain${i}`, a.nome)} copyLabel={t('zdcfg.copyName', 'Copiar nome')} />
                <CopyField label={t('zdcfg.promptLabel', 'Prompt')} value={a.prompt} multiline
                  active={copied === `aip${i}`} onCopy={() => copy(`aip${i}`, a.prompt)} copyLabel={t('zdcfg.copyPrompt', 'Copiar prompt')} />
              </Details>
            ))}
          </SideCard>
        </aside>
      </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */

function SideCard({ icon, title, empty, emptyText, children }: {
  icon: React.ReactNode; title: string; empty: boolean; emptyText: string; children?: React.ReactNode;
}) {
  return (
    <section className={card}>
      <div className={cardHead}>
        <div className={iconBox}>{icon}</div>
        <h2 className={h2}>{title}</h2>
      </div>
      <div className="p-6 space-y-2">
        {empty ? <p className={muted}>{emptyText}</p> : children}
      </div>
    </section>
  );
}

/** Chave do navegador que lembra que o balão "Primeira vez...?" foi fechado. */
const DICA_FECHADA = 'zdcfg.tutorialDicaFechada';

/** "Como usar": acordeão fechado por padrão, com um balão fechável que convida a abrir. */
function TutorialAcordeao({ aberto, onAlternar: setAberto, guiaOAuth }: {
  aberto: boolean;
  onAlternar: (v: boolean | ((x: boolean) => boolean)) => void;
  /** Acordeão interno do passo 4 (configuração do OAuth). */
  guiaOAuth: React.ReactNode;
}) {
  const { t } = useTranslation();
  const [dica, setDica] = useState(false);
  useEffect(() => {
    try { setDica(localStorage.getItem(DICA_FECHADA) !== '1'); } catch { setDica(true); }
  }, []);
  const fecharDica = () => {
    setDica(false);
    try { localStorage.setItem(DICA_FECHADA, '1'); } catch { /* sem armazenamento: o balão volta na próxima visita */ }
  };

  return (
    <div>
      {dica && (
        <div role="status" className="relative mb-4 flex items-center gap-2 rounded-2xl brand-bg-primary text-brand-ink pl-4 pr-2 py-2.5 shadow-lg">
          <button type="button" className="flex-1 text-left text-label font-bold underline-offset-2 hover:underline"
            onClick={() => { setAberto(true); fecharDica(); }}>
            {t('zdcfg.tutorialTip', 'Primeira vez usando o Auto Config? Clique aqui')}
          </button>
          <button type="button" onClick={fecharDica} aria-label={t('zdcfg.close', 'Fechar')}
            className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center hover:bg-black/10">
            <X className="w-4 h-4" />
          </button>
          {/* seta apontando para o acordeão */}
          <span aria-hidden className="absolute -bottom-1.5 left-10 w-3 h-3 rotate-45 brand-bg-primary" />
        </div>
      )}
      <section className={card}>
        <button type="button" aria-expanded={aberto} onClick={() => setAberto((v) => !v)}
          className={`${cardHead} w-full text-left ${aberto ? '' : '!border-b-0'}`}>
          <div className={iconBox}><GraduationCap className="w-5 h-5" /></div>
          <h2 className={`${h2} flex-1`}>{t('zdcfg.tutorialTitle', 'Como usar')}</h2>
          <ChevronDown className={`w-5 h-5 text-slate-400 transition-transform ${aberto ? 'rotate-180' : ''}`} />
        </button>
        {aberto && (
          <div className="p-6">
            <ol className="space-y-3">
              {TUTORIAL.map(([k, padrao], n) => (
                <li key={k} className="flex gap-3">
                  <span className="w-6 h-6 shrink-0 rounded-full brand-bg-primary text-brand-ink text-caption font-bold flex items-center justify-center">{n + 1}</span>
                  <div className="flex-1 min-w-0">
                    <span className={detail}>{t(`zdcfg.tutorial.${k}`, padrao)}</span>
                    {k === 'ambiente' && guiaOAuth}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}

function Details({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] bg-slate-50 dark:bg-[color:var(--bg-input-solid)]">
      <summary className="cursor-pointer list-none px-5 py-3.5 text-body font-bold text-brand-dark dark:text-[color:var(--text-main)] flex items-center gap-2">
        <span className="text-brand-primary transition-transform group-open:rotate-90">▸</span>
        {title}
      </summary>
      <div className="px-5 pb-5 text-body leading-relaxed">{children}</div>
    </details>
  );
}

function CopyField({ label: text, value, multiline, active, onCopy, copyLabel }: {
  label: string; value: string; multiline?: boolean; active: boolean; onCopy: () => void; copyLabel: string;
}) {
  return (
    <div className="mt-3 first:mt-0">
      <span className={label}>{text}</span>
      <div className="flex items-start gap-2">
        <div className={`${detail} flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-[color:var(--border-main)] bg-white dark:bg-[color:var(--bg-card)] px-3 py-2 break-words ${multiline ? 'whitespace-pre-wrap max-h-64 overflow-auto' : ''}`}>
          {value}
        </div>
        <button onClick={onCopy} title={copyLabel} aria-label={copyLabel} className={`${btnGhost} shrink-0 !px-3 !py-2`}>
          {active ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );
}
