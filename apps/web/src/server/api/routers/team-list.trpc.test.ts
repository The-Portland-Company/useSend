import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb } = vi.hoisted(() => ({
  mockDb: { team: { findMany: vi.fn() } },
}));

vi.mock("~/server/db", () => ({ db: mockDb }));
vi.mock("~/server/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("~/server/mailer", () => ({
  sendMail: vi.fn(),
  sendTeamInviteEmail: vi.fn(),
}));

import { createCallerFactory } from "~/server/api/trpc";
import { teamRouter } from "~/server/api/routers/team";

const createCaller = createCallerFactory(teamRouter);

async function listTeamIds(cookie?: string) {
  const caller = createCaller({
    db: mockDb,
    headers: new Headers(cookie ? { cookie } : {}),
    session: { user: { id: 1, isWaitlisted: false } },
  } as any);
  return (await caller.getTeams()).map((team) => team.id);
}

describe("teamRouter.getTeams", () => {
  beforeEach(() => {
    mockDb.team.findMany.mockReset();
    mockDb.team.findMany.mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });

  it("lists the user's own teams, oldest first", async () => {
    await expect(listTeamIds()).resolves.toEqual([1, 2, 3]);
    expect(mockDb.team.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { teamUsers: { some: { userId: 1 } } },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      }),
    );
  });

  it("puts the active team first", async () => {
    await expect(listTeamIds("usesend-active-team=2")).resolves.toEqual([
      2, 1, 3,
    ]);
  });

  it("does not add a team the user is not a member of", async () => {
    await expect(listTeamIds("usesend-active-team=99")).resolves.toEqual([
      1, 2, 3,
    ]);
  });

  it("returns a one-team user's team whatever the cookie says", async () => {
    mockDb.team.findMany.mockResolvedValue([{ id: 1 }]);
    await expect(listTeamIds("usesend-active-team=2")).resolves.toEqual([1]);
  });
});
