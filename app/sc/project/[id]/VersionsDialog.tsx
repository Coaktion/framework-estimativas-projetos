'use client';

import { useMemo, useState, useTransition } from 'react';
import { X, Loader2, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/components/LanguageProvider';
import { deleteProjectVersionsAction } from './actions';

type Version = {
  id: number;
  versionName: string;
  description?: string | null;
  totalHours?: number | null;
  createdAt: string | Date;
  createdBy?: number | null;
  creator?: { name?: string | null } | null;
};

function formatHours(value: number): string {
  const rounded = Math.round((Number(value) || 0) * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1).replace('.', ',')}h`;
}

/**
 * Janela "Versões" do editor: lista todas as versões do projeto e permite
 * excluir as escolhidas (só na tela; um admin restaura em Admin › Estimativas
 * excluídas). Cada versão só pode ser marcada por admin, dono do projeto ou
 * quem a criou; pelo menos uma versão tem que sobrar.
 */
export default function VersionsDialog({
  projectId, versions, currentVersionId, userId, isOwnerOrAdmin, readOnly, onClose, onDeleted,
}: {
  projectId: number;
  versions: Version[]; // mais nova primeiro
  currentVersionId?: number | null;
  userId: number;
  isOwnerOrAdmin: boolean;
  readOnly: boolean;
  onClose: () => void;
  onDeleted: (ids: number[]) => void;
}) {
  const { t } = useTranslation();
  const { dateLocale } = useLanguage();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [isPending, startTransition] = useTransition();

  const canDelete = (v: Version) => !readOnly && (isOwnerOrAdmin || Number(v.createdBy) === userId);
  const anyDeletable = useMemo(() => versions.some(canDelete), [versions, readOnly, isOwnerOrAdmin, userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const wouldRemoveAll = selected.size > 0 && selected.size >= versions.length;

  const toggle = (id: number) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const removeSelected = () => {
    if (!selected.size || wouldRemoveAll || isPending) return;
    const names = versions.filter((v) => selected.has(v.id)).map((v) => v.versionName).join(', ');
    if (!confirm(t('versions.confirm', { count: selected.size, names }))) return;
    const ids = Array.from(selected);
    startTransition(async () => {
      try {
        const r = await deleteProjectVersionsAction(projectId, ids);
        if (!r.ok) { alert(t('editor.deleteVersionLast')); return; }
        setSelected(new Set());
        onDeleted(ids);
      } catch (e) {
        console.error(e);
        alert(t('editor.deleteVersionError'));
      }
    });
  };

  return (
    <div
      className="fixed inset-0 bg-[rgb(3_14_1/0.8)] backdrop-blur-md flex items-center justify-center z-[70] p-4"
      onClick={(e) => { if (!isPending && e.target === e.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="versions-title"
        className="bg-white dark:bg-[color:var(--bg-card)] dark:border dark:border-[color:var(--border-main)] rounded-3xl shadow-2xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        <div className="px-8 pt-8 pb-4 flex justify-between items-start gap-4">
          <div className="min-w-0">
            <h3 id="versions-title" className="text-brand-dark font-heading text-section">{t('versions.title')}</h3>
            <p className="text-slate-500 text-body mt-1">
              {anyDeletable ? t('versions.subtitle') : t('versions.subtitleReadOnly')}
            </p>
          </div>
          <button type="button" onClick={() => !isPending && onClose()} disabled={isPending}
            className="text-slate-500 hover:text-brand-dark p-1 disabled:opacity-50" aria-label={t('common.close')}>
            <X className="w-6 h-6 shrink-0" />
          </button>
        </div>

        <ul className="px-8 overflow-y-auto flex-1 divide-y divide-slate-200 dark:divide-[color:var(--border-main)] border-y border-slate-200 dark:border-[color:var(--border-main)]">
          {versions.map((v) => {
            const deletable = canDelete(v);
            const isCurrent = v.id === currentVersionId;
            const hours = Number(v.totalHours) || 0;
            return (
              <li key={v.id}>
                <label className={`flex items-start gap-3 py-3 ${deletable ? 'cursor-pointer' : ''}`}>
                  {anyDeletable && (
                    <input
                      type="checkbox"
                      className="mt-1 w-4 h-4 accent-[color:var(--danger)] disabled:opacity-30"
                      checked={selected.has(v.id)}
                      disabled={!deletable || isPending}
                      title={deletable ? undefined : t('versions.notYours')}
                      onChange={() => toggle(v.id)}
                      aria-label={`${t('versions.select')}: ${v.versionName}`}
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-brand-dark dark:text-[color:var(--text-main)]">{v.versionName}</span>
                      {hours > 0 && <span className="text-label text-slate-500 tabular-nums">{formatHours(hours)}</span>}
                      {isCurrent && (
                        <span className="inline-flex items-center h-5 px-2 rounded-full bg-slate-100 text-caption font-medium text-brand-dark">{t('versions.open')}</span>
                      )}
                    </span>
                    {v.description && <span className="block text-label text-slate-600 dark:text-[color:var(--text-muted)] break-words">{v.description}</span>}
                    <span className="block text-caption text-slate-400">
                      {new Date(v.createdAt).toLocaleDateString(dateLocale)}
                      {v.creator?.name ? ` · ${v.creator.name}` : ''}
                    </span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>

        <div className="px-8 py-5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-caption text-slate-500">
            {wouldRemoveAll ? t('versions.keepOne') : t('versions.restoreHint')}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => !isPending && onClose()} disabled={isPending}
              className="h-10 px-4 rounded-full text-label font-medium text-slate-500 hover:text-brand-dark disabled:opacity-50">
              {t('common.close')}
            </button>
            {anyDeletable && (
              <button type="button" onClick={removeSelected} disabled={!selected.size || wouldRemoveAll || isPending}
                className="h-10 px-4 rounded-full inline-flex items-center gap-2 text-label font-medium text-white bg-[color:var(--danger)] hover:opacity-90 disabled:opacity-40">
                {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                {t('versions.deleteSelected', { count: selected.size })}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
