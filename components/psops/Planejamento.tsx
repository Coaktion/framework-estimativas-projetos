'use client';

/**
 * Planejamento — kanban simples do time de pré-vendas (Pre Sales Ops ›
 * Planejamento). Mesmo visual do Backlog do Radar, sem DoD nem artefatos:
 * Backlog → Em andamento → Concluído, com arrastar e soltar.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, Plus, Trash2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/components/LanguageProvider';
import { api, ErroRequisicao } from '@/lib/psops/client/api';
import { encontrarDuplicados } from '@/lib/planejamento-duplicados';
import type { Pessoa, RespostaPessoas } from '@/lib/psops/client/tipos';
import {
  PLANEJAMENTO_CATEGORIAS,
  PLANEJAMENTO_STATUS,
  type PlanejamentoCategoria,
  type PlanejamentoItem,
  type PlanejamentoStatus,
} from '@/lib/planejamento';
import { Avatar, Badge, CaixaErro, Carregando, btnPrimario, btnSecundario, rotulo } from './ui';
import { ProvedorDeAvisos, useAvisos } from './Toaster';
import { Portal } from './Portal';

export function Planejamento() {
  return (
    <ProvedorDeAvisos>
      <Conteudo />
    </ProvedorDeAvisos>
  );
}

type FiltroResp = 'todos' | 'meus' | string;

const campo =
  'w-full rounded-xl border border-psops-linha bg-psops-surf2 px-3 py-2 text-[12.5px] text-psops-texto outline-none focus:border-psops-tinta disabled:opacity-50';

function Conteudo() {
  const { t } = useTranslation();
  const avisar = useAvisos();
  const [itens, setItens] = useState<PlanejamentoItem[] | null>(null);
  const [pessoas, setPessoas] = useState<Pessoa[]>([]);
  const [euId, setEuId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [filtroResp, setFiltroResp] = useState<FiltroResp>('todos');
  const [categorias, setCategorias] = useState<PlanejamentoCategoria[]>([]);
  /** null = fechado · 'novo' = criar · id = editar */
  const [editando, setEditando] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [colunaAlvo, setColunaAlvo] = useState<PlanejamentoStatus | null>(null);

  const carregar = useCallback(async () => {
    setErro(null);
    try {
      const [r, p] = await Promise.all([
        api.get<{ itens: PlanejamentoItem[] }>('/api/pre-sales-ops/planejamento'),
        api.get<RespostaPessoas>('/api/pre-sales-ops/pessoas'),
      ]);
      setItens(r.itens);
      setPessoas(p.itens);
      setEuId(p.euId);
    } catch (e) {
      setErro((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Soltar o card numa coluna muda o status na hora (otimista); se o servidor
  // recusar, a lista recarrega e o card volta.
  const moverCard = useCallback(
    async (id: string, status: PlanejamentoStatus) => {
      const atual = itens?.find((x) => x.id === id);
      if (!atual || atual.status === status) return;
      setItens((l) => (l ? l.map((x) => (x.id === id ? { ...x, status } : x)) : l));
      try {
        await api.patch(`/api/pre-sales-ops/planejamento/${id}`, { status });
      } catch (e) {
        avisar((e as Error).message, 'erro');
      } finally {
        await carregar();
      }
    },
    [itens, avisar, carregar],
  );

  const filtrar = useCallback(
    (a: PlanejamentoItem) => {
      if (categorias.length && !categorias.includes(a.categoria)) return false;
      if (filtroResp === 'todos') return true;
      if (filtroResp === 'meus') return a.responsavelId === euId;
      return a.responsavelId === filtroResp;
    },
    [categorias, filtroResp, euId],
  );
  const visiveis = useMemo(() => (itens ?? []).filter(filtrar), [itens, filtrar]);
  const abertos = useMemo(() => (itens ?? []).filter((a) => a.status !== 'DONE'), [itens]);
  const contagemPorPessoa = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of abertos) if (a.responsavelId) m.set(a.responsavelId, (m.get(a.responsavelId) ?? 0) + 1);
    return m;
  }, [abertos]);

  if (erro) {
    return (
      <CaixaErro
        titulo={t('psops.erro.titulo')}
        mensagem={erro}
        onTentarNovamente={() => void carregar()}
        rotuloBotao={t('psops.erro.tentarNovamente')}
      />
    );
  }
  if (!itens) return <Carregando texto={t('psops.carregando')} />;

  const chip = (ativo: boolean) =>
    `inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-label font-medium transition ${
      ativo
        ? 'border-psops-acento bg-psops-acento/10 text-psops-tinta'
        : 'border-psops-linha bg-psops-surf1 text-psops-muted hover:text-psops-texto'
    }`;
  const n = (v: number) => <span className="opacity-70">{v}</span>;
  const outrasPessoas = pessoas.filter((p) => (contagemPorPessoa.get(p.id) ?? 0) > 0 && p.id !== euId);
  const emEdicao = editando && editando !== 'novo' ? (itens.find((x) => x.id === editando) ?? null) : null;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('psops.planejamento.filtroResp')}>
          <button type="button" className={chip(filtroResp === 'todos')} onClick={() => setFiltroResp('todos')}>
            {t('psops.backlog.todos')} {n(abertos.length)}
          </button>
          <button type="button" className={chip(filtroResp === 'meus')} onClick={() => setFiltroResp('meus')}>
            {t('psops.backlog.minhas')} {n(euId ? (contagemPorPessoa.get(euId) ?? 0) : 0)}
          </button>
          {outrasPessoas.map((p) => (
            <button key={p.id} type="button" className={chip(filtroResp === p.id)} onClick={() => setFiltroResp(p.id)}>
              {p.nome} {n(contagemPorPessoa.get(p.id) ?? 0)}
            </button>
          ))}
        </div>
        <button type="button" className={btnPrimario} onClick={() => setEditando('novo')}>
          <Plus size={15} aria-hidden /> {t('psops.planejamento.novo')}
        </button>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label={t('psops.planejamento.filtroCategoria')}>
        {PLANEJAMENTO_CATEGORIAS.map((c) => {
          const ativo = categorias.includes(c);
          return (
            <button
              key={c}
              type="button"
              aria-pressed={ativo}
              className={chip(ativo)}
              onClick={() => setCategorias((l) => (ativo ? l.filter((x) => x !== c) : [...l, c]))}
            >
              {t(`psops.planejamento.categoria.${c}`)}
            </button>
          );
        })}
      </div>

      <p className="mb-3 text-label text-psops-muted">{t('psops.backlog.dicaArrastar')}</p>
      <div className="grid items-stretch gap-4 lg:grid-cols-3">
        {PLANEJAMENTO_STATUS.map((col) => {
          const daColuna = visiveis.filter((a) => a.status === col);
          const alvo = colunaAlvo === col && arrastando !== null;
          return (
            <section
              key={col}
              onDragOver={(e) => {
                if (!arrastando) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (colunaAlvo !== col) setColunaAlvo(col);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setColunaAlvo(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const id = e.dataTransfer.getData('text/plain') || arrastando;
                setArrastando(null);
                setColunaAlvo(null);
                if (id) void moverCard(id, col);
              }}
              className={`min-h-[160px] rounded-3xl border p-3 transition ${
                alvo ? 'border-psops-acento bg-psops-acento/10' : 'border-psops-linha bg-psops-surf2'
              }`}
            >
              <header className="mb-3 flex items-center justify-between px-2 pt-1">
                <h3 className="text-title font-bold text-psops-texto">{t(`psops.planejamento.coluna.${col}`)}</h3>
                <span className="text-label font-bold text-psops-muted">{daColuna.length}</span>
              </header>
              {daColuna.length === 0 ? (
                <p className="px-2 pb-3 text-[12px] text-psops-muted">{t('psops.backlog.colunaVazia')}</p>
              ) : (
                <ul className="space-y-2.5">
                  {daColuna.map((a) => (
                    <li
                      key={a.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', a.id);
                        e.dataTransfer.effectAllowed = 'move';
                        setArrastando(a.id);
                      }}
                      onDragEnd={() => {
                        setArrastando(null);
                        setColunaAlvo(null);
                      }}
                      className={`cursor-grab active:cursor-grabbing ${arrastando === a.id ? 'opacity-40' : ''}`}
                    >
                      <Card a={a} onAbrir={() => setEditando(a.id)} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      {editando ? (
        <ModalItem
          key={editando}
          item={emEdicao}
          itens={itens ?? []}
          pessoas={pessoas}
          euId={euId}
          onFechar={() => setEditando(null)}
          onSalvou={async () => {
            setEditando(null);
            await carregar();
          }}
          avisar={avisar}
        />
      ) : null}
    </>
  );
}

function Card({ a, onAbrir }: { a: PlanejamentoItem; onAbrir: () => void }) {
  const { t } = useTranslation();
  const { dateLocale } = useLanguage();
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="block w-full rounded-2xl border border-psops-linha bg-psops-surf1 p-3.5 text-left transition hover:border-psops-tinta"
    >
      <div className="mb-2 flex flex-wrap gap-1.5">
        <Badge variante="ga">{t(`psops.planejamento.categoria.${a.categoria}`)}</Badge>
      </div>
      <div className="mb-1.5 text-[12.5px] font-bold leading-snug text-psops-texto">{a.titulo}</div>
      {a.descricao ? (
        <p className="mb-3 line-clamp-2 whitespace-pre-line text-label text-psops-muted">{a.descricao}</p>
      ) : (
        <div className="mb-3" />
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-1.5 text-label text-psops-muted">
          <Avatar iniciais={a.responsavelIniciais ?? '?'} indefinido={!a.responsavelId} />
          <span className="truncate">{a.responsavelNome ?? t('psops.triagem.semResponsavel')}</span>
        </span>
        <span
          className="inline-flex shrink-0 items-center gap-1 text-caption text-psops-muted"
          title={t('psops.planejamento.criadoEm')}
        >
          <CalendarDays size={12} aria-hidden />
          {new Date(a.criadoEm).toLocaleDateString(dateLocale)}
        </span>
      </div>
    </button>
  );
}

type ItemParecido = { id: string; titulo: string; status: string; responsavelNome: string | null; semelhanca: number };

function ModalItem({
  item,
  itens,
  pessoas,
  euId,
  onFechar,
  onSalvou,
  avisar,
}: {
  item: PlanejamentoItem | null;
  itens: PlanejamentoItem[];
  pessoas: Pessoa[];
  euId: string | null;
  onFechar: () => void;
  onSalvou: () => Promise<void>;
  avisar: ReturnType<typeof useAvisos>;
}) {
  const { t } = useTranslation();
  const { dateLocale } = useLanguage();
  const novo = !item;
  const [titulo, setTitulo] = useState(item?.titulo ?? '');
  const [descricao, setDescricao] = useState(item?.descricao ?? '');
  const [categoria, setCategoria] = useState<PlanejamentoCategoria | ''>(item?.categoria ?? '');
  const [responsavelId, setResponsavelId] = useState<string>(item ? (item.responsavelId ?? '') : (euId ?? ''));
  const [status, setStatus] = useState<PlanejamentoStatus>(item?.status ?? 'BACKLOG');
  const [ocupado, setOcupado] = useState(false);
  const [confirmarApagar, setConfirmarApagar] = useState(false);
  // Duplicidade: aviso enquanto digita (com os itens já carregados no quadro)
  // e, se o servidor recusar ao salvar, confirmação "salvar mesmo assim".
  const [recusados, setRecusados] = useState<ItemParecido[] | null>(null);
  const tituloMudou = novo || titulo.trim() !== (item?.titulo ?? '');
  const parecidos: ItemParecido[] = useMemo(
    () => (tituloMudou && titulo.trim().length >= 4 ? encontrarDuplicados(titulo, itens, { ignorarId: item?.id }) : []),
    [titulo, itens, item?.id, tituloMudou],
  );
  const listaParecidos = recusados ?? parecidos;
  const criadoEm = item ? new Date(item.criadoEm) : new Date();

  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onFechar();
    };
    window.addEventListener('keydown', aoTeclar);
    return () => window.removeEventListener('keydown', aoTeclar);
  }, [onFechar]);

  const podeSalvar = titulo.trim().length > 0 && categoria !== '' && !ocupado;

  const salvar = async (permitirDuplicado = false) => {
    if (!podeSalvar) return;
    setOcupado(true);
    const corpo = {
      titulo: titulo.trim(),
      descricao: descricao.trim() || null,
      categoria,
      responsavelId: responsavelId || null,
      status,
      ...(permitirDuplicado ? { permitirDuplicado: true } : {}),
    };
    try {
      if (novo) await api.post('/api/pre-sales-ops/planejamento', corpo);
      else await api.patch(`/api/pre-sales-ops/planejamento/${item.id}`, corpo);
      avisar(novo ? t('psops.planejamento.criado') : t('psops.planejamento.salvo'));
      await onSalvou();
    } catch (e) {
      const dup = e instanceof ErroRequisicao && e.status === 409 ? (e.detalhe as any)?.duplicados : null;
      if (Array.isArray(dup) && dup.length) {
        setRecusados(dup);
        setOcupado(false);
        return;
      }
      avisar((e as Error).message, 'erro');
      setOcupado(false);
    }
  };

  const apagar = async () => {
    if (!item) return;
    setOcupado(true);
    try {
      await api.delete(`/api/pre-sales-ops/planejamento/${item.id}`);
      avisar(t('psops.planejamento.apagado'));
      await onSalvou();
    } catch (e) {
      avisar((e as Error).message, 'erro');
      setOcupado(false);
    }
  };

  return (
    <Portal>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="planejamento-titulo-modal"
        className="fixed inset-0 z-[80] flex justify-end bg-black/50 backdrop-blur-sm"
        onClick={(e) => {
          if (e.target === e.currentTarget) onFechar();
        }}
      >
        <form
          className="psops h-full w-full max-w-[560px] overflow-y-auto border-l border-psops-linha bg-psops-surf1 p-6 sm:p-8"
          onSubmit={(e) => {
            e.preventDefault();
            void salvar();
          }}
        >
          <div className="mb-6 flex items-start justify-between gap-4">
            <h2 id="planejamento-titulo-modal" className="text-[18px] font-bold leading-tight tracking-tight text-psops-texto">
              {novo ? t('psops.planejamento.novoTitulo') : t('psops.planejamento.editarTitulo')}
            </h2>
            <button
              type="button"
              onClick={onFechar}
              aria-label={t('psops.backlog.fechar')}
              className="text-psops-muted hover:text-psops-texto"
            >
              <X size={18} />
            </button>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="plan-titulo" className={`${rotulo} mb-1.5 block`}>
                {t('psops.planejamento.campoTitulo')}
              </label>
              <input
                id="plan-titulo"
                autoFocus
                required
                maxLength={200}
                value={titulo}
                disabled={ocupado}
                onChange={(e) => { setTitulo(e.target.value); setRecusados(null); }}
                placeholder={t('psops.planejamento.tituloPlaceholder')}
                className={`${campo} font-bold`}
              />
              {listaParecidos.length > 0 ? (
                <div
                  role={recusados ? 'alert' : 'status'}
                  className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-amber-900 dark:border-amber-500/40 dark:bg-amber-900/20 dark:text-amber-100"
                >
                  <div className="flex items-center gap-1.5 text-[12.5px] font-bold">
                    <AlertTriangle size={14} aria-hidden />
                    {recusados ? t('psops.planejamento.duplicadoRecusado') : t('psops.planejamento.duplicadoAviso')}
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {listaParecidos.map((d) => (
                      <li key={d.id} className="text-[12px] leading-snug">
                        <span className="font-semibold">“{d.titulo}”</span>{' '}
                        <span className="opacity-80">
                          · {t(`psops.planejamento.coluna.${d.status}`)}
                          {d.responsavelNome ? ` · ${d.responsavelNome}` : ''}
                          {` · ${Math.round(d.semelhanca * 100)}%`}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {recusados ? (
                    <button
                      type="button"
                      disabled={ocupado}
                      onClick={() => void salvar(true)}
                      className={`${btnSecundario} mt-2`}
                    >
                      {novo ? t('psops.planejamento.criarMesmoAssim') : t('psops.planejamento.salvarMesmoAssim')}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div>
              <label htmlFor="plan-descricao" className={`${rotulo} mb-1.5 block`}>
                {t('psops.planejamento.campoDescricao')}
              </label>
              <textarea
                id="plan-descricao"
                rows={5}
                maxLength={5000}
                value={descricao}
                disabled={ocupado}
                onChange={(e) => setDescricao(e.target.value)}
                placeholder={t('psops.planejamento.descricaoPlaceholder')}
                className={campo}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="plan-categoria" className={`${rotulo} mb-1.5 block`}>
                  {t('psops.planejamento.campoCategoria')}
                </label>
                <select
                  id="plan-categoria"
                  required
                  value={categoria}
                  disabled={ocupado}
                  onChange={(e) => setCategoria(e.target.value as PlanejamentoCategoria)}
                  className={campo}
                >
                  <option value="" disabled>
                    {t('psops.planejamento.escolhaCategoria')}
                  </option>
                  {PLANEJAMENTO_CATEGORIAS.map((c) => (
                    <option key={c} value={c}>
                      {t(`psops.planejamento.categoria.${c}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="plan-resp" className={`${rotulo} mb-1.5 block`}>
                  {t('psops.backlog.responsavel')}
                </label>
                <select
                  id="plan-resp"
                  value={responsavelId}
                  disabled={ocupado}
                  onChange={(e) => setResponsavelId(e.target.value)}
                  className={campo}
                >
                  <option value="">{t('psops.triagem.semResponsavel')}</option>
                  {pessoas.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="plan-status" className={`${rotulo} mb-1.5 block`}>
                  {t('psops.planejamento.campoStatus')}
                </label>
                <select
                  id="plan-status"
                  value={status}
                  disabled={ocupado}
                  onChange={(e) => setStatus(e.target.value as PlanejamentoStatus)}
                  className={campo}
                >
                  {PLANEJAMENTO_STATUS.map((s) => (
                    <option key={s} value={s}>
                      {t(`psops.planejamento.coluna.${s}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className={`${rotulo} mb-1.5`}>{t('psops.planejamento.criadoEm')}</div>
                <div className="flex items-center gap-1.5 px-1 py-2 text-[12.5px] font-bold text-psops-texto">
                  <CalendarDays size={14} aria-hidden className="text-psops-muted" />
                  {criadoEm.toLocaleDateString(dateLocale)}
                  {item?.criadoPorNome ? (
                    <span className="font-normal text-psops-muted">
                      · {t('psops.planejamento.por', { nome: item.criadoPorNome })}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 flex flex-wrap items-center gap-2.5 border-t border-psops-linha pt-5">
            <button type="submit" disabled={!podeSalvar} className={btnPrimario}>
              {novo ? t('psops.planejamento.criar') : t('psops.planejamento.salvar')}
            </button>
            <button type="button" onClick={onFechar} className={btnSecundario}>
              {t('psops.planejamento.cancelar')}
            </button>
            {!novo ? (
              confirmarApagar ? (
                <span className="ml-auto flex items-center gap-2">
                  <span className="text-label text-psops-muted">{t('psops.planejamento.confirmarApagar')}</span>
                  <button type="button" disabled={ocupado} onClick={() => void apagar()} className={btnSecundario}>
                    {t('psops.planejamento.simApagar')}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => setConfirmarApagar(true)}
                  className={`${btnSecundario} ml-auto`}
                >
                  <Trash2 size={14} aria-hidden /> {t('psops.planejamento.apagar')}
                </button>
              )
            ) : null}
          </div>
        </form>
      </div>
    </Portal>
  );
}
