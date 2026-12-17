'use client';

/**
 * "Meus agendamentos": o que a pessoa agendou com um SE (próximos e
 * anteriores), com Meet e cancelar. Aparece na tela do SE (/booking) e, para
 * quem não é SE, direto em /booking/book.
 */
import Link from 'next/link';
import { useState, useTransition } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarClock, Video, X } from 'lucide-react';
import { DATE_LOCALE, normalizeLanguage } from '@/app/i18n/settings';
import { useAppRouter } from '@/components/AppBlockingLoader';
import { Banner, Button, CARD, errorText } from '@/components/booking/ui';
import { cancelMyBookingAction } from './actions';

export type MyBooking = {
  group: string;
  title: string;
  typeName: string;
  hostName: string;
  multi: boolean;
  starts: string[];
  end: string;
  meetLink: string | null;
  cancelledAt: string | null;
};

export default function MyBookings({ bookings, upcomingReceived = 0 }: { bookings: MyBooking[]; upcomingReceived?: number }) {
  const { t, i18n } = useTranslation();
  const router = useAppRouter();
  const locale = DATE_LOCALE[normalizeLanguage(i18n.language)];
  const [pending, startTransition] = useTransition();
  const [busyGroup, setBusyGroup] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fmt = (iso: string) => new Intl.DateTimeFormat(locale, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  const now = Date.now();
  const upcoming = bookings.filter((b) => new Date(b.end).getTime() >= now);
  const past = bookings.filter((b) => new Date(b.end).getTime() < now).reverse();

  const cancel = (b: MyBooking) => {
    if (!window.confirm(t('booking.home.cancelConfirm', { title: b.title }))) return;
    setBusyGroup(b.group);
    setError(null);
    startTransition(async () => {
      const res = await cancelMyBookingAction(b.group);
      setBusyGroup(null);
      if (!res.ok) setError(errorText(t, res));
      else router.refresh();
    });
  };

  const row = (b: MyBooking) => (
    <li key={b.group} className="flex flex-col sm:flex-row sm:items-center gap-3 py-4 border-t border-slate-200 first:border-t-0">
      <div className="min-w-0 flex-1">
        <p className={`font-medium text-brand-dark ${b.cancelledAt ? 'line-through text-slate-400' : ''}`}>{b.title}</p>
        <p className="text-label text-slate-500">
          {b.hostName} · {b.typeName}
          {b.multi && ` · ${t('booking.home.multiHold')}`}
        </p>
        <p className="text-label text-slate-500 tabular-nums" suppressHydrationWarning>{b.starts.map(fmt).join(' · ')}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {b.cancelledAt ? (
          <span className="text-caption font-medium text-slate-500 bg-slate-100 rounded-full px-2.5 py-1">{t('booking.home.cancelled')}</span>
        ) : (
          <>
            {b.meetLink && new Date(b.end).getTime() >= now && (
              <a href={b.meetLink} target="_blank" rel="noopener noreferrer" className="h-9 px-3.5 rounded-full border border-slate-300 bg-white text-label font-medium text-brand-dark inline-flex items-center gap-2 hover:border-slate-400">
                <Video className="w-4 h-4" /> Meet
              </a>
            )}
            {new Date(b.end).getTime() >= now && (
              <Button size="sm" variant="danger" busy={pending && busyGroup === b.group} onClick={() => cancel(b)}>
                <X className="w-4 h-4" /> {t('booking.home.cancel')}
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );

  return (
      <section className={`${CARD} p-6`}>
        <div className="flex flex-wrap items-baseline justify-between gap-3 mb-2">
          <h2 className="text-title font-bold text-brand-dark inline-flex items-center gap-2">
            <CalendarClock className="w-5 h-5" /> {t('booking.home.myBookings')}
          </h2>
          {upcomingReceived > 0 && (
            <Link href="/booking/rules?tab=bookings" className="text-label font-medium text-brand-dark hover:underline decoration-[color:var(--primary)] decoration-2 underline-offset-[3px]">
              {t('booking.home.receivedLink', { count: upcomingReceived })}
            </Link>
          )}
        </div>
        {error && <div className="mb-3"><Banner tone="error">{error}</Banner></div>}
        {upcoming.length === 0 ? (
          <p className="text-body text-slate-500 py-6">{t('booking.home.noBookings')}</p>
        ) : (
          <ul>{upcoming.map(row)}</ul>
        )}
        {past.length > 0 && (
          <details className="mt-4">
            <summary className="text-label font-medium text-slate-500 cursor-pointer">{t('booking.home.pastBookings', { count: past.length })}</summary>
            <ul className="mt-2">{past.map(row)}</ul>
          </details>
        )}
      </section>
  );
}
