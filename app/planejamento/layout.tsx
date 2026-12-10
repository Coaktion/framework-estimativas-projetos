import { redirect } from 'next/navigation';
import { usuarioAtual } from '@/lib/psops/lib/auth';
import { canAccessPlanejamento } from '@/lib/planejamento';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Planejamento · Aktie Now Tool Center',
  description: 'Kanban das iniciativas internas do time de pré-vendas.',
};

export default async function PlanejamentoLayout({ children }: { children: React.ReactNode }) {
  const usuario = await usuarioAtual();
  if (!usuario) redirect('/login');
  if (!canAccessPlanejamento({ isAdmin: usuario.admin, role: usuario.papel, permissions: usuario.permissoes })) redirect('/');
  return <>{children}</>;
}
