'use client';

/**
 * Gravações de reuniões: lista com busca e filtro por produto, player do
 * Google Drive embutido e, para quem tem nível Total, o formulário de envio
 * (cliente, produtos, descrição opcional e link do vídeo no Drive).
 */
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslation } from 'react-i18next';
import { ExternalLink, Loader2, Pencil, Play, Plus, Search, Trash2, Video, X } from 'lucide-react';
import { useLanguage } from '@/components/LanguageProvider';
import { RECORDING_PRODUCTS, drivePreviewUrl, driveViewUrl } from '@/lib/recordings';
import type { RecordingView } from '@/lib/recordings-server';
import { deleteRecordingAction, saveRecordingAction } from './actions';

type Props = { recordings: RecordingView[]; canWrite: boolean };

type Draft = { id: string | null; clientName: string; products: string[]; description: string; driveUrl: string };

const EMPTY: Draft = { id: null, clientName: '', products: [], description: '', driveUrl: '' };

const INPUT =
  'w-full h-11 bg-white dark:bg-[color:var(--bg-input-solid)] border border-slate-300 dark:border-[color:var(--border-main)] rounded-[10px] px-3 text-body outline-none focus:border-brand-primary focus:ring-[3px] focus:ring-[color:var(--focus-ring)] transition-colors placeholder:text-slate-500';

const fold = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export default function RecordingsClient({ recordings, canWrite }: Props) {
  const { t } = useTranslation();
  const { dateLocale } = useLanguage();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [product, setProduct] = useState<string>('');
  const [playing, setPlaying] = useState<RecordingView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [isPending, startTransition] = useTransition();

  const shown = useMemo(() => {
    const q = fold(query.trim());
    return recordings.filter(
      (r) =>
        (!product || r.products.includes(product)) &&
        (!q || fold(`${r.clientName} ${r.description || ''}`).includes(q)),
    );
  }, [recordings, query, product]);

  const usedProducts = useMemo(
    () => RECORDING_PRODUCTS.filter((p) => recordings.some((r) => r.products.includes(p))),
    [recordings],
  );

  const openNew = () => { setError(''); setDraft({ ...EMPTY }); };
  const openEdit = (r: RecordingView) => {
    setError('');
    setDraft({ id: r.id, clientName: r.clientName, products: [...r.products], description: r.description || '', driveUrl: r.driveUrl });
  };

  const toggleProduct = (p: string) =>
    setDraft((d) => (d ? { ...d, products: d.products.includes(p) ? d.products.filter((x) => x !== p) : [...d.products, p] } : d));

  const save = () => {
    if (!draft) return;
    setError('');
    startTransition(async () => {
      const res = await saveRecordingAction(draft.id, {
        clientName: draft.clientName,
        products: draft.products,
        description: draft.description,
        driveUrl: draft.driveUrl,
      }).catch(() => ({ ok: false as const, error: 'generic' }));
      if (!res.ok) { setError(t(`recordings.err_${(res as { error: string }).error}`, t('recordings.err_generic'))); return; }
      setDraft(null);
      router.refresh();
    });
  };

  const remove = (r: RecordingView) => {
    if (!window.confirm(t('recordings.confirmDelete', { name: r.clientName }))) return;
    startTransition(async () => {
      const res = await deleteRecordingAction(r.id).catch(() => ({ ok: false as const, error: 'generic' }));
      if (!res.ok) { window.alert(t(`recordings.err_${(res as { error: string }).error}`, t('recordings.err_generic'))); return; }
      router.refresh();
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-6">
        <div className="min-w-0">
          <h1 className="text-brand-dark font-heading text-page">
            {t('recordings.title')} <span className="text-brand-primary">{t('recordings.titleAccent')}</span>
          </h1>
          <p className="text-slate-500 text-[18px] font-light mt-2">{t('recordings.subtitle')}</p>
        </div>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
          <label className="relative w-full sm:w-72">
            <span className="sr-only">{t('recordings.search')}</span>
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('recordings.search')} className={`${INPUT} pl-10`} />
          </label>
          {canWrite && (
            <button
              type="button"
              onClick={openNew}
              className="h-11 brand-bg-primary px-5 rounded-full text-body font-medium btn-premium flex items-center justify-center gap-2"
            >
              <Plus className="w-5 h-5 shrink-0" />
              <span>{t('recordings.new')}</span>
            </button>
          )}
        </div>
      </div>

      {usedProducts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('recordings.products')}>
          <button
            type="button"
            onClick={() => setProduct('')}
            aria-pressed={!product}
            className={`h-8 px-3 rounded-full text-caption font-medium border transition-colors ${!product ? 'brand-bg-primary text-brand-ink border-transparent' : 'border-slate-300 text-slate-600 hover:border-slate-400'}`}
          >
            {t('recordings.allProducts')}
          </button>
          {usedProducts.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setProduct(product === p ? '' : p)}
              aria-pressed={product === p}
              className={`h-8 px-3 rounded-full text-caption font-medium border transition-colors ${product === p ? 'brand-bg-primary text-brand-ink border-transparent' : 'border-slate-300 text-slate-600 hover:border-slate-400'}`}
            >
              {p}
            </button>
          ))}
          <span className="ml-auto text-caption text-slate-500">{t('recordings.count', { count: shown.length })}</span>
        </div>
      )}

      {shown.length === 0 ? (
        <div className="py-20 bg-white dark:bg-[color:var(--bg-card)] rounded-3xl border-4 border-dashed border-slate-100 dark:border-[color:var(--border-main)] text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-brand-soft text-brand-soft-fg flex items-center justify-center mb-4">
            <Video className="w-7 h-7" />
          </div>
          <p className="text-slate-500 font-medium">{recordings.length ? t('recordings.emptyFiltered') : t('recordings.empty')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {shown.map((r) => (
            <article
              key={r.id}
              className="flex flex-col bg-white dark:bg-[color:var(--bg-card)] rounded-3xl border border-slate-200 dark:border-[color:var(--border-main)] shadow-sm p-6 gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="text-title font-bold text-brand-dark leading-tight break-words">{r.clientName}</h2>
                {canWrite && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => openEdit(r)} title={t('recordings.edit')} aria-label={`${t('recordings.edit')}: ${r.clientName}`} className="p-2 rounded-lg text-slate-500 hover:text-brand-dark hover:bg-slate-100">
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={() => remove(r)} disabled={isPending} title={t('recordings.delete')} aria-label={`${t('recordings.delete')}: ${r.clientName}`} className="p-2 rounded-lg text-slate-500 hover:text-[color:var(--danger)] hover:bg-slate-100 disabled:opacity-50">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.products.map((p) => (
                  <span key={p} className="px-2.5 py-1 rounded-full bg-brand-soft text-brand-soft-fg text-caption font-medium">{p}</span>
                ))}
              </div>
              {r.description && <p className="text-label text-slate-600 dark:text-[color:var(--text-muted)] whitespace-pre-line line-clamp-4">{r.description}</p>}
              <div className="mt-auto pt-2 flex items-center justify-between gap-3">
                <span className="text-caption text-slate-500">
                  {t('recordings.addedBy', { name: r.createdByName || '—', date: new Date(r.createdAt).toLocaleDateString(dateLocale) })}
                </span>
                <button
                  type="button"
                  onClick={() => setPlaying(r)}
                  className="h-9 px-4 rounded-full brand-bg-primary text-brand-ink text-label font-medium inline-flex items-center gap-1.5 shrink-0"
                >
                  <Play className="w-4 h-4" />
                  {t('recordings.watch')}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {playing && (
        <div
          className="fixed inset-0 bg-[rgb(3_14_1/0.85)] backdrop-blur-md flex items-center justify-center z-[70] p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setPlaying(null); }}
          role="dialog"
          aria-modal="true"
          aria-label={playing.clientName}
        >
          <div className="w-full max-w-5xl bg-white dark:bg-[color:var(--bg-card)] rounded-3xl overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-slate-200 dark:border-[color:var(--border-main)]">
              <div className="min-w-0">
                <p className="font-bold text-brand-dark truncate">{playing.clientName}</p>
                <p className="text-caption text-slate-500 truncate">{playing.products.join(' · ')}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a href={driveViewUrl(playing.driveFileId)} target="_blank" rel="noopener noreferrer" className="h-9 px-3 rounded-full border border-slate-300 text-label font-medium inline-flex items-center gap-1.5 text-brand-dark hover:bg-slate-50">
                  <ExternalLink className="w-4 h-4" />
                  {t('recordings.openInDrive')}
                </a>
                <button type="button" onClick={() => setPlaying(null)} aria-label={t('recordings.close')} className="p-2 rounded-full hover:bg-slate-100 text-slate-500">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="aspect-video bg-black">
              <iframe
                src={drivePreviewUrl(playing.driveFileId)}
                title={playing.clientName}
                className="w-full h-full"
                allow="autoplay; fullscreen"
                allowFullScreen
              />
            </div>
            <p className="px-5 py-2.5 text-caption text-slate-500">{t('recordings.playerHint')}</p>
          </div>
        </div>
      )}

      {draft && (
        <div
          className="fixed inset-0 bg-[rgb(3_14_1/0.8)] backdrop-blur-md flex items-center justify-center z-[70] p-4"
          onClick={(e) => { if (!isPending && e.target === e.currentTarget) setDraft(null); }}
          role="dialog"
          aria-modal="true"
          aria-label={draft.id ? t('recordings.edit') : t('recordings.new')}
        >
          <form
            onSubmit={(e) => { e.preventDefault(); save(); }}
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[color:var(--bg-card)] rounded-3xl shadow-2xl p-7 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-title font-bold text-brand-dark">{draft.id ? t('recordings.edit') : t('recordings.new')}</h2>
              <button type="button" onClick={() => setDraft(null)} disabled={isPending} aria-label={t('recordings.close')} className="p-2 rounded-full hover:bg-slate-100 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="text-label font-medium text-brand-dark">{t('recordings.client')} *</span>
              <input value={draft.clientName} onChange={(e) => setDraft({ ...draft, clientName: e.target.value })} maxLength={160} required className={INPUT} autoFocus />
            </label>

            <fieldset className="space-y-2">
              <legend className="text-label font-medium text-brand-dark mb-1.5">{t('recordings.products')} *</legend>
              <div className="flex flex-wrap gap-2">
                {RECORDING_PRODUCTS.map((p) => {
                  const on = draft.products.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => toggleProduct(p)}
                      aria-pressed={on}
                      className={`h-9 px-3 rounded-full text-label font-medium border transition-colors ${on ? 'brand-bg-primary text-brand-ink border-transparent' : 'border-slate-300 text-slate-600 hover:border-slate-400'}`}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <label className="block space-y-1.5">
              <span className="text-label font-medium text-brand-dark">{t('recordings.descriptionOptional')}</span>
              <textarea
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                maxLength={2000}
                rows={3}
                placeholder={t('recordings.descriptionPlaceholder')}
                className={`${INPUT} h-auto py-2.5`}
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-label font-medium text-brand-dark">{t('recordings.driveUrl')} *</span>
              <input
                type="url"
                value={draft.driveUrl}
                onChange={(e) => setDraft({ ...draft, driveUrl: e.target.value })}
                placeholder="https://drive.google.com/file/d/..."
                required
                className={INPUT}
              />
              <span className="block text-caption text-slate-500">{t('recordings.driveUrlHint')}</span>
            </label>

            {error && <p role="alert" className="text-label text-[color:var(--danger)]">{error}</p>}

            <div className="flex justify-end gap-3 pt-1">
              <button type="button" onClick={() => setDraft(null)} disabled={isPending} className="h-11 px-5 rounded-full border border-slate-300 text-body font-medium text-brand-dark">
                {t('recordings.cancel')}
              </button>
              <button type="submit" disabled={isPending} className="h-11 px-6 rounded-full brand-bg-primary text-body font-medium btn-premium inline-flex items-center gap-2 disabled:opacity-50">
                {isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                {t('recordings.save')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
