'use client';

/**
 * Peças comuns do ZD Auto Config: estilos (mesmo vocabulário visual das demais
 * telas do Tool Center), o tipo do ambiente e o seletor de ambiente.
 */
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Lock, Users } from 'lucide-react';

export type Env = {
  id: string;
  nome: string;
  subdomain: string;
  auth: 'token' | 'oauth';
  email?: string | null;
  client_id?: string | null;
  dono?: string | null;
  compartilhado: boolean;
  pode_editar: boolean;
  /** Excluir demo: dono do ambiente ou ADMIN. */
  pode_excluir_demo: boolean;
};

export const card =
  'bg-white dark:bg-[color:var(--bg-card-solid)] rounded-3xl border border-slate-300 dark:border-[color:var(--border-main)] shadow-xl';
export const cardHead =
  'px-8 py-5 border-b border-slate-100 dark:border-[color:var(--border-main)] flex items-center gap-4';
export const iconBox = 'w-10 h-10 rounded-2xl brand-bg-primary flex items-center justify-center text-brand-ink shadow-lg shrink-0';
export const h2 = 'text-brand-dark dark:text-[color:var(--text-main)] text-title font-bold';
export const sub = 'text-label font-medium text-slate-400 dark:text-[color:var(--text-muted)] mt-0.5';
export const label = 'block text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)] ml-1 mb-2';
export const input =
  'w-full bg-slate-50 dark:bg-[color:var(--bg-input-solid)] border border-slate-200 dark:border-[color:var(--border-main)] text-brand-dark dark:text-[color:var(--text-main)] rounded-2xl px-4 py-3 text-body font-bold outline-none focus:ring-2 focus:ring-brand-primary/20 focus:border-brand-primary transition-all placeholder:text-slate-300 dark:placeholder:text-[color:var(--text-muted)] disabled:opacity-50 dark:[color-scheme:dark] [&_option]:bg-white [&_option]:text-slate-800 dark:[&_option]:bg-[color:var(--bg-input-solid)] dark:[&_option]:text-[color:var(--text-main)] [&_optgroup]:bg-white dark:[&_optgroup]:bg-[color:var(--bg-card-solid)] [&_optgroup]:text-slate-500 dark:[&_optgroup]:text-[color:var(--text-muted)]';
export const btn =
  'inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-label font-medium transition-all disabled:opacity-40 disabled:cursor-not-allowed';
export const btnPrimary = `${btn} brand-bg-primary text-brand-ink btn-premium`;
export const btnGhost = `${btn} bg-slate-50 dark:bg-[color:var(--bg-input-solid)] text-slate-500 dark:text-[color:var(--text-muted)] border border-slate-200 dark:border-[color:var(--border-main)] hover:text-brand-primary`;
export const btnDanger = `${btn} bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-300 border border-red-100 dark:border-red-500/30 hover:bg-red-100`;
export const pill =
  'inline-flex items-center px-3 py-1 rounded-xl text-label font-medium bg-slate-50 dark:bg-[color:var(--bg-input-solid)] border border-slate-200 dark:border-[color:var(--border-main)] text-slate-500 dark:text-[color:var(--text-muted)]';
export const muted = 'text-label text-slate-500 dark:text-[color:var(--text-muted)]';
export const detail = 'text-body leading-relaxed text-slate-600 dark:text-[color:var(--text-muted)]';

/* -------------------------------------------------------------------------- */
/*  Seletor de ambiente (lista própria: o <select> nativo não segue o tema)    */
/* -------------------------------------------------------------------------- */

export function EnvPicker({ value, onChange, placeholder, groups, showOwner }: {
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  groups: { label: string; envs: Env[] }[];
  showOwner: (e: Env) => boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const all = groups.flatMap((g) => g.envs);
  const sel = all.find((e) => e.id === value) || null;

  useEffect(() => {
    if (!open) return;
    const fora = (ev: MouseEvent) => { if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [open]);

  const pick = (id: string) => { onChange(id); setOpen(false); };

  return (
    <div ref={ref} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`${input} flex items-center justify-between gap-3 text-left`}
      >
        <span className={`truncate ${sel ? '' : 'text-slate-400 dark:text-[color:var(--text-muted)] font-normal'}`}>
          {sel ? (
            <>
              {sel.nome} <span className="font-normal text-slate-400 dark:text-[color:var(--text-muted)]">({sel.subdomain})</span>
            </>
          ) : placeholder}
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          style={{ backgroundColor: 'var(--bg-card-solid)' }}
          className="absolute z-50 mt-2 w-full max-h-80 overflow-auto rounded-2xl border border-slate-200 dark:border-[color:var(--border-main)] shadow-2xl p-2"
        >
          {all.length === 0 && <p className={`${muted} px-3 py-2`}>—</p>}
          {groups.filter((g) => g.envs.length > 0).map((g) => (
            <div key={g.label} className="py-1">
              <p className="px-3 pt-1 pb-1.5 text-caption font-medium text-slate-400 dark:text-[color:var(--text-muted)]">
                {g.label}
              </p>
              {g.envs.map((e) => {
                const ativo = e.id === value;
                return (
                  <button
                    key={e.id}
                    type="button"
                    role="option"
                    aria-selected={ativo}
                    onClick={() => pick(e.id)}
                    className={`w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-body transition-colors ${
                      ativo
                        ? 'bg-[rgba(43,221,102,0.14)] text-brand-dark dark:text-[color:var(--text-main)]'
                        : 'text-brand-dark dark:text-[color:var(--text-main)] hover:bg-slate-50 dark:hover:bg-[color:var(--bg-input-solid)]'
                    }`}
                  >
                    {e.compartilhado
                      ? <Users className="w-3.5 h-3.5 shrink-0 text-brand-primary" />
                      : <Lock className="w-3.5 h-3.5 shrink-0 text-slate-400" />}
                    <span className="font-bold truncate">{e.nome}</span>
                    <span className="text-label text-slate-400 dark:text-[color:var(--text-muted)] truncate">
                      {e.subdomain}{showOwner(e) ? ` · ${e.dono}` : ''}
                    </span>
                    {ativo && <Check className="w-4 h-4 ml-auto shrink-0 text-brand-primary" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
