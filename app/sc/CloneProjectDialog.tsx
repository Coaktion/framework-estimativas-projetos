'use client';

import { useState, useTransition } from 'react';
import type { FormEvent } from 'react';
import { X, Loader2, Copy, Lock, Globe, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAppRouter } from '@/components/AppBlockingLoader';
import { cloneProjectAction, type ProjectVisibility } from './actions';

/** As 3 opções de visibilidade de um projeto de Estimativas, com ícone e dica. */
export function useVisibilityOptions() {
  const { t } = useTranslation();
  return [
    { value: 'private' as const, label: t('visibility.private'), hint: t('visibility.privateHint'), Icon: Lock },
    { value: 'public' as const, label: t('visibility.public'), hint: t('visibility.publicHint'), Icon: Users },
    { value: 'public_clone_only' as const, label: t('visibility.cloneOnly'), hint: t('visibility.cloneOnlyHint'), Icon: Globe },
  ];
}

export function visibilityOf(p: { isPrivate: boolean; othersCanEdit?: boolean | null }): ProjectVisibility {
  if (p.isPrivate) return 'private';
  return p.othersCanEdit === false ? 'public_clone_only' : 'public';
}

/** Lista de opções em rádio (usada no clone e no seletor do dono). */
export function VisibilityRadios({ value, onChange, disabled, name }: {
  value: ProjectVisibility;
  onChange: (v: ProjectVisibility) => void;
  disabled?: boolean;
  name: string;
}) {
  const options = useVisibilityOptions();
  return (
    <div role="radiogroup" className="space-y-2">
      {options.map(({ value: v, label, hint, Icon }) => (
        <label
          key={v}
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
            value === v
              ? 'border-brand-primary bg-[color:var(--accent-tint)]'
              : 'border-slate-200 dark:border-[color:var(--border-main)] hover:border-slate-400'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        >
          <input
            type="radio"
            name={name}
            value={v}
            checked={value === v}
            disabled={disabled}
            onChange={() => onChange(v)}
            className="mt-1 accent-[color:var(--primary)]"
          />
          <Icon className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />
          <span className="min-w-0">
            <span className="block text-label font-medium text-brand-dark dark:text-[color:var(--text-main)]">{label}</span>
            <span className="block text-caption text-slate-500 dark:text-[color:var(--text-muted)]">{hint}</span>
          </span>
        </label>
      ))}
    </div>
  );
}

/**
 * Modal "Clonar projeto": cria um projeto NOVO do usuário a partir de uma
 * versão de um projeto que ele pode ver (o original não muda).
 */
export default function CloneProjectDialog({ project, version, onClose }: {
  project: { id: number; name: string };
  version: { id: number; ordinal: number };
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const router = useAppRouter();
  const [name, setName] = useState(t('clone.defaultName', { name: project.name }));
  const [visibility, setVisibility] = useState<ProjectVisibility>('private');
  const [isPending, startTransition] = useTransition();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isPending || !name.trim()) return;
    startTransition(async () => {
      try {
        const r = await cloneProjectAction({ projectId: project.id, versionId: version.id, name, visibility });
        if (r?.ok) router.push(`/sc/project/${r.projectId}`);
      } catch (err) {
        console.error(err);
        alert(t('clone.failed'));
      }
    });
  };

  return (
    <div
      className="fixed inset-0 bg-[rgb(3_14_1/0.8)] backdrop-blur-md flex items-center justify-center z-[70] p-4"
      onClick={(e) => { if (!isPending && e.target === e.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-labelledby="clone-project-title"
        className="bg-white dark:bg-[color:var(--bg-card)] dark:border dark:border-[color:var(--border-main)] rounded-3xl shadow-2xl max-w-md w-full overflow-hidden border border-white/20">
        <div className="px-8 pt-8 flex justify-between items-start gap-4">
          <div className="min-w-0">
            <h3 id="clone-project-title" className="text-brand-dark font-heading text-section">{t('clone.title')}</h3>
            <p className="text-slate-500 text-body mt-1 break-words">{t('clone.subtitle', { name: project.name, version: `V${version.ordinal}` })}</p>
          </div>
          <button type="button" onClick={() => !isPending && onClose()} disabled={isPending}
            className="text-slate-500 hover:text-brand-dark p-1 disabled:opacity-50" aria-label={t('common.close')}>
            <X className="w-6 h-6 shrink-0" />
          </button>
        </div>
        <form onSubmit={submit} className="p-8 space-y-6">
          <div className="space-y-2">
            <label htmlFor="clone-name" className="block text-label font-medium text-brand-dark">{t('clone.nameLabel')}</label>
            <input id="clone-name" type="text" value={name} maxLength={120} required autoFocus disabled={isPending}
              onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()}
              className="w-full bg-slate-50 dark:bg-[color:var(--bg-input)] dark:text-[color:var(--text-main)] dark:border-[color:var(--border-main)] border border-slate-300 rounded-[10px] px-4 h-11 text-body focus:ring-2 focus:ring-brand-primary outline-none" />
          </div>
          <div className="space-y-2">
            <span className="block text-label font-medium text-brand-dark">{t('clone.visibilityLabel')}</span>
            <VisibilityRadios name="clone-visibility" value={visibility} onChange={setVisibility} disabled={isPending} />
          </div>
          <p className="text-caption text-slate-500">{t('clone.linksNote')}</p>
          <div className="flex flex-col gap-3">
            <button type="submit" disabled={isPending || !name.trim()}
              className="w-full brand-bg-primary text-brand-ink py-4 rounded-2xl text-label font-medium btn-premium disabled:opacity-50 flex items-center justify-center gap-2">
              {isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}
              {t('clone.submit')}
            </button>
            <button type="button" onClick={() => !isPending && onClose()} disabled={isPending}
              className="w-full py-3 text-label font-medium text-slate-400 hover:text-brand-dark disabled:opacity-50">
              {t('common.cancel')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
