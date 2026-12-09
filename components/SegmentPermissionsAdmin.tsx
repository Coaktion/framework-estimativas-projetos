'use client';

/**
 * Admin › Usuários › Permissões por segmento: a matriz de quem vê o quê
 * (lib/segments.ts). Cada linha é uma permissão; cada coluna, um segmento.
 * ADMIN tem sempre todas as permissões: a coluna dele aparece marcada e
 * travada. Salvar vale para todo o portal na próxima página que cada pessoa
 * abrir (as permissões viajam na sessão).
 */
import { Fragment, useMemo, useState, useTransition } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Lock, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { saveSegmentPermissionsAction } from '@/app/admin/permissions_actions';
import {
  CONFIGURABLE_SEGMENTS, DEFAULT_SEGMENT_PERMISSIONS, SEGMENT_LABEL_KEYS, SEGMENT_SHORT,
  type Segment, type SegmentPermission, type SegmentPermissionMatrix,
} from '@/lib/segments';

type Props = {
  initialMatrix: SegmentPermissionMatrix;
  /** Já existe matriz salva (senão, valem os padrões). */
  saved: boolean;
};

/** Ordem e agrupamento das linhas na tela. */
const GROUPS: Array<{ key: string; permissions: SegmentPermission[] }> = [
  { key: 'areas', permissions: ['scopes', 'ae', 'scoping', 'booking', 'folders', 'estudos', 'zdAutoConfig', 'preSalesOps'] },
  { key: 'calculator', permissions: ['aeFullTable', 'aeViewAeEstimates', 'aeViewAll', 'executiveReport'] },
  { key: 'tools', permissions: ['seTools', 'notifications'] },
];

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

export default function SegmentPermissionsAdmin({ initialMatrix, saved: initialSaved }: Props) {
  const { t } = useTranslation();
  const [savedMatrix, setSavedMatrix] = useState<SegmentPermissionMatrix>(initialMatrix);
  const [matrix, setMatrix] = useState<SegmentPermissionMatrix>(initialMatrix);
  const [saved, setSaved] = useState(initialSaved);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const dirty = useMemo(
    () => (Object.keys(matrix) as SegmentPermission[]).some((key) => !sameSet(matrix[key], savedMatrix[key])),
    [matrix, savedMatrix],
  );

  const toggle = (key: SegmentPermission, segment: Segment) => {
    setMessage(null);
    setMatrix((prev) => {
      const on = prev[key].includes(segment);
      const next = on ? prev[key].filter((s) => s !== segment) : [...prev[key], segment];
      // Mantém a ordem das colunas.
      return { ...prev, [key]: CONFIGURABLE_SEGMENTS.filter((s) => next.includes(s)) };
    });
  };

  const persist = (reset: boolean) => {
    if (reset && !window.confirm(t('permissions.resetConfirm'))) return;
    setMessage(null);
    startTransition(async () => {
      const result = await saveSegmentPermissionsAction({ matrix, reset });
      if (!result.ok) {
        setMessage({ tone: 'error', text: t('permissions.saveError') });
        return;
      }
      setSavedMatrix(result.matrix);
      setMatrix(result.matrix);
      setSaved(true);
      setMessage({ tone: 'ok', text: t('permissions.saved') });
    });
  };

  const cellClass = 'px-2 py-3 text-center';

  return (
    <div className="bg-white dark:bg-[color:var(--bg-card)] rounded-3xl border border-slate-200 dark:border-[color:var(--border-main)] shadow p-8 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-3xl">
          <h3 className="text-title font-bold text-brand-dark flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" />
            {t('permissions.title')}
          </h3>
          <p className="text-label text-slate-500 mt-1">{t('permissions.intro')}</p>
          {!saved && <p className="text-caption text-amber-700 mt-2">{t('permissions.defaultsNotice')}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => persist(true)}
            disabled={isPending}
            className="h-10 px-4 rounded-full border border-slate-300 text-label font-medium text-brand-dark inline-flex items-center gap-2 disabled:opacity-40"
          >
            <RotateCcw className="w-4 h-4" />
            {t('permissions.reset')}
          </button>
          <button
            type="button"
            onClick={() => persist(false)}
            disabled={isPending || !dirty}
            className="h-10 px-5 rounded-full brand-bg-primary text-brand-ink text-label font-medium inline-flex items-center gap-2 disabled:opacity-40"
          >
            {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            {t('common.save')}
          </button>
        </div>
      </div>

      {message && (
        <p role="status" className={`text-label ${message.tone === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>
      )}
      {dirty && !message && <p className="text-caption text-amber-700">{t('permissions.unsaved')}</p>}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-[color:var(--border-main)]">
              <th className="text-left px-3 py-2 text-caption font-medium text-slate-500">{t('permissions.colPermission')}</th>
              <th className="px-2 py-2 text-caption font-medium text-slate-500" title={t(SEGMENT_LABEL_KEYS.ADMIN)}>
                <span className="inline-flex items-center gap-1">{SEGMENT_SHORT.ADMIN}<Lock className="w-3 h-3" aria-hidden /></span>
              </th>
              {CONFIGURABLE_SEGMENTS.map((segment) => (
                <th key={segment} className="px-2 py-2 text-caption font-medium text-slate-500" title={t(SEGMENT_LABEL_KEYS[segment])}>
                  {SEGMENT_SHORT[segment]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GROUPS.map((group) => (
              <Fragment key={group.key}>
                <tr>
                  <td colSpan={CONFIGURABLE_SEGMENTS.length + 2} className="pt-5 pb-1 px-3 text-caption font-bold text-slate-400">
                    {t(`permissions.group_${group.key}`)}
                  </td>
                </tr>
                {group.permissions.map((key) => {
                  const changedFromDefault = !sameSet(matrix[key], DEFAULT_SEGMENT_PERMISSIONS[key]);
                  return (
                    <tr key={key} className="border-b border-slate-100 dark:border-[color:var(--border-main)] align-top">
                      <td className="px-3 py-3">
                        <span className="block text-label font-medium text-brand-dark">
                          {t(`permissions.perm_${key}`)}
                          {changedFromDefault && (
                            <span className="ml-2 text-caption font-normal text-amber-700">{t('permissions.customized')}</span>
                          )}
                        </span>
                        <span className="block text-caption text-slate-500">{t(`permissions.permHint_${key}`)}</span>
                      </td>
                      <td className={cellClass}>
                        <input
                          type="checkbox"
                          checked
                          disabled
                          aria-label={`${t(`permissions.perm_${key}`)} — ${t(SEGMENT_LABEL_KEYS.ADMIN)}`}
                          title={t('permissions.adminLocked')}
                          className="w-4 h-4 accent-slate-400 cursor-not-allowed"
                        />
                      </td>
                      {CONFIGURABLE_SEGMENTS.map((segment) => (
                        <td key={segment} className={cellClass}>
                          <input
                            type="checkbox"
                            checked={matrix[key].includes(segment)}
                            onChange={() => toggle(key, segment)}
                            disabled={isPending}
                            aria-label={`${t(`permissions.perm_${key}`)} — ${t(SEGMENT_LABEL_KEYS[segment])}`}
                            className="w-4 h-4 accent-[color:var(--primary)] cursor-pointer"
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-caption text-slate-500">{t('permissions.footnote')}</p>
    </div>
  );
}

