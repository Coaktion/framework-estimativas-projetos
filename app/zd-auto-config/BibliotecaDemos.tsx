'use client';

/**
 * Origem A: demo padrão da biblioteca (library/ + manifest.json). Grade de
 * segmentos, busca nos três idiomas e prévia lida da PRÓPRIA planilha (não do
 * manifest). Idioma e código da demo ficam numa caixa na lateral da tela
 * (portal em `slotLateral`), com o botão que segue para a escolha do ambiente.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, ArrowDown, CheckCircle2, Download, Loader2, Search, Settings2 } from 'lucide-react';
import {
  type DemoBiblioteca, type EstadoBiblioteca, type IdiomaDemo, type TipoDemo, IDIOMAS, aplicarCodigo, aplicarRenomeacao, porSegmento,
} from '@/lib/zdcfg/biblioteca';
import { validarCodigo } from '@/lib/zdcfg/excluir';
import type { Blueprint } from '@/lib/zdcfg/blueprint';
import type { Origem } from '@/lib/zdcfg/plano';
import { planilhaParaBlueprint } from '@/lib/zdcfg/planilha';
import { lerXlsx } from '@/lib/zdcfg/xlsx';
import { btnGhost, btnPrimary, card, cardHead, h2, iconBox, input, label, muted, pill, sub } from './ui';

const IDIOMA_UI: Record<string, IdiomaDemo> = { pt: 'pt-br', en: 'en-us', es: 'es' };
const ACENTOS = new RegExp('[\\u0300-\\u036f]', 'g');
const semAcento = (s: string) => s.normalize('NFD').replace(ACENTOS, '').toLowerCase();
const soDigitos = (s: string) => s.replace(new RegExp('[^0-9]', 'g'), '').slice(0, 4);
const urlArquivo = (d: DemoBiblioteca) => `/api/zd-auto-config/biblioteca/arquivo?id=${encodeURIComponent(d.id)}&idioma=${encodeURIComponent(d.idioma)}`;
const FONTE_EMOJI = { fontFamily: '"Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif' };

export default function BibliotecaDemos({ onUsar, onPrevia, onTrocar, confirmada, slotLateral, disabled }: {
  /** "Seguir para seleção do ambiente": carrega a demo no fluxo atual. */
  onUsar: (bp: Blueprint, origem: Origem) => void;
  /** Prévia da demo selecionada (ou null), para a lateral mostrar Copilot, AI Agents e passos manuais. */
  onPrevia?: (bp: Blueprint | null) => void;
  /** Volta para a escolha da demo depois de confirmada. */
  onTrocar: () => void;
  /** A demo já foi carregada (a grade some; a caixa da lateral mostra o resumo). */
  confirmada: boolean;
  /** Onde a caixa de idioma e código é desenhada (lateral da tela). */
  slotLateral: HTMLElement | null;
  disabled?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const ui: IdiomaDemo = IDIOMA_UI[(i18n.language || 'pt').slice(0, 2)] ?? 'pt-br';
  const [est, setEst] = useState<EstadoBiblioteca | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [filtroTipo, setFiltroTipo] = useState<'todas' | TipoDemo>('todas');
  const [segId, setSegId] = useState<string | null>(null);
  const [idioma, setIdioma] = useState<IdiomaDemo | null>(null);
  const [codigo, setCodigo] = useState('');
  const [previa, setPrevia] = useState<Blueprint | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [erroPrevia, setErroPrevia] = useState<string | null>(null);
  const cache = useRef(new Map<string, Blueprint>()); // por sha256

  useEffect(() => {
    fetch('/api/zd-auto-config/biblioteca')
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.ok) throw new Error(j?.erro || `HTTP ${r.status}`);
        setEst(j);
      })
      .catch((e) => setErro(String(e?.message || e)));
  }, []);

  const segmentos = useMemo(() => porSegmento(est?.demos ?? []), [est]);
  const visiveis = useMemo(() => {
    const q = semAcento(busca.trim());
    const doTipo = filtroTipo === 'todas' ? segmentos : segmentos.filter((s) => s.tipo === filtroTipo);
    if (!q) return doTipo;
    return doTipo.filter((s) => IDIOMAS.some((l) => semAcento(s.segmento[l] || '').includes(q)) || s.id.includes(q));
  }, [segmentos, busca, filtroTipo]);
  const seg = segmentos.find((s) => s.id === segId) ?? null;
  const demo = seg && idioma ? seg.idiomas.find((d) => d.idioma === idioma) ?? null : null;

  const escolherSegmento = (id: string) => {
    const s = segmentos.find((x) => x.id === id);
    setSegId(id);
    setCodigo(id);
    setPrevia(null);
    // começa pelo idioma da interface, se houver planilha válida nele
    const prefer = s?.idiomas.find((d) => d.idioma === ui) ?? s?.idiomas[0];
    setIdioma(prefer?.idioma ?? null);
  };

  useEffect(() => {
    if (!demo) { setPrevia(null); return; }
    const emCache = cache.current.get(demo.sha256);
    if (emCache) { setPrevia(emCache); return; }
    let vivo = true;
    setCarregando(true); setErroPrevia(null); setPrevia(null);
    fetch(urlArquivo(demo))
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const bp = aplicarRenomeacao(planilhaParaBlueprint(lerXlsx(new Uint8Array(await r.arrayBuffer()))), demo.renomear);
        cache.current.set(demo.sha256, bp);
        if (vivo) setPrevia(bp);
      })
      .catch((e) => { if (vivo) setErroPrevia(String(e?.message || e)); })
      .finally(() => { if (vivo) setCarregando(false); });
    return () => { vivo = false; };
  }, [demo]);

  const codigoOk = validarCodigo(codigo);
  const final = useMemo(
    () => (previa && seg && codigoOk ? aplicarCodigo(previa, seg.id, codigoOk) : previa),
    [previa, seg, codigoOk],
  );

  useEffect(() => { onPrevia?.(final ?? null); }, [final]); // eslint-disable-line react-hooks/exhaustive-deps

  const seguir = () => {
    if (!final || !demo || !codigoOk) return;
    onUsar(final, { tipo: 'library', id: demo.id, idioma: demo.idioma, sha256: demo.sha256, arquivo: demo.arquivo, codigo: String(codigoOk) });
  };

  // ------------------------------------------------------------ caixa da lateral
  const caixa = seg && (
    <section className={card}>
      <div className={cardHead}>
        <div className={iconBox}><Settings2 className="w-5 h-5" /></div>
        <div className="min-w-0">
          <h2 className={h2}>{t('zdcfg.libSetupTitle', 'Configuração da demo')}</h2>
          <p className={`${sub} truncate`}>
            <span style={FONTE_EMOJI}>{seg.emoji}</span> {seg.segmento[ui] || seg.segmento['pt-br']}
          </p>
        </div>
      </div>
      <div className="p-6 space-y-5">
        {!confirmada && (
          <div role="alert" className="flex gap-3 rounded-2xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 p-4">
            <AlertTriangle className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-300" />
            <p className="text-label font-medium text-amber-800 dark:text-amber-100">
              {t('zdcfg.libSetupRequired', 'Passo obrigatório: confira o idioma e o código da demo antes de seguir. O código vai na frente de todos os nomes criados no Zendesk.')}
            </p>
          </div>
        )}

        <div>
          <span className={label}>{t('zdcfg.libDemoLang', 'Idioma da demo')}</span>
          <div className="flex flex-wrap gap-2">
            {IDIOMAS.map((l) => {
              const ok = seg.idiomas.some((d) => d.idioma === l);
              return (
                <button key={l} type="button" disabled={!ok || disabled || confirmada} onClick={() => setIdioma(l)}
                  title={ok ? '' : t('zdcfg.libLangMissing', 'Sem planilha válida neste idioma')}
                  className={idioma === l ? btnPrimary : `${btnGhost} disabled:opacity-40`}>
                  <Bandeira idioma={l} /> {l.toUpperCase()}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <span className={label}>{t('zdcfg.libCode', 'Código da demo')}</span>
          <input className={`${input} !w-32`} value={codigo} inputMode="numeric" maxLength={4} disabled={disabled || confirmada}
            onChange={(e) => setCodigo(soDigitos(e.target.value))} />
          <p className={`mt-2 ${codigoOk ? muted : 'text-label font-bold text-red-500'}`}>
            {codigoOk
              ? t('zdcfg.libCodeHint', 'Sugerido: {{id}}. Qualquer número de 1 a 9999.', { id: seg.id })
              : t('zdcfg.libCodeInvalid', 'Use um número de 1 a 9999.')}
          </p>
          {final && codigoOk && <p className={`${muted} mt-1`}>{t('zdcfg.libCodeExample', 'Exemplo de nome: {{nome}}', { nome: `${final.identificador} ${final.grupos[0]?.nome ?? ''}`.trim() })}</p>}
        </div>

        {confirmada ? (
          <div className="space-y-3">
            <p className="text-label font-bold text-emerald-600 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> {t('zdcfg.libConfirmed', 'Demo confirmada. Agora escolha o ambiente.')}
            </p>
            <button type="button" className={btnGhost} disabled={disabled} onClick={onTrocar}>{t('zdcfg.libChangeDemo', 'Trocar demo')}</button>
          </div>
        ) : (
          <button type="button" className={`${btnPrimary} w-full justify-center`} disabled={disabled || !codigoOk || !final || carregando} onClick={seguir}>
            {carregando ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowDown className="w-4 h-4" />}
            {t('zdcfg.libProceed', 'Seguir para seleção do ambiente')}
          </button>
        )}
      </div>
    </section>
  );
  const portal = slotLateral && caixa ? createPortal(caixa, slotLateral) : null;

  if (erro) return <p className="text-label font-bold text-red-500">{t('zdcfg.libError', 'Não foi possível carregar a biblioteca')}: {erro}</p>;
  if (!est) return <p className={`${muted} flex items-center gap-2`}><Loader2 className="w-4 h-4 animate-spin" /> {t('zdcfg.libLoading', 'Carregando a biblioteca...')}</p>;

  if (confirmada) {
    return (
      <>
        {portal}
        <div className="flex flex-wrap items-center gap-3">
          {seg && <span className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]"><span style={FONTE_EMOJI}>{seg.emoji}</span> {seg.segmento[ui] || seg.segmento['pt-br']}</span>}
          {demo && <span className={muted}>{demo.arquivo}</span>}
          <button type="button" className={btnGhost} disabled={disabled} onClick={onTrocar}>{t('zdcfg.libChangeDemo', 'Trocar demo')}</button>
        </div>
      </>
    );
  }

  return (
    <div className="space-y-5">
      {portal}
      <div className="relative">
        <Search className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className={`${input} !pl-11`} value={busca} onChange={(e) => setBusca(e.target.value)}
          placeholder={t('zdcfg.libSearch', 'Buscar segmento')} />
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label={t('zdcfg.libFilterLabel', 'Tipo de atendimento')}>
        {([
          ['todas', t('zdcfg.libFilterAll', 'Todas')],
          ['externa', t('zdcfg.libFilterExternal', 'Atendimento ao cliente')],
          ['interna', t('zdcfg.libFilterInternal', 'Atendimento interno')],
        ] as const).map(([v, rotulo]) => (
          <button key={v} type="button" aria-pressed={filtroTipo === v} onClick={() => setFiltroTipo(v)}
            className={filtroTipo === v ? btnPrimary : btnGhost}>
            {rotulo}
          </button>
        ))}
      </div>

      {!segmentos.length && <p className={muted}>{t('zdcfg.libEmpty', 'Nenhuma demo válida na biblioteca.')}</p>}

      <div className="grid sm:grid-cols-2 2xl:grid-cols-3 gap-3">
        {visiveis.map((s) => (
          <button key={s.id} type="button" onClick={() => escolherSegmento(s.id)} disabled={disabled}
            className={`text-left rounded-2xl border p-4 transition-colors ${segId === s.id
              ? 'border-brand-primary bg-brand-primary/5 dark:border-[color:var(--primary)]'
              : 'border-slate-200 dark:border-[color:var(--border-main)] hover:border-brand-primary/60'}`}>
            <div className="flex items-center gap-2">
              <span className="text-2xl leading-none" style={FONTE_EMOJI}>{s.emoji}</span>
              <span className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)]">{s.segmento[ui] || s.segmento['pt-br']}</span>
              {s.tipo === 'interna' && (
                <span className="ml-auto shrink-0 rounded-full border border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-300 px-2 py-0.5 text-caption font-bold">
                  {t('zdcfg.libInternalBadge', 'Interna')}
                </span>
              )}
              <span className={`${muted} ${s.tipo === 'interna' ? '' : 'ml-auto'}`}>{s.id}</span>
            </div>
            <p className={`${muted} mt-2`}>{s.dor_principal[ui] || s.dor_principal['pt-br']}</p>
            <p className="text-label text-slate-400 dark:text-[color:var(--text-muted)] mt-1 italic">{s.cena_principal[ui] || s.cena_principal['pt-br']}</p>
          </button>
        ))}
      </div>

      {seg && (
        <div className="rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] p-5 space-y-4">
          {carregando && <p className={`${muted} flex items-center gap-2`}><Loader2 className="w-4 h-4 animate-spin" /> {t('zdcfg.libPreviewLoading', 'Lendo a planilha...')}</p>}
          {erroPrevia && <p className="text-label font-bold text-red-500">{erroPrevia}</p>}

          {final && demo && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2 items-center">
                <span className="text-body font-bold text-brand-dark dark:text-[color:var(--text-main)] mr-2">{final.marca?.nome ?? final.cliente}</span>
                {[
                  `id ${final.identificador}`, final.tag_prefix,
                  `${final.grupos.length} ${t('zdcfg.groups', 'grupos')}`,
                  `${final.campos_ticket.length} ${t('zdcfg.fields', 'campos')}`,
                  `${final.condicionais.length} ${t('zdcfg.conditionals', 'condicionais')}`,
                  `${final.macros.length} macros`,
                  `${final.guide_artigos.length} ${t('zdcfg.articles', 'artigos')}`,
                  `${final.views_caso_uso.length} ${t('zdcfg.useCaseViews', 'views de caso de uso')}`,
                ].map((x) => <span key={x} className={pill}>{x}</span>)}
              </div>
              <Lista titulo={t('zdcfg.triggers', 'gatilhos')} itens={final.gatilhos_padrao.map((g) => `${g.nome} (${g.canal})`)} />
              <p className={muted}>{t('zdcfg.libNextHint', 'Confira o idioma e o código na caixa "Configuração da demo", ao lado, para seguir.')}</p>
              <a className={btnGhost} href={urlArquivo(demo)} download={demo.arquivo}>
                <Download className="w-4 h-4" /> {t('zdcfg.libDownload', 'Baixar planilha')}
              </a>
            </div>
          )}
        </div>
      )}

      {est.invalidas.length > 0 && (
        <details className="text-label text-amber-600 dark:text-amber-300">
          <summary className="cursor-pointer flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            {t('zdcfg.libInvalid', '{{n}} planilha(s) fora do seletor', { n: est.invalidas.length })}
          </summary>
          <ul className="mt-2 ml-6 list-disc space-y-1">
            {est.invalidas.map((x, i) => <li key={i}>{x.arquivo}: {x.motivo}</li>)}
          </ul>
        </details>
      )}
    </div>
  );
}

/**
 * Bandeira do idioma em SVG: o Windows não desenha bandeiras em emoji
 * (mostraria "BR", "US"). Simplificadas para o tamanho de ícone.
 */
function Bandeira({ idioma }: { idioma: IdiomaDemo }) {
  const comum = { width: 20, height: 14, viewBox: '0 0 20 14', className: 'rounded-[3px] shrink-0 ring-1 ring-black/10', 'aria-hidden': true } as const;
  if (idioma === 'pt-br') {
    return (
      <svg {...comum}>
        <rect width="20" height="14" fill="#009C3B" />
        <path d="M10 1.6 18.2 7 10 12.4 1.8 7z" fill="#FFDF00" />
        <circle cx="10" cy="7" r="3.1" fill="#002776" />
        <path d="M7 6.3c2-.6 4.2-.4 6 .7" stroke="#fff" strokeWidth=".7" fill="none" />
      </svg>
    );
  }
  if (idioma === 'en-us') {
    return (
      <svg {...comum}>
        <rect width="20" height="14" fill="#fff" />
        {[0, 2, 4, 6, 8, 10, 12].map((y) => <rect key={y} y={y} width="20" height="1.08" fill="#B22234" />)}
        <rect width="9" height="7.5" fill="#3C3B6E" />
        {[[1.5, 1.5], [4.5, 1.5], [7.5, 1.5], [3, 3.75], [6, 3.75], [1.5, 6], [4.5, 6], [7.5, 6]].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r=".5" fill="#fff" />
        ))}
      </svg>
    );
  }
  return (
    <svg {...comum}>
      <rect width="20" height="14" fill="#AA151B" />
      <rect y="3.5" width="20" height="7" fill="#F1BF00" />
    </svg>
  );
}

function Lista({ titulo, itens }: { titulo: string; itens: string[] }) {
  if (!itens.length) return null;
  return (
    <div>
      <span className={label}>{titulo}</span>
      <ul className={`${muted} ml-1 space-y-0.5`}>{itens.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}
