import type { Metadata } from "next";
import RequireSession from "../../../components/auth/RequireSession";
import SetupOrg from "../../../components/org/SetupOrg";

export const metadata: Metadata = { title: "New organization" };

export default function SetupPage() {
  return (
    <RequireSession>
      <SetupOrg />
    </RequireSession>
  );
}
