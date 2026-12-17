'use client';

/**
 * Admin › Usuários › Permissões por segmento (lib/segments.ts). Cada linha é
 * uma permissão; cada coluna, um segmento. Nas ÁREAS, cada célula é um nível:
 * Nenhum (some e a API recusa), Só leitura (vê, sem escrita) ou Total. As
 * capacidades seguem marcar/desmarcar. ADMIN tem sempre tudo: a coluna dele
 * aparece travada. Salvar vale para todo o portal na próxima página que cada
 * pessoa abrir (as permissões viajam na sessão).
 */
import { Fragment, useMemo, useState, useTransition } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Lock, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { saveSegmentPermissionsAction } from '@/app/admin/permissions_actions';
import {
  ACCESS_AREAS, ACCESS_LEVELS, CONFIGURABLE_SEGMENTS, DEFAULT_SEGMENT_PERMISSIONS, SEGMENT_LABEL_KEYS, SEGMENT_SHORT,
  defaultAccessLevels, isAccessArea,
  type AccessArea, type AccessLevel, type AccessLevelMatrix, type ConfigurableSegment,
  type Segment, type SegmentPermission, type SegmentPermissionMatrix,
} from '@/lib/segments';

type Props = {
  initialMatrix: SegmentPermissionMatrix;
  /** Nível de cada segmento nas áreas. */
  initialLevels: AccessLevelMatrix;
  /** Já existe matriz salva (senão, valem os padrões). */
  saved: boolean;
};

/** Ordem e agrupamento das linhas na tela. */
const GROUPS: Array<{ key: string; permissions: SegmentPermission[] }> = [
  { key: 'areas', permissions: ['scopes', 'ae', 'scoping', 'booking', 'folders', 'estudos', 'zdAutoConfig', 'preSalesOps', 'recordings'] },
  { key: 'calculator', permissions: ['aeFullTable', 'aeViewAeEstimates', 'aeViewAll', 'executiveReport'] },
  { key: 'tools', permissions: ['seTools', 'notifications'] },
];

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

const DEFAULT_LEVELS = defaultAccessLevels();

const sameLevels = (a: AccessLevelMatrix, b: AccessLevelMatrix, area: AccessArea) =>
  CONFIGURABLE_SEGMENTS.every((seg) => a[area][seg] === b[area][seg]);

/** Cor do dropdown por nível: dá para ler a grade de longe. */
const LEVEL_CLASS: Record<AccessLevel, string> = {
  NONE: 'border-slate-200 text-slate-400 bg-transparent',
  READ: 'border-amber-300 text-amber-800 bg-amber-50 dark:bg-amber-900/20 dark:text-amber-200',
  FULL: 'border-emerald-300 text-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 dark:text-emerald-200',
};

export default function SegmentPermissionsAdmin({ initialMatrix, initialLevels, saved: initialSaved }: Props) {
  const { t } = useTranslation();
  const [savedMatrix, setSavedMatrix] = useState<SegmentPermissionMatrix>(initialMatrix);
  const [matrix, setMatrix] = useState<SegmentPermissionMatrix>(initialMatrix);
  const [savedLevels, setSavedLevels] = useState<AccessLevelMatrix>(initialLevels);
  const [levels, setLevels] = useState<AccessLevelMatrix>(initialLevels);
  const [saved, setSaved] = useState(initialSaved);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const dirty = useMemo(
    () =>
      (Object.keys(matrix) as SegmentPermission[]).some((key) => !isAccessArea(key) && !sameSet(matrix[key], savedMatrix[key])) ||
      ACCESS_AREAS.some((area) => !sameLevels(levels, savedLevels, area)),
    [matrix, savedMatrix, levels, savedLevels],
  );

  const setLevel = (area: AccessArea, segment: ConfigurableSegment, level: AccessLevel) => {
    setMessage(null);
    setLevels((prev) => ({ ...prev, [area]: { ...prev[area], [segment]: level } }));
  };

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
      const result = await saveSegmentPermissionsAction({ matrix, levels, reset });
      if (!result.ok) {
        setMessage({ tone: 'error', text: t('permissions.saveError') });
        return;
      }
      setSavedMatrix(result.matrix);
      setMatrix(result.matrix);
      setSavedLevels(result.levels);
      setLevels(result.levels);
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
        <table className="w-full min-w-[1080px]">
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
                  const area = isAccessArea(key) ? key : null;
                  const changedFromDefault = area
                    ? !sameLevels(levels, DEFAULT_LEVELS, area)
                    : !sameSet(matrix[key], DEFAULT_SEGMENT_PERMISSIONS[key]);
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
                        {area ? (
                          <span
                            title={t('permissions.adminLocked')}
                            className={`inline-flex items-center justify-center h-8 px-2 rounded-lg border text-caption font-medium cursor-not-allowed opacity-70 ${LEVEL_CLASS.FULL}`}
                          >
                            {t('permissions.level_FULL')}
                          </span>
                        ) : (
                          <input
                            type="checkbox"
                            checked
                            disabled
                            aria-label={`${t(`permissions.perm_${key}`)} — ${t(SEGMENT_LABEL_KEYS.ADMIN)}`}
                            title={t('permissions.adminLocked')}
                            className="w-4 h-4 accent-slate-400 cursor-not-allowed"
                          />
                        )}
                      </td>
                      {CONFIGURABLE_SEGMENTS.map((segment) => (
                        <td key={segment} className={cellClass}>
                          {area ? (
                            <select
                              value={levels[area][segment]}
                              onChange={(e) => setLevel(area, segment, e.target.value as AccessLevel)}
                              disabled={isPending}
                              aria-label={`${t(`permissions.perm_${key}`)} — ${t(SEGMENT_LABEL_KEYS[segment])}`}
                              className={`h-8 w-full min-w-[92px] rounded-lg border px-1.5 text-caption font-medium cursor-pointer outline-none focus:ring-2 focus:ring-brand-primary ${LEVEL_CLASS[levels[area][segment]]}`}
                            >
                              {ACCESS_LEVELS.map((level) => (
                                <option key={level} value={level}>{t(`permissions.level_${level}`)}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="checkbox"
                              checked={matrix[key].includes(segment)}
                              onChange={() => toggle(key, segment)}
                              disabled={isPending}
                              aria-label={`${t(`permissions.perm_${key}`)} — ${t(SEGMENT_LABEL_KEYS[segment])}`}
                              className="w-4 h-4 accent-[color:var(--primary)] cursor-pointer"
                            />
                          )}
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
      <p className="text-caption text-slate-500">{t('permissions.levelsLegend')}</p>
      <p className="text-caption text-slate-500">{t('permissions.footnote')}</p>
    </div>
  );
}

