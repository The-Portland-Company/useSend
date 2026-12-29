import type { Prisma } from "@prisma/client";
import { db } from "~/server/db";

/** Cookie holding the id of the team a signed-in person last switched to. */
export const ACTIVE_TEAM_COOKIE = "usesend-active-team";

const OLDEST_TEAM_FIRST: Prisma.TeamUserOrderByWithRelationInput[] = [
  { team: { createdAt: "asc" } },
  { teamId: "asc" },
];

/**
 * Reads the team id from the request's cookie. The value comes from the
 * browser, so it is only a preference: callers must check membership.
 */
export function readActiveTeamId(headers: Headers): number | null {
  for (const part of headers.get("cookie")?.split(";") ?? []) {
    const [name, value] = part.trim().split("=");
    if (name === ACTIVE_TEAM_COOKIE) {
      const id = /^\d+$/.test(value ?? "") ? Number(value) : NaN;
      // Team.id is a 32-bit integer; a larger value would make the query throw.
      return id > 0 && id <= 2147483647 ? id : null;
    }
  }
  return null;
}

/**
 * The one place that decides which team a person acts in: the preferred team
 * when they are a member of it, otherwise their oldest team.
 */
export async function getActiveTeamUser(
  userId: number,
  preferredTeamId: number | null = null,
) {
  if (preferredTeamId !== null) {
    const preferred = await db.teamUser.findFirst({
      where: { userId, teamId: preferredTeamId },
      include: { team: true },
    });
    if (preferred) return preferred;
  }

  return db.teamUser.findFirst({
    where: { userId },
    orderBy: OLDEST_TEAM_FIRST,
    include: { team: true },
  });
}

/**
 * The team for a token limited to one TPC Auth organization.
 *
 * A person with one team always gets that team. With several, it is the team
 * linked to the organization, else their oldest team that is not linked to any
 * organization. A team linked to a different organization is never used.
 */
export async function getTeamUserForOrg(userId: number, tpcOrgId: string) {
  const teamUsers = await db.teamUser.findMany({
    where: { userId },
    orderBy: OLDEST_TEAM_FIRST,
    include: { team: true },
  });

  if (teamUsers.length <= 1) return teamUsers[0] ?? null;

  return (
    teamUsers.find(({ team }) => team.tpcOrgId === tpcOrgId) ??
    teamUsers.find(({ team }) => !team.tpcOrgId) ??
    null
  );
}
