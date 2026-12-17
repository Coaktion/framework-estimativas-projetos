'use client';

import Link from 'next/link';
import { useTranslation } from 'react-i18next';
import { CalendarPlus, ChevronRight, Settings2 } from 'lucide-react';
import { Banner, CARD, PageHeader } from '@/components/booking/ui';
import MyBookings, { type MyBooking } from './MyBookings';

export type { MyBooking } from './MyBookings';

type Status = { configured: boolean; connected: boolean; googleEmail: string | null; accepting: boolean; upcomingReceived: number };

export default function BookingHomeClient({ status, bookings }: { status: Status; bookings: MyBooking[] }) {
  const { t } = useTranslation();


  const rulesMeta = !status.connected
    ? t('booking.home.rulesNotConnected')
    : !status.accepting
      ? t('booking.home.rulesPaused')
      : t('booking.home.rulesConnected', { email: status.googleEmail });

  return (
    <div className="space-y-10">
      <PageHeader title="" accent={t('nav.booking')} subtitle={t('booking.home.subtitle')} />

      {!status.configured && <Banner tone="warn">{t('booking.home.notConfigured')}</Banner>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Link href="/booking/book" className={`group ${CARD} p-7 flex flex-col gap-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:border-slate-300`}>
          <span className="w-11 h-11 rounded-xl bg-brand-soft text-brand-soft-fg flex items-center justify-center">
            <CalendarPlus className="w-[22px] h-[22px]" />
          </span>
          <h2 className="text-title font-bold text-brand-dark">{t('booking.home.bookTitle')}</h2>
          <p className="text-body text-slate-500">{t('booking.home.bookDesc')}</p>
          <span className="mt-auto flex items-center justify-between text-label font-medium">
            <span className="text-slate-500">{t('booking.home.bookMeta')}</span>
            <ChevronRight className="w-4 h-4 text-brand-dark transition-transform duration-200 group-hover:translate-x-1" />
          </span>
        </Link>
        <Link href="/booking/rules" className={`group ${CARD} p-7 flex flex-col gap-3.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:border-slate-300`}>
          <span className="w-11 h-11 rounded-xl bg-brand-soft text-brand-soft-fg flex items-center justify-center">
            <Settings2 className="w-[22px] h-[22px]" />
          </span>
          <h2 className="text-title font-bold text-brand-dark">{t('booking.home.rulesTitle')}</h2>
          <p className="text-body text-slate-500">{t('booking.home.rulesDesc')}</p>
          <span className="mt-auto flex items-center justify-between gap-3 text-label font-medium">
            <span className={`min-w-0 truncate ${status.connected && status.accepting ? 'text-slate-500' : 'text-amber-700'}`}>{rulesMeta}</span>
            <ChevronRight className="w-4 h-4 shrink-0 text-brand-dark transition-transform duration-200 group-hover:translate-x-1" />
          </span>
        </Link>
      </div>

      <MyBookings bookings={bookings} upcomingReceived={status.upcomingReceived} />
    </div>
  );
}
