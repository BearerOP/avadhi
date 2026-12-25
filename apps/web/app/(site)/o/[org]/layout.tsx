import RequireSession from "../../../../components/auth/RequireSession";
import AppShell from "../../../../components/app/AppShell";
import OrgGate from "../../../../components/org/OrgGate";

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireSession>
      <OrgGate>
        <AppShell>{children}</AppShell>
      </OrgGate>
    </RequireSession>
  );
}
