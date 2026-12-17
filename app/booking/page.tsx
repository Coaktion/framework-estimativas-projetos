import prisma from '@/lib/prisma';
import { redirect } from 'next/navigation';
import { getBookingUser, isConnected, loadHost, loadMyBookings } from '@/lib/booking/server';
import { googleConfigured } from '@/lib/booking/google';
import BookingHomeClient from './BookingHomeClient';

export default async function BookingPage() {
  const user = (await getBookingUser())!;
  // Quem não é SE só agenda com um SE: abre direto na escolha do SE.
  if (!user.isHost) redirect('/booking/book');
  const [row, bookings, received] = await Promise.all([
    loadHost(user.id),
    loadMyBookings(user.id),
    prisma.bookingRecord.count({ where: { hostId: user.id, lastEnd: { gte: new Date() } } }),
  ]);

  return (
    <BookingHomeClient
      status={{
        configured: googleConfigured(),
        connected: isConnected(row),
        googleEmail: row?.googleEmail || null,
        accepting: row ? row.accepting : true,
        upcomingReceived: received,
      }}
      bookings={bookings}
    />
  );
}
