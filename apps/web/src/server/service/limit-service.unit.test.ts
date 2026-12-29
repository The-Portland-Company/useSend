import { beforeEach, describe, expect, it, vi } from "vitest";
import { LimitReason } from "~/lib/constants/plans";

// In-memory fake standing in for Redis INCR/EXPIRE/GET semantics, enough to
// exercise the send-cap counters without a real Redis instance.
function makeFakeRedis() {
  const store = new Map<string, number>();
  return {
    store,
    async incr(key: string) {
      const next = (store.get(key) ?? 0) + 1;
      store.set(key, next);
      return next;
    },
    async expire(_key: string, _ttl: number) {
      return 1;
    },
    async get(key: string) {
      const value = store.get(key);
      return value === undefined ? null : String(value);
    },
  };
}

let fakeRedis = makeFakeRedis();

vi.mock("~/server/redis", () => ({
  getRedis: () => fakeRedis,
  redisKey: (key: string) => key,
  withCache: async (_key: string, fetcher: () => Promise<unknown>) => fetcher(),
}));

const envStub = vi.hoisted(() => ({
  NEXT_PUBLIC_IS_CLOUD: false,
  USESEND_TEAM_DAILY_SEND_LIMIT: 3,
  USESEND_TEAM_PER_MINUTE_SEND_LIMIT: 2,
}));

vi.mock("~/env", () => ({ env: envStub }));

const getTeamCached = vi.hoisted(() => vi.fn());

// Send caps only need the cached team -- stub out everything else
// checkEmailLimit imports so this stays a narrow unit test of the cap logic
// instead of pulling in the full db/mailer chain.
vi.mock("~/server/db", () => ({ db: {} }));
vi.mock("~/server/service/team-service", () => ({
  TeamService: { getTeamCached, sendWarningEmail: vi.fn(), maybeNotifyEmailLimitReached: vi.fn() },
}));
vi.mock("~/server/service/usage-service", () => ({
  getThisMonthUsage: vi.fn(),
}));

describe("LimitService team send caps", () => {
  beforeEach(() => {
    vi.resetModules();
    fakeRedis = makeFakeRedis();
    envStub.NEXT_PUBLIC_IS_CLOUD = false;
    envStub.USESEND_TEAM_DAILY_SEND_LIMIT = 3;
    envStub.USESEND_TEAM_PER_MINUTE_SEND_LIMIT = 2;
    // The column's default, so these tests also show that default teams keep
    // the install-wide caps.
    getTeamCached.mockResolvedValue({ dailyEmailLimit: 10000 });
  });

  it("allows sends under both the daily and per-minute cap", async () => {
    const { LimitService } = await import("~/server/service/limit-service");

    const first = await LimitService.checkEmailLimit(1);
    expect(first.isLimitReached).toBe(false);

    const second = await LimitService.checkEmailLimit(1);
    expect(second.isLimitReached).toBe(false);
  });

  it("blocks once the per-minute cap is exceeded, regardless of cloud mode", async () => {
    const { LimitService } = await import("~/server/service/limit-service");

    await LimitService.checkEmailLimit(1); // 1/min
    await LimitService.checkEmailLimit(1); // 2/min, at the limit
    const third = await LimitService.checkEmailLimit(1); // 3/min, over the limit

    expect(third.isLimitReached).toBe(true);
    expect(third.reason).toBe(LimitReason.EMAIL_TEAM_PER_MINUTE_CAP_REACHED);
  });

  it("blocks once the daily cap is exceeded even if the per-minute cap resets", async () => {
    envStub.USESEND_TEAM_DAILY_SEND_LIMIT = 2;
    envStub.USESEND_TEAM_PER_MINUTE_SEND_LIMIT = 1000;
    const { LimitService } = await import("~/server/service/limit-service");

    await LimitService.checkEmailLimit(1); // 1/day
    await LimitService.checkEmailLimit(1); // 2/day, at the limit
    const third = await LimitService.checkEmailLimit(1); // 3/day, over the limit

    expect(third.isLimitReached).toBe(true);
    expect(third.reason).toBe(LimitReason.EMAIL_TEAM_DAILY_CAP_REACHED);
  });

  it("counts campaign sends toward the same cap as transactional sends", async () => {
    // EmailQueueService calls LimitService.checkEmailLimit for every email it
    // hands to the provider, campaign-originated or not -- there is no
    // separate code path for campaign sends, so consuming the same counter
    // twice from two different "teamId" call sites models that correctly.
    const { LimitService } = await import("~/server/service/limit-service");

    await LimitService.checkEmailLimit(1); // transactional email, 1/min
    await LimitService.checkEmailLimit(1); // campaign email, 2/min
    const third = await LimitService.checkEmailLimit(1); // campaign email, 3/min

    expect(third.isLimitReached).toBe(true);
    expect(third.reason).toBe(LimitReason.EMAIL_TEAM_PER_MINUTE_CAP_REACHED);
  });

  it("keeps caps independent per team", async () => {
    const { LimitService } = await import("~/server/service/limit-service");

    await LimitService.checkEmailLimit(1);
    await LimitService.checkEmailLimit(1);
    const teamOneThird = await LimitService.checkEmailLimit(1);
    expect(teamOneThird.isLimitReached).toBe(true);

    const teamTwoFirst = await LimitService.checkEmailLimit(2);
    expect(teamTwoFirst.isLimitReached).toBe(false);
  });

  it("checkTeamSendCap peeks without consuming budget", async () => {
    const { LimitService } = await import("~/server/service/limit-service");

    const peekBefore = await LimitService.checkTeamSendCap(1);
    expect(peekBefore.isLimitReached).toBe(false);

    // Peeking twice in a row must not itself exhaust the per-minute cap of 2.
    const peekAgain = await LimitService.checkTeamSendCap(1);
    expect(peekAgain.isLimitReached).toBe(false);

    const consumed = await LimitService.checkEmailLimit(1);
    expect(consumed.isLimitReached).toBe(false);
  });

  // Sends until refused; returns how many were allowed and the reported limit.
  async function sendUntilBlocked(teamId = 1) {
    const { LimitService } = await import("~/server/service/limit-service");
    for (let allowed = 0; allowed < 20; allowed++) {
      const peek = await LimitService.checkTeamSendCap(teamId);
      const consumed = await LimitService.consumeTeamSendCap(teamId);
      // The early check and the final one must agree.
      expect(peek).toEqual(consumed);
      if (consumed.isLimitReached) return { allowed, ...consumed };
    }
    return { allowed: 20, isLimitReached: false };
  }

  it.each([
    { name: "a lower team limit", envCap: 5, teamLimit: 2, expected: 2 },
    { name: "a lower env cap", envCap: 3, teamLimit: 4, expected: 3 },
    { name: "the default team limit", envCap: 5, teamLimit: 10000, expected: 5 },
    { name: "a team limit of 0", envCap: 5, teamLimit: 0, expected: 0 },
    { name: "a disabled env cap", envCap: -1, teamLimit: 2, expected: 2 },
  ])(
    "caps daily sending at $expected with $name",
    async ({ envCap, teamLimit, expected }) => {
      envStub.USESEND_TEAM_DAILY_SEND_LIMIT = envCap;
      envStub.USESEND_TEAM_PER_MINUTE_SEND_LIMIT = 1000;
      getTeamCached.mockResolvedValue({ dailyEmailLimit: teamLimit });

      await expect(sendUntilBlocked()).resolves.toEqual({
        allowed: expected,
        isLimitReached: true,
        reason: LimitReason.EMAIL_TEAM_DAILY_CAP_REACHED,
        limit: expected,
      });
    },
  );

  it("applies each team's own limit", async () => {
    envStub.USESEND_TEAM_DAILY_SEND_LIMIT = 5;
    envStub.USESEND_TEAM_PER_MINUTE_SEND_LIMIT = 1000;
    getTeamCached.mockImplementation(async (teamId: number) => ({
      dailyEmailLimit: teamId === 1 ? 2 : 10000,
    }));

    expect((await sendUntilBlocked(1)).allowed).toBe(2);
    expect((await sendUntilBlocked(2)).allowed).toBe(5);
  });
});
