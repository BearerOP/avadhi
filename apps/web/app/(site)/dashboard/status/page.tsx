import type { Metadata } from "next";
import RequireSession from "../../../../components/auth/RequireSession";
import StatusPageEditor from "../../../../components/status/StatusPageEditor";

export const metadata: Metadata = { title: "Status page" };

export default function StatusSettingsPage() {
  return (
    <RequireSession>
      <StatusPageEditor />
    </RequireSession>
  );
}
