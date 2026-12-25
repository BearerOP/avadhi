import { describe, expect, test } from "bun:test";
import "./setup";

const { Access, orgAllows, teamAllows } = await import("../utils/access");

// The table of the product, written out by hand. A change to a rule has to be
// made twice, once here on purpose.
describe("what a role may do", () => {
  const org = [
    ["OWNER", "org.own", true], ["OWNER", "org.manage", true], ["OWNER", "org.view", true],
    ["ADMIN", "org.own", false], ["ADMIN", "org.manage", true], ["ADMIN", "org.view", true],
    ["MEMBER", "org.own", false], ["MEMBER", "org.manage", false], ["MEMBER", "org.view", true],
    [null, "org.own", false], [null, "org.manage", false], [null, "org.view", false],
  ] as const;
  for (const [role, action, expected] of org) {
    test(`${role ?? "outsider"} ${action}`, () => expect(orgAllows(role, action)).toBe(expected));
  }

  const team = [
    ["LEAD", true, true, true],
    ["RESPONDER", false, true, true],
    ["VIEWER", false, false, true],
    [null, false, false, false],
  ] as const;
  for (const [role, manage, operate, view] of team) {
    test(`member as ${role ?? "nobody"} of the team`, () => {
      expect([teamAllows("MEMBER", role, "team.manage"), teamAllows("MEMBER", role, "team.operate"), teamAllows("MEMBER", role, "team.view")]).toEqual([manage, operate, view]);
      // Owners and admins may do everything in every team, whatever their role in it.
      for (const wide of ["OWNER", "ADMIN"] as const) {
        expect([teamAllows(wide, role, "team.manage"), teamAllows(wide, role, "team.operate"), teamAllows(wide, role, "team.view")]).toEqual([true, true, true]);
      }
      // A team role means nothing without a place in the organization.
      expect(teamAllows(null, role, "team.view")).toBe(false);
    });
  }

  // [organization role, role in team "t"], then whether they may invite an
  // owner, an admin to "t", a member to "t", to another team, to no team.
  const invites = [
    ["OWNER", null, [true, true, true, true, true]],
    ["ADMIN", null, [false, true, true, true, true]],
    ["MEMBER", "LEAD", [false, false, true, false, false]],
    ["MEMBER", "RESPONDER", [false, false, false, false, false]],
  ] as const;
  for (const [role, teamRole, expected] of invites) {
    test(`${role} ${teamRole ?? "outside the team"} inviting`, () => {
      const access = new Access("u", [{ id: "o", name: "O", slug: "o", role }], [{ id: "t", name: "T", orgId: "o", role: teamRole }]);
      const places = [["OWNER", "t"], ["ADMIN", "t"], ["MEMBER", "t"], ["MEMBER", "other"], ["MEMBER", null]] as const;
      expect(places.map(([orgRole, team_id]) => access.mayInvite("o", { orgRole, team_id }))).toEqual([...expected]);
      expect(access.mayInvite("elsewhere", { orgRole: "MEMBER", team_id: null })).toBe(false);
    });
  }
});
