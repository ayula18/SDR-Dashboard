import DashboardShell from '@/components/DashboardShell';
import UsageBeacon from '@/components/UsageBeacon';
import { currentUser } from '@/lib/current-user';

export default async function DashboardLayout({ children }) {
  const user = await currentUser();
  return (
    <>
      {/* GTM Hub page time. Here rather than the root layout: every signed-in page is under this one, /login is not. */}
      <UsageBeacon />
      <DashboardShell user={user}>{children}</DashboardShell>
    </>
  );
}
