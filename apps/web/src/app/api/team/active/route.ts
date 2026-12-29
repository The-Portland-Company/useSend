import { NextResponse } from "next/server";
import { z } from "zod";

import { env } from "~/env";
import { getServerAuthSession } from "~/server/auth";
import {
  ACTIVE_TEAM_COOKIE,
  getActiveTeamUser,
} from "~/server/service/active-team";

// POST /api/team/active: switches the signed-in person's current team.
//
// A route rather than a tRPC mutation because the tRPC client streams its
// responses: headers are sent before a mutation runs, too late for Set-Cookie.

export const dynamic = "force-dynamic";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

const bodySchema = z.object({
  teamId: z.number().int().positive().max(2147483647),
});

export async function POST(req: Request) {
  const session = await getServerAuthSession();
  if (!session?.user || session.user.isWaitlisted) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return NextResponse.json({ error: "Invalid team" }, { status: 400 });
  }

  const { teamId } = body.data;
  const teamUser = await getActiveTeamUser(session.user.id, teamId);
  if (teamUser?.teamId !== teamId) {
    // Same answer for "not a member" and "no such team".
    return NextResponse.json({ error: "Team not found" }, { status: 404 });
  }

  const res = NextResponse.json({ teamId });
  res.cookies.set(ACTIVE_TEAM_COOKIE, String(teamId), {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR_SECONDS,
  });
  return res;
}
