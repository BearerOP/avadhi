"use client";

import Link from "next/link";
import { Activity, Hash, Radio, UserPlus, UsersRound, type LucideIcon } from "lucide-react";
import type { TeamAlerts } from "../../lib/alerts";
import { MAILS_LOW, useOrg, useOrgPath, type PeopleDto } from "../../lib/org";
import { useApi } from "../../lib/use-data";
import { ActionRow, Group, LinkRow, Rows, SettingsPage } from "../app/Settings";
import { button } from "../ui/styles";
import { sectionsFor } from "./sections";
import { useUsage } from "./Usage";

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The way into every setting, and on a phone the only one. */
export default function Overview({ people }: { people: PeopleDto | undefined }) {
  const org = useOrg();
  const path = useOrgPath();
  const usage = useUsage().data;
  const role = org && (org.role === "MEMBER" ? "a member" : org.role === "ADMIN" ? "an admin" : "an owner");

  const values: Partial<Record<string, string>> = {
    teams: people && count(people.teams.length, "team"),
    members: people && count(people.members.length, "member"),
    usage: usage && usage.emails.used >= usage.emails.limit * MAILS_LOW ? "Emails running low" : undefined,
  };

  return (
    <SettingsPage title={org?.name ?? "Settings"} description={role ? `You are ${role}` : ""} back={null}>
      {people && <Setup people={people} />}
      <Group title="Organization">
        <Rows>
          {sectionsFor(org)
            .slice(1)
            .map((section) => (
              <LinkRow key={section.key} href={path(`/settings/${section.key}`)} icon={section.icon} title={section.label} description={section.description} value={values[section.key]} />
            ))}
        </Rows>
      </Group>
      {people && people.teams.length > 0 && (
        <Group title="Teams">
          <Rows>
            {people.teams.map((team) => (
              <LinkRow key={team.id} href={path(`/settings/teams/${team.id}`)} icon={UsersRound} title={team.name} description="People, alerts and channels" value={count(team.members.length, "member")} />
            ))}
          </Rows>
        </Group>
      )}
    </SettingsPage>
  );
}

interface Step {
  icon: LucideIcon;
  title: string;
  description: string;
  action: string;
  href: string;
  done: boolean;
}

/** What a new organization still misses. It goes once nothing does. */
function Setup({ people }: { people: PeopleDto }) {
  const org = useOrg();
  const path = useOrgPath();
  const usage = useUsage().data;
  const team = org?.teams.find((entry) => entry.canOperate);
  const alerts = useApi<TeamAlerts>(team ? `/team/${team.id}/alerts` : null, { revalidateOnFocus: false }).data;
  if (!team || !usage || !alerts) return null;

  const steps: Step[] = [
    { icon: Activity, title: "Add a monitor", description: "Give Avadhi an address to check around the clock", action: "Add monitor", href: path("/new"), done: usage.monitors.used > 0 },
    ...(people.canManage || people.teams.some((entry) => entry.canManage)
      ? [{ icon: UserPlus, title: "Invite someone", description: "Alerts reach the next person when the first is away", action: "Invite", href: path("/settings/members"), done: people.members.length > 1 || people.invitations.length > 0 }]
      : []),
    ...(alerts.canAddChannels && alerts.canEdit
      ? [{ icon: Hash, title: "Connect a channel", description: "Alerts in Slack, Discord or on your own server", action: "Connect", href: path(`/settings/teams/${team.id}`), done: alerts.channels.length > 0 }]
      : []),
    { icon: Radio, title: "Publish a status page", description: "Let people see for themselves that you are up", action: "Create page", href: path("/status"), done: usage.statusPages.used > 0 },
  ];
  const left = steps.filter((step) => !step.done);
  if (left.length === 0) return null;

  return (
    <Group title="Complete setup" aside={<span className="text-[13px] tabular-nums text-muted-foreground">{`${steps.length - left.length} of ${steps.length} done`}</span>}>
      <Rows>
        {left.map((step) => (
          <ActionRow key={step.title} icon={step.icon} title={step.title} description={step.description}>
            <Link href={step.href} className={button.secondary}>
              {step.action}
            </Link>
          </ActionRow>
        ))}
      </Rows>
    </Group>
  );
}
