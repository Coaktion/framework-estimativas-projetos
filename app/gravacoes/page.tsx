import { redirect } from 'next/navigation';
import { getRecordingsUser, listRecordings } from '@/lib/recordings-server';
import RecordingsClient from './RecordingsClient';

export default async function RecordingsPage() {
  const user = await getRecordingsUser();
  if (!user) redirect('/');
  const recordings = await listRecordings();
  return <RecordingsClient recordings={recordings} canWrite={user.level === 'FULL'} />;
}
