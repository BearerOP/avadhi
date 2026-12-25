"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Plus, UserMinus } from "lucide-react";
import { toast } from "sonner";
import { send } from "../../lib/api";
import { timeAgo } from "../../lib/format";
import { ORG_ROLES, orgRoleName, teamRoleName, useOrg, useOrgSlug, useOrgs, type OrgRole, type PeopleDto } from "../../lib/org";
import { useNow } from "../../lib/use-data";
import { SettingsPage, type Frame } from "../app/Settings";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import Avatar from "../ui/Avatar";
import Menu from "../ui/Menu";
import { Select } from "../ui/Select";
import { button } from "../ui/styles";
import InviteDialog from "./InviteDialog";

export const failed = (error: unknown) => toast.error(error instanceof Error ? error.message : "Something went wrong. Try again.");

export default function Members({ people, onChanged, frame }: { people: PeopleDto; onChanged: () => Promise<unknown>; frame: Frame }) {
  const slug = useOrgSlug();
  const org = useOrg();
  const orgs = useOrgs();
  const router = useRouter();
  const now = useNow();
  const [inviting, setInviting] = useState(false);
  const [removing, setRemoving] = useState<PeopleDto["members"][number] | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const leaving = removing !== null && removing.id === people.me;

  const mayInvite = people.canManage || people.teams.some((team) => team.canManage);
  const owners = people.members.filter((member) => member.role === "OWNER").length;

  const run = async (key: string, work: () => Promise<unknown>, done: string) => {
    setPending(key);
    try {
      await work();
      await onChanged();
      toast.success(done);
    } catch (error) {
      failed(error);
    } finally {
      setPending(null);
    }
  };

  return (
    <SettingsPage
      {...frame}
      actions={
        mayInvite && (
          <button type="button" className={button.primary} onClick={() => setInviting(true)}>
            <Plus />
            Invite
          </button>
        )
      }
    >
      <h2 className="mb-3 text-[15px] font-semibold">
        Members <span className="ml-1 text-sm font-normal tabular-nums text-muted-foreground">{people.members.length}</span>
      </h2>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
        {people.members.map((member) => {
          const teams = people.teams.flatMap((team) => {
            const role = team.members.find((entry) => entry.id === member.id)?.role;
            return role ? [`${team.name} (${teamRoleName(role)})`] : [];
          });
          // Only an owner touches owners, and the last one stays.
          const editable = people.canManage && (member.role !== "OWNER" || (people.canOwn && owners > 1));
          return (
            <li key={member.id} className="flex items-center gap-3 px-4 py-3">
              <Avatar name={member.name} email={member.email} image={member.image} className="size-9 text-xs" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={member.name ?? member.email}>
                  {member.name || member.email}
                  {member.id === people.me && <span className="ml-1.5 font-normal text-muted-foreground">you</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground" title={`${member.email}${teams.length ? ` · ${teams.join(", ")}` : ""}`}>
                  {member.email}
                  {teams.length > 0 && ` · ${teams.join(", ")}`}
                </p>
              </div>
              {editable ? (
                <>
                  <Select
                    aria-label={`Role of ${member.name || member.email}`}
                    value={member.role}
                    disabled={pending === member.id}
                    options={ORG_ROLES.filter((role) => role.value !== "OWNER" || people.canOwn)}
                    onChange={(role: OrgRole) => {
                      if (role === member.role) return;
                      void run(
                        member.id,
                        async () => {
                          await send("PATCH", `/org/${slug}/members/${member.id}`, { role });
                          // The sidebar and the settings go by one's own role.
                          if (member.id === people.me) await orgs.mutate();
                        },
                        `${member.name || member.email} is now ${orgRoleName(role)}`
                      );
                    }}
                    className="!h-9 !w-28 shrink-0"
                  />
                  <Menu
                    label={`More for ${member.name || member.email}`}
                    align="end"
                    className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 [&_svg]:size-4"
                    items={[{ label: member.id === people.me ? "Leave organization" : "Remove from organization", icon: <UserMinus />, danger: true, onSelect: () => setRemoving(member) }]}
                  >
                    <MoreHorizontal />
                  </Menu>
                </>
              ) : (
                <span className="shrink-0 text-sm text-muted-foreground">{orgRoleName(member.role)}</span>
              )}
            </li>
          );
        })}
      </ul>

      {people.invitations.length > 0 && (
        <>
          <h2 className="mb-3 mt-10 text-[15px] font-semibold">
            Invited <span className="ml-1 text-sm font-normal tabular-nums text-muted-foreground">{people.invitations.length}</span>
          </h2>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {people.invitations.map((invitation) => {
              const expired = now > 0 && new Date(invitation.expiresAt).getTime() < now;
              return (
                <li key={invitation.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="truncate text-sm font-medium" title={invitation.email}>
                      {invitation.email}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {invitation.orgRole !== "MEMBER" ? orgRoleName(invitation.orgRole) : invitation.team ? `${invitation.team} (${teamRoleName(invitation.teamRole)})` : "Member"}
                      {expired ? " · expired" : now ? ` · sent ${timeAgo(invitation.sentAt, now)}` : ""}
                    </p>
                  </div>
                  {invitation.canManage !== false && (
                    <div className="flex shrink-0 gap-1">
                      <button
                        type="button"
                        className={`${button.ghost} h-9 px-3`}
                        disabled={pending === invitation.id}
                        onClick={() => run(invitation.id, () => send("POST", `/org/${slug}/invitations/${invitation.id}/resend`), "Sent again. The earlier link no longer works.")}
                      >
                        Send again
                      </button>
                      <button
                        type="button"
                        className={`${button.ghost} h-9 px-3`}
                        disabled={pending === invitation.id}
                        onClick={() => run(invitation.id, () => send("DELETE", `/org/${slug}/invitations/${invitation.id}`), "Invitation withdrawn")}
                      >
                        Withdraw
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <InviteDialog open={inviting} people={people} onClose={() => setInviting(false)} onSent={onChanged} />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={leaving ? `Leave ${org?.name ?? "the organization"}?` : `Remove ${removing?.name || removing?.email || "member"}?`}
        body={leaving ? "You lose access at once. Someone has to invite you before you can come back." : `They lose access to ${org?.name ?? "the organization"} at once and are taken out of its alert levels. What they added stays.`}
        action={leaving ? "Leave" : "Remove"}
        onConfirm={async () => {
          if (!removing) return;
          await send("DELETE", `/org/${slug}/members/${removing.id}`);
          if (leaving) {
            // The list first, or the dashboard would lead back here.
            await orgs.mutate();
            router.replace("/dashboard");
            return;
          }
          await onChanged();
          toast.success("Removed");
        }}
      />
    </SettingsPage>
  );
}
