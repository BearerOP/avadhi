import RequireSession from "../../../../components/auth/RequireSession";
import OrgGate from "../../../../components/org/OrgGate";

export default function OrgLayout({ children }: { children: React.ReactNode }) {
  return (
    <RequireSession>
      <OrgGate>{children}</OrgGate>
    </RequireSession>
  );
}
