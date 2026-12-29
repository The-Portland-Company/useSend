import { createHash, timingSafeEqual } from "crypto";
import { z } from "zod";

import { env } from "~/env";
import { logger } from "~/server/logger/log";
import { getRedis, redisKey } from "~/server/redis";
import { TeamService } from "~/server/service/team-service";

// POST /api/provision/team
//
// Internal service endpoint: creates the team for a TPC Auth organization and
// makes an existing user its admin. Authenticated by a shared service token
// (env USESEND_PROVISION_TOKEN), not by a session or a team API key.
// Idempotent: an organization that already has a team gets it back unchanged.

export const dynamic = "force-dynamic";

const RATE_LIMIT = 60;
const RATE_LIMIT_WINDOW_SECONDS = 60;

const bodySchema = z.object({
  org_id: z.string().uuid().toLowerCase(),
  name: z.string().trim().min(1).max(100),
  owner_sub: z.string().uuid().toLowerCase(),
  daily_email_limit: z.number().int().min(1).max(1000).default(100),
});

function fail(status: number, error: string, message: string) {
  return Response.json({ error, message }, { status });
}

/** Compares SHA-256 digests, so neither content nor length leaks by timing. */
function isSameToken(a: string, b: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/** Counts this call; true once the caller is over the limit. */
async function isRateLimited(req: Request): Promise<boolean> {
  // Without the header every caller shares one bucket, as a global backstop.
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const window = Math.floor(Date.now() / 1000 / RATE_LIMIT_WINDOW_SECONDS);
  const key = redisKey(`provision-rl:${ip}:${window}`);
  try {
    const redis = getRedis();
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, RATE_LIMIT_WINDOW_SECONDS * 2);
    return count > RATE_LIMIT;
  } catch (error) {
    logger.error({ err: error }, "Provision rate limit failed");
    return false;
  }
}

export async function POST(req: Request) {
  // Before the token check, so repeated bad tokens are limited too.
  if (await isRateLimited(req)) {
    return Response.json(
      { error: "rate_limited", message: "Too many requests" },
      {
        status: 429,
        headers: { "Retry-After": String(RATE_LIMIT_WINDOW_SECONDS) },
      },
    );
  }

  const expected = env.USESEND_PROVISION_TOKEN;
  if (!expected) {
    return fail(503, "unavailable", "Provisioning is not configured");
  }

  const token = /^Bearer\s+(.+)$/i
    .exec(req.headers.get("authorization") ?? "")?.[1]
    ?.trim();
  if (!token || !isSameToken(token, expected)) {
    return fail(401, "unauthorized", "Invalid provisioning token");
  }

  let json: unknown;
  try {
    json = await req.json();
  } catch {
    return fail(400, "invalid_request", "Body is not valid JSON");
  }

  const body = bodySchema.safeParse(json);
  if (!body.success) {
    return Response.json(
      {
        error: "invalid_request",
        message: "Invalid request",
        details: body.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  try {
    const result = await TeamService.provisionTeam({
      tpcOrgId: body.data.org_id,
      name: body.data.name,
      ownerSub: body.data.owner_sub,
      dailyEmailLimit: body.data.daily_email_limit,
    });
    if (!result) {
      return fail(
        404,
        "not_found",
        "No user has signed in with that owner_sub",
      );
    }

    const { team, created } = result;
    if (created) {
      logger.info(
        { teamId: team.id, tpcOrgId: team.tpcOrgId },
        "Team provisioned",
      );
    }
    return Response.json(
      {
        ok: true,
        created,
        team: {
          id: team.id,
          name: team.name,
          org_id: team.tpcOrgId,
          daily_email_limit: team.dailyEmailLimit,
        },
      },
      { status: created ? 201 : 200 },
    );
  } catch (error) {
    logger.error({ err: error }, "Team provisioning failed");
    return fail(500, "internal_error", "Team provisioning failed");
  }
}
