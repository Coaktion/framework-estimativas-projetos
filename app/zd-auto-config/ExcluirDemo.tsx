'use client';

/**
 * ZD Auto Config — Excluir demo por código. Analisa (só leituras), exige backup
 * (ou recusa explícita) e confirmação forte, e então apaga um item por chamada,
 * com log ao vivo e botão Interromper. Regras em lib/zdcfg/excluir*.ts.
 */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Download, Loader2, Search, Square, Trash2 } from 'lucide-react';
import {
  type ItemExclusao, type PlanoExclusao, type TipoExclusao, ORDEM_EXCLUSAO, filaExclusao, totalItens, validarCodigo,
} from '@/lib/zdcfg/excluir';
import { type ResumoExclusao, analisar, executarExclusao } from '@/lib/zdcfg/excluir-executor';
import {
  type Env, EnvPicker, btnDanger, btnGhost, card, cardHead, h2, iconBox, input, label, muted, pill, sub,
} from './ui';

const MAX_LISTA = 60;

export default function ExcluirDemo({ envs, groups, showOwner }: {
  envs: Env[];
  groups: { label: string; envs: Env[] }[];
  showOwner: (e: Env) => boolean;
}) {
  const { t } = useTranslation();
  const [envId, setEnvId] = useState('');
  const [codigoTxt, setCodigoTxt] = useState('');
  const [analisando, setAnalisando] = useState(false);
  const [plano, setPlano] = useState<PlanoExclusao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [backupFeito, setBackupFeito] = useState(false);
  const [semBackup, setSemBackup] = useState(false);
  const [frase, setFrase] = useState('');
  const [subOk, setSubOk] = useState(false);
  const [executando, setExecutando] = useState(false);
  const [log, setLog] = useState('');
  const [prog, setProg] = useState<{ feitos: number; total: number } | null>(null);
  const [resumo, setResumo] = useState<ResumoExclusao | null>(null);
  const cancelRef = useRef(false);
  const logRef = useRef<HTMLPreElement>(null);

  const env = envs.find((e) => e.id === envId) || null;
  const codigo = validarCodigo(codigoTxt);
  const addLog = (m: string) => setLog((l) => l + m + '\n');
  useEffect(() => { logRef.current?.scrollTo({ top: logRef.current.scrollHeight }); }, [log]);

  // Fechar a aba no meio interrompe a exclusão: avisa antes.
  useEffect(() => {
    if (!executando) return;
    const aviso = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', aviso);
    return () => window.removeEventListener('beforeunload', aviso);
  }, [executando]);

  /** Qualquer mudança de ambiente ou código invalida o plano, o backup e a confirmação. */
  const limparPlano = () => {
    setPlano(null); setErro(null); setBackupFeito(false); setSemBackup(false);
    setFrase(''); setSubOk(false); setResumo(null); setProg(null);
  };

  const post = async (url: string, body: unknown) => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!j) throw new Error(`HTTP ${r.status}`);
    return j;
  };

  const analisarPlano = async () => {
    if (!env || !codigo) return;
    limparPlano();
    setLog('');
    setAnalisando(true);
    try {
      const p = await analisar({
        codigo, subdominio: env.subdomain,
        ler: (leitura, ids) => post('/api/zd-auto-config/excluir/plano', { envId: env.id, codigo, leitura, ids }),
        log: addLog,
      });
      setPlano(p);
    } catch (e: any) {
      setErro(String(e?.message || e));
    } finally {
      setAnalisando(false);
    }
  };

  const baixarBackup = () => {
    if (!plano || !env) return;
    const dados = {
      ambiente: env.subdomain, codigo: plano.codigo, gerado_em: new Date().toISOString(), conectado: plano.conectado,
      objetos: plano.brutos, relacionados: plano.relacionados,
    };
    const blob = new Blob([JSON.stringify(dados, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `backup_excluir_${plano.codigo}_${env.subdomain}_${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setBackupFeito(true);
  };

  const total = plano ? totalItens(plano) : 0;
  const fraseOk = Boolean(plano) && frase.trim().toUpperCase() === `APAGAR ${plano?.codigo}`;
  const podeExcluir = Boolean(env?.pode_excluir_demo) && Boolean(plano) && !plano?.bloqueio && total > 0
    && (backupFeito || semBackup) && fraseOk && subOk && !executando;

  const excluir = async () => {
    if (!plano || !env || !podeExcluir) return;
    if (!confirm(t('zdcfg.delConfirmDialog', 'Excluir {{n}} item(ns) do código {{cod}} em {{sub}}.zendesk.com? Não há desfazer.',
      { n: total, cod: plano.codigo, sub: env.subdomain }))) return;
    cancelRef.current = false;
    setExecutando(true); setResumo(null); setLog('');
    addLog(`EXCLUIR código ${plano.codigo} em ${env.subdomain}.zendesk.com (${total} itens)`);
    try {
      const r = await executarExclusao({
        fila: filaExclusao(plano),
        chamar: (item) => post('/api/zd-auto-config/excluir/passo', { envId: env.id, codigo: plano.codigo, item }),
        log: addLog,
        cancelado: () => cancelRef.current,
        progresso: (feitos, tot) => setProg({ feitos, total: tot }),
      });
      setResumo(r);
    } catch (e: any) {
      addLog(`FALHA: ${e?.message || e}`);
    } finally {
      setExecutando(false);
      setFrase(''); setSubOk(false);
    }
  };

  const interromper = () => {
    if (!confirm(t('zdcfg.delConfirmStop', 'Interromper a exclusão? O que já foi apagado não volta.'))) return;
    cancelRef.current = true;
    addLog(t('zdcfg.delStopping', 'Interrompendo depois do item atual...'));
  };

  const rotuloTipo = (tp: TipoExclusao) => t(`zdcfg.delTypes.${tp}`, ROTULO_PADRAO[tp]);

  return (
    <div className="grid grid-cols-1 xl:grid-cols-5 gap-8 items-start">
      <div className="xl:col-span-3 space-y-8">
        {/* 1. Ambiente + código */}
        <section className={card}>
          <div className={cardHead}>
            <div className={iconBox}><Search className="w-5 h-5" /></div>
            <div>
              <h2 className={h2}>1 · {t('zdcfg.delTitle', 'Excluir demo por código')}</h2>
              <p className={sub}>{t('zdcfg.delHint', 'Remove do ambiente tudo o que o provisionamento criou para a demo cujo nome começa com o código.')}</p>
            </div>
          </div>
          <div className="p-8 space-y-5">
            <div>
              <span className={label}>{t('zdcfg.environment', 'Ambiente Zendesk')}</span>
              <EnvPicker value={envId} onChange={(id) => { setEnvId(id); limparPlano(); }}
                placeholder={t('zdcfg.chooseEnv', '— escolha um ambiente —')} groups={groups} showOwner={showOwner} />
            </div>
            {env && !env.pode_excluir_demo && (
              <p className="text-label font-bold text-amber-600 dark:text-amber-400">
                {t('zdcfg.delOnlyOwner', 'Só o dono deste ambiente ({{dono}}) ou um ADMIN pode excluir demos nele. Peça ao dono ou use um ambiente seu.',
                  { dono: env.dono || '—' })}
              </p>
            )}
            <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="sm:w-48">
                <span className={label}>{t('zdcfg.delCode', 'Código da demo')}</span>
                <input className={input} inputMode="numeric" maxLength={4} value={codigoTxt} placeholder="71"
                  onChange={(e) => { setCodigoTxt(e.target.value.replace(/\D/g, '')); limparPlano(); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') analisarPlano(); }} />
              </div>
              <button className={btnGhost} onClick={analisarPlano} disabled={!env || !codigo || analisando || executando}>
                {analisando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                {t('zdcfg.analyze', 'Analisar')}
              </button>
            </div>
            {codigoTxt && !codigo && (
              <p className="text-label font-bold text-red-500">{t('zdcfg.delInvalidCode', 'Código inválido: use de 1 a 4 dígitos, diferente de 0.')}</p>
            )}
            {erro && <p className="text-label font-bold text-red-500">{erro}</p>}
          </div>
        </section>

        {/* 2. Plano */}
        {plano && env && (
          <section className={card}>
            <div className={cardHead}>
              <div className={iconBox}><AlertTriangle className="w-5 h-5" /></div>
              <div>
                <h2 className={h2}>2 · {t('zdcfg.delPlan', 'O que será excluído')}</h2>
                <p className={sub}>
                  {t('zdcfg.delPlanSub', 'Código {{cod}} em {{sub}}.zendesk.com', { cod: plano.codigo, sub: env.subdomain })}
                  {plano.conectado ? ` · ${plano.conectado}` : ''}
                </p>
              </div>
            </div>
            <div className="p-8 space-y-6">
              {plano.bloqueio ? (
                <p className="text-body font-bold text-red-600 dark:text-red-400">{plano.bloqueio}</p>
              ) : total === 0 ? (
                <p className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">
                  {t('zdcfg.delNothing', 'Nada encontrado com o código {{cod}} em {{sub}}.', { cod: plano.codigo, sub: env.subdomain })}
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {ORDEM_EXCLUSAO.filter((tp) => plano.itens[tp].length).map((tp) => (
                      <span key={tp} className={pill}>{plano.itens[tp].length} · {rotuloTipo(tp)}</span>
                    ))}
                  </div>
                  <div className="space-y-4">
                    {ORDEM_EXCLUSAO.filter((tp) => plano.itens[tp].length).map((tp) => (
                      <Bloco key={tp} titulo={`${rotuloTipo(tp)} (${plano.itens[tp].length})`} itens={plano.itens[tp]}
                        inativo={t('zdcfg.delInactive', 'inativo')} mais={(n) => t('zdcfg.delMore', '... e mais {{n}}', { n })} />
                    ))}
                  </div>

                  {plano.relacionados.length > 0 && (
                    <div className="rounded-2xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-5 space-y-2">
                      <p className="text-body font-bold text-amber-700 dark:text-amber-300">
                        {t('zdcfg.delRelated', 'Relacionados: NÃO serão apagados e vão ficar apontando para algo que deixa de existir. Revise depois.')}
                      </p>
                      <ul className={`${muted} space-y-1`}>
                        {plano.relacionados.map((r) => (
                          <li key={`${r.tipo}${r.id}`}>
                            {r.tipo === 'trigger' ? t('zdcfg.delRelTrigger', 'Gatilho') : 'View'} “{r.nome}” (id {r.id}) — {r.motivo}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <ul className="space-y-2 text-label text-slate-600 dark:text-[color:var(--text-muted)] list-disc pl-5">
                    {plano.itens.brand.length > 0 && (
                      <li className="font-bold text-red-600 dark:text-red-400">
                        {t('zdcfg.delWarnBrand', 'A marca será excluída junto com o Help Center e todos os artigos dela.')}
                      </li>
                    )}
                    <li className="font-bold text-red-600 dark:text-red-400">{t('zdcfg.delWarnPermanent', 'A exclusão é permanente. Não há desfazer.')}</li>
                    {plano.avisos.map((a, i) => <li key={i}>{a}</li>)}
                    <li>{t('zdcfg.delWarnManual', 'Canais de mensagens/WhatsApp, casos de uso do AI Agents e procedimentos do Copilot ligados à marca não são apagados: revise manualmente.')}</li>
                    <li>{t('zdcfg.delWarnViews', 'Views padrão sem vínculo com a marca ou os grupos da demo não são identificáveis pelo código e ficam no ambiente.')}</li>
                  </ul>
                </>
              )}
            </div>
          </section>
        )}

        {/* 3. Backup + confirmação */}
        {plano && env && !plano.bloqueio && total > 0 && (
          <section className={card}>
            <div className={cardHead}>
              <div className={iconBox}><Trash2 className="w-5 h-5" /></div>
              <div>
                <h2 className={h2}>3 · {t('zdcfg.delConfirmTitle', 'Backup e confirmação')}</h2>
                <p className={sub}>{t('zdcfg.delConfirmSub', 'Nada é apagado sem backup (ou recusa explícita) e a frase de confirmação.')}</p>
              </div>
            </div>
            <div className="p-8 space-y-5">
              <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
                <button className={btnGhost} onClick={baixarBackup}>
                  <Download className="w-4 h-4" /> {t('zdcfg.delBackup', 'Baixar backup (JSON)')}
                </button>
                {backupFeito && <span className={`${muted} font-bold`}>{t('zdcfg.delBackupDone', 'Backup baixado.')}</span>}
              </div>
              <label className="flex items-center gap-3 text-body text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[color:var(--primary)]" checked={semBackup}
                  onChange={(e) => setSemBackup(e.target.checked)} />
                {t('zdcfg.delNoBackup', 'Não quero backup')}
              </label>
              <div>
                <span className={label}>
                  {t('zdcfg.delTypePhrase', 'Digite {{frase}} para confirmar', { frase: `APAGAR ${plano.codigo}` })}
                </span>
                <input className={input} value={frase} onChange={(e) => setFrase(e.target.value)} placeholder={`APAGAR ${plano.codigo}`} />
              </div>
              <label className="flex items-center gap-3 text-body text-brand-dark dark:text-[color:var(--text-main)] cursor-pointer">
                <input type="checkbox" className="w-4 h-4 accent-[color:var(--primary)]" checked={subOk}
                  onChange={(e) => setSubOk(e.target.checked)} />
                {t('zdcfg.delConfirmSubdomain', 'Confirmo que o ambiente é {{sub}}.zendesk.com', { sub: env.subdomain })}
              </label>
              <button className={btnDanger} onClick={excluir} disabled={!podeExcluir}
                title={!env.pode_excluir_demo ? t('zdcfg.delOnlyOwnerShort', 'Só o dono do ambiente ou um ADMIN') : undefined}>
                {executando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {t('zdcfg.delButton', 'Excluir {{n}} item(ns)', { n: total })}
              </button>
            </div>
          </section>
        )}
      </div>

      {/* Lateral: progresso */}
      <aside className="xl:col-span-2 space-y-8">
        <section className={card}>
          <div className={cardHead}>
            <div className={iconBox}><Trash2 className="w-5 h-5" /></div>
            <div>
              <h2 className={h2}>{t('zdcfg.progress', 'Progresso')}</h2>
              <p className={sub}>{executando ? t('zdcfg.running', 'em execução') : t('zdcfg.idle', 'aguardando')}</p>
            </div>
          </div>
          <div className="p-8 space-y-4">
            {prog && prog.total > 0 && (
              <div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-[color:var(--bg-input-solid)] overflow-hidden">
                  <div className="h-full brand-bg-primary transition-all" style={{ width: `${Math.round((prog.feitos / prog.total) * 100)}%` }} />
                </div>
                <p className={`${muted} mt-2`}>{prog.feitos} / {prog.total}</p>
              </div>
            )}
            <pre ref={logRef}
              className="h-96 overflow-auto rounded-2xl bg-slate-950 text-emerald-100/90 border border-slate-800 p-4 text-label leading-relaxed whitespace-pre-wrap font-mono">
              {log || t('zdcfg.noLog', 'Nada executado ainda.')}
            </pre>
            {executando && (
              <button className={btnDanger} onClick={interromper}><Square className="w-4 h-4" /> {t('zdcfg.delStop', 'Interromper')}</button>
            )}
            {resumo && (
              <div className="space-y-2">
                <p className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">
                  {t('zdcfg.delSummary', '{{ok}} apagado(s), {{falhas}} falha(s)', {
                    ok: resumo.apagados.length + resumo.jaNaoExistiam.length, falhas: resumo.falhas.length,
                  })}
                  {resumo.mantidos.length ? ` · ${t('zdcfg.delKept', '{{n}} mantido(s)', { n: resumo.mantidos.length })}` : ''}
                  {resumo.interrompido ? ` · ${t('zdcfg.delInterrupted', 'interrompido')}` : ''}
                </p>
                {resumo.falhas.length > 0 && (
                  <ul className="text-label text-red-600 dark:text-red-400 space-y-1">
                    {resumo.falhas.map((f, i) => <li key={i}>{f.erro}</li>)}
                  </ul>
                )}
              </div>
            )}
            {!resumo && plano && total > 0 && !executando && (
              <p className={muted}>{t('zdcfg.delReady', 'Revise o plano, baixe o backup e confirme para excluir.')}</p>
            )}
          </div>
        </section>
      </aside>
    </div>
  );
}

const ROTULO_PADRAO: Record<TipoExclusao, string> = {
  trigger: 'Gatilhos',
  trigger_category: 'Categorias de gatilho (só se ficarem vazias)',
  macro: 'Macros',
  view: 'Views',
  ticket_form: 'Formulários (com as condicionais)',
  ticket_field: 'Campos de ticket',
  group_sla: 'Group SLAs',
  schedule: 'Programações de horário (com os feriados)',
  group: 'Grupos (com os vínculos de agentes)',
  brand: 'Marca (com o Help Center, artigos e tema)',
};

function Bloco({ titulo, itens, inativo, mais }: {
  titulo: string; itens: ItemExclusao[]; inativo: string; mais: (n: number) => string;
}) {
  return (
    <div>
      <p className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">{titulo}</p>
      <ul className={`${muted} mt-1 space-y-0.5 pl-4`}>
        {itens.slice(0, MAX_LISTA).map((x) => (
          <li key={`${x.tipo}${x.id}`} className="truncate">
            {x.nome}
            {x.inativo ? <span className="ml-2 text-amber-600 dark:text-amber-400">[{inativo}]</span> : null}
            {x.detalhe ? <span className="ml-2 text-slate-400">· {x.detalhe}</span> : null}
          </li>
        ))}
        {itens.length > MAX_LISTA && <li>{mais(itens.length - MAX_LISTA)}</li>}
      </ul>
    </div>
  );
}
