'use client';

/**
 * Faixa fixa enquanto um admin usa o "Ver como" (lib/view-as.ts): mostra o
 * segmento simulado e sai da simulação. Fica fora do menu Admin de propósito:
 * o segmento simulado normalmente não vê o Admin.
 */
import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslation } from 'react-i18next';
import { Eye, Loader2, X } from 'lucide-react';
import { setViewAsAction } from '@/app/view-as/actions';
import { SEGMENT_LABEL_KEYS, type Segment } from '@/lib/segments';

export default function ViewAsBanner() {
  const { data: session } = useSession();
  const { t } = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const viewAs = (session?.user as any)?.viewAs as Segment | undefined;
  if (!viewAs) return null;

  const leave = async () => {
    setLeaving(true);
    await setViewAsAction(null).catch(() => null);
    window.location.reload();
  };

  return (
    <div role="status" className="sticky top-[68px] z-40 border-b border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-900/30 dark:text-amber-100">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 sm:px-6 lg:px-10">
        <Eye className="h-4 w-4 shrink-0" />
        <span className="text-label font-medium">
          {t('viewAs.banner', { segment: t(SEGMENT_LABEL_KEYS[viewAs]) })}
        </span>
        <span className="text-caption opacity-80">{t('viewAs.bannerHint')}</span>
        <button
          type="button"
          onClick={leave}
          disabled={leaving}
          className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-400 bg-white px-3 text-caption font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-60 dark:bg-transparent dark:text-amber-100"
        >
          {leaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
          {t('viewAs.exit')}
        </button>
      </div>
    </div>
  );
}
