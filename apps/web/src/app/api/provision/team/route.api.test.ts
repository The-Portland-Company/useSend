import { beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "0b8f6f0e-3c55-4a51-9d0f-6f1a4f0c1a11";
const OWNER = "7d3c2b1a-9e8f-4d6c-8b5a-4f3e2d1c0b22";
const TOKEN = "test-provision-token";

const mocks = vi.hoisted(() => ({
  env: {
    USESEND_PROVISION_TOKEN: undefined as string | undefined,
    NEXT_PUBLIC_IS_CLOUD: true,
  },
  redis: { incr: vi.fn(), expire: vi.fn() },
  transaction: vi.fn(),
}));

vi.mock("~/env", () => ({ env: mocks.env }));
vi.mock("~/server/redis", () => ({
  getRedis: () => mocks.redis,
  redisKey: (key: string) => key,
}));
vi.mock("~/server/mailer", () => ({
  sendMail: vi.fn(),
  sendTeamInviteEmail: vi.fn(),
}));
vi.mock("~/server/db", () => ({ db: { $transaction: mocks.transaction } }));

import { POST } from "./route";

type FakeTeam = {
  id: number;
  name: string;
  tpcOrgId: string;
  dailyEmailLimit: number;
  teamUsers: unknown;
};

let teams: FakeTeam[];

/**
 * A small database: transactions interleave freely at every await, and the
 * advisory lock is the only thing that makes one wait for another.
 */
function installDatabase() {
  teams = [];
  let lock = Promise.resolve();

  mocks.transaction.mockImplementation(async (run) => {
    let release = () => {};
    const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
    try {
      return await run({
        $executeRaw: async (
          sql: TemplateStringsArray,
          ...params: unknown[]
        ) => {
          expect(sql.join("?")).toContain("pg_advisory_xact_lock");
          expect(params[0]).toBe(ORG);
          const previous = lock;
          lock = new Promise((resolve) => (release = resolve));
          await previous;
        },
        account: {
          findUnique: async ({ where }: any) => {
            await tick();
            const key = where.provider_providerAccountId;
            return key.provider === "tpc" && key.providerAccountId === OWNER
              ? { userId: 5 }
              : null;
          },
        },
        team: {
          findFirst: async ({ where }: any) => {
            await tick();
            return teams.find((t) => t.tpcOrgId === where.tpcOrgId) ?? null;
          },
          create: async ({ data }: any) => {
            await tick();
            const team = { id: teams.length + 1, ...data };
            teams.push(team);
            return team;
          },
        },
      });
    } finally {
      release();
    }
  });
}

const validBody = { org_id: ORG, name: "Example Team", owner_sub: OWNER };

function call(
  body: unknown = validBody,
  authorization: string | null = `Bearer ${TOKEN}`,
) {
  return POST(
    new Request("http://localhost/api/provision/team", {
      method: "POST",
      headers: authorization ? { authorization } : {},
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

describe("POST /api/provision/team", () => {
  beforeEach(() => {
    mocks.env.USESEND_PROVISION_TOKEN = TOKEN;
    mocks.env.NEXT_PUBLIC_IS_CLOUD = true;
    mocks.redis.incr.mockResolvedValue(1);
    mocks.redis.expire.mockResolvedValue(1);
    installDatabase();
  });

  it("answers 503 when no token is configured", async () => {
    mocks.env.USESEND_PROVISION_TOKEN = undefined;
    expect((await call()).status).toBe(503);
    expect((await call(validBody, "Bearer undefined")).status).toBe(503);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([
    null,
    "Bearer wrong",
    `Bearer ${TOKEN}x`,
    `Basic ${TOKEN}`,
    "Bearer ",
  ])("answers 401 to the authorization header %j", async (authorization) => {
    expect((await call(validBody, authorization)).status).toBe(401);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("limits calls, including those with a wrong token", async () => {
    mocks.redis.incr.mockResolvedValue(61);
    const res = await call(validBody, "Bearer wrong");
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("60");
  });

  it.each([true, false])(
    "creates the team and its admin with cloud mode %s",
    async (isCloud) => {
      mocks.env.NEXT_PUBLIC_IS_CLOUD = isCloud;
      // Another organization's team already exists.
      teams.push({
        id: 1,
        name: "Other",
        tpcOrgId: "other-org",
        dailyEmailLimit: 10000,
        teamUsers: null,
      });

      const res = await call({ ...validBody, daily_email_limit: 250 });

      expect(res.status).toBe(201);
      await expect(res.json()).resolves.toEqual({
        ok: true,
        created: true,
        team: {
          id: 2,
          name: "Example Team",
          org_id: ORG,
          daily_email_limit: 250,
        },
      });
      expect(teams[1]?.teamUsers).toEqual({
        create: { userId: 5, role: "ADMIN" },
      });
    },
  );

  it("defaults the daily limit to 100", async () => {
    await call();
    expect(teams[0]?.dailyEmailLimit).toBe(100);
  });

  it("returns the existing team unchanged on a repeated call", async () => {
    await call();
    const res = await call({
      ...validBody,
      org_id: ORG.toUpperCase(),
      name: "Renamed",
      daily_email_limit: 999,
    });

    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toMatchObject({
      created: false,
      team: { id: 1, name: "Example Team", daily_email_limit: 100 },
    });
    expect(teams).toHaveLength(1);
  });

  it("creates one team when two equal calls race", async () => {
    const responses = await Promise.all([call(), call()]);

    expect(responses.map((res) => res.status).sort()).toEqual([200, 201]);
    expect(teams).toHaveLength(1);
  });

  it("answers 404 for an unknown owner and creates nothing", async () => {
    const res = await call({
      ...validBody,
      owner_sub: "11111111-1111-4111-8111-111111111111",
    });
    expect(res.status).toBe(404);
    expect(teams).toHaveLength(0);
  });

  it.each([
    ["malformed JSON", "{"],
    ["a non-uuid org_id", { ...validBody, org_id: "org" }],
    ["a non-uuid owner_sub", { ...validBody, owner_sub: "me" }],
    ["a blank name", { ...validBody, name: "  " }],
    ["a long name", { ...validBody, name: "x".repeat(101) }],
    ["a zero limit", { ...validBody, daily_email_limit: 0 }],
    ["a high limit", { ...validBody, daily_email_limit: 1001 }],
    ["a fractional limit", { ...validBody, daily_email_limit: 1.5 }],
  ])("answers 400 to %s", async (_label, body) => {
    expect((await call(body)).status).toBe(400);
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("answers 500 without leaking the cause when the database fails", async () => {
    mocks.transaction.mockRejectedValue(new Error("secret detail"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret detail");
  });
});
