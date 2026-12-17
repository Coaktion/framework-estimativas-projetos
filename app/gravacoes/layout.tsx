import { redirect } from 'next/navigation';
import { getRecordingsUser } from '@/lib/recordings-server';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Gravações · Aktie Now Tool Center',
  description: 'Vídeos de reuniões anteriores com clientes, para consulta.',
};

export default async function RecordingsLayout({ children }: { children: React.ReactNode }) {
  if (!(await getRecordingsUser())) redirect('/');
  return <>{children}</>;
}
