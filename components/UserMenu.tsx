'use client';

import { useSession, signOut } from "next-auth/react";
import { LogOut, ChevronDown, LogIn, User as UserIcon, Eye, Check, Loader2 } from "lucide-react";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import UserAvatar from "@/components/UserAvatar";
import { useTranslation } from "react-i18next";
import { setViewAsAction } from "@/app/view-as/actions";
import { CONFIGURABLE_SEGMENTS, SEGMENT_LABEL_KEYS, SEGMENT_SHORT } from "@/lib/segments";

export default function UserMenu() {
  const { data: session, status } = useSession();
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const { t } = useTranslation();
  const [switching, setSwitching] = useState<string | null>(null);

  // "Ver como" (lib/view-as.ts): troca o segmento simulado e recarrega a
  // página, para menu, permissões e dados virem já com o segmento novo.
  const viewAs = async (segment: string | null) => {
    setSwitching(segment ?? 'ADMIN');
    const result = await setViewAsAction(segment).catch(() => null);
    if (result?.ok) window.location.reload();
    else setSwitching(null);
  };

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Show a "Sign In" button if no session is present
  if (status === "unauthenticated" || !session?.user) {
    return (
      <Link 
        href="/login"
        className="inline-flex items-center gap-2 h-9 px-4 rounded-full brand-bg-primary hover:bg-[color:var(--primary-hover)] transition-colors"
      >
        <LogIn className="w-4 h-4" />
        <span className="text-label font-medium">{t('userMenu.signIn')}</span>
      </Link>
    );
  }

  return (
    <div className="relative" ref={menuRef}>
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2.5 h-10 pl-1 pr-2.5 rounded-full border border-slate-200 bg-white hover:border-slate-400 transition-colors"
        aria-expanded={isOpen}
      >
        <UserAvatar
          name={session.user.name}
          email={session.user.email}
          picture={session.user.image}
          className="w-8 h-8 rounded-full text-label"
          px={64}
        />
        <div className="hidden lg:flex flex-col items-start leading-tight">
          <span className="text-label font-medium text-brand-dark">
            {session.user.name?.split(' ')[0] || t('userMenu.user')}
          </span>
          <span className="text-caption text-slate-500">
            {session.user.role || t('userMenu.member')}
          </span>
        </div>
        <ChevronDown className={`w-4 h-4 text-slate-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 z-[60] animate-in fade-in zoom-in-95 duration-200 origin-top-right">
          <div className="px-3 py-2.5 border-b border-slate-200 mb-1">
            <p className="text-caption text-slate-500">{t('userMenu.signedInAs')}</p>
            <p className="text-label font-medium text-brand-dark truncate mt-0.5">{session.user.email}</p>
          </div>
          
          <Link
            href="/profile"
            onClick={() => setIsOpen(false)}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-brand-dark hover:bg-slate-100 transition-colors"
          >
            <UserIcon className="w-4 h-4" />
            <span className="text-body font-medium">{t('userMenu.profile')}</span>
          </Link>

          {(session.user as any).realIsAdmin && (
            <div className="mt-1 border-t border-slate-200 pt-2">
              <p className="px-3 pb-1 text-caption font-medium text-slate-500 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5" />
                {t('viewAs.menuTitle')}
              </p>
              <p className="px-3 pb-2 text-caption text-slate-400">{t('viewAs.menuHint')}</p>
              <div className="grid grid-cols-3 gap-1 px-2 pb-2">
                <button
                  type="button"
                  onClick={() => viewAs(null)}
                  disabled={Boolean(switching)}
                  title={t('segment.admin')}
                  className={`h-8 rounded-lg text-caption font-medium inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-60 ${
                    !(session.user as any).viewAs ? 'brand-bg-primary text-brand-ink' : 'border border-slate-200 text-brand-dark hover:bg-slate-100'
                  }`}
                >
                  {switching === 'ADMIN' ? <Loader2 className="w-3 h-3 animate-spin" /> : !(session.user as any).viewAs && <Check className="w-3 h-3" />}
                  {SEGMENT_SHORT.ADMIN}
                </button>
                {CONFIGURABLE_SEGMENTS.map((segment) => {
                  const active = (session.user as any).viewAs === segment;
                  return (
                    <button
                      key={segment}
                      type="button"
                      onClick={() => viewAs(segment)}
                      disabled={Boolean(switching) || active}
                      title={t(SEGMENT_LABEL_KEYS[segment])}
                      className={`h-8 rounded-lg text-caption font-medium inline-flex items-center justify-center gap-1 transition-colors disabled:opacity-60 ${
                        active ? 'brand-bg-primary text-brand-ink' : 'border border-slate-200 text-brand-dark hover:bg-slate-100'
                      }`}
                    >
                      {switching === segment ? <Loader2 className="w-3 h-3 animate-spin" /> : active && <Check className="w-3 h-3" />}
                      {SEGMENT_SHORT[segment]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button 
            onClick={async () => {
              // Sem redirect do NextAuth (que usa NEXTAUTH_URL e pode apontar para
              // outro ambiente): volta para o /login do próprio site, como o login faz.
              await signOut({ redirect: false });
              window.location.href = '/login';
            }}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[color:var(--danger)] hover:bg-slate-100 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span className="text-body font-medium">{t('userMenu.signOut')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
