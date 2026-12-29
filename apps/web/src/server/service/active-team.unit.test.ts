import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockDb } = vi.hoisted(() => ({
  mockDb: { teamUser: { findFirst: vi.fn(), findMany: vi.fn() } },
}));

vi.mock("~/server/db", () => ({ db: mockDb }));

import { getActiveTeamUser, readActiveTeamId } from "./active-team";

const readCookie = (cookie: string) =>
  readActiveTeamId(new Headers({ cookie }));

describe("readActiveTeamId", () => {
  it("finds the team id among other cookies", () => {
    expect(readCookie("a=1; usesend-active-team=42; b=2")).toBe(42);
  });

  it("returns null without the cookie", () => {
    expect(readActiveTeamId(new Headers())).toBeNull();
    expect(readCookie("x-usesend-active-team=42")).toBeNull();
  });

  it.each([
    "",
    "abc",
    "-1",
    "0",
    "1.5",
    "1e3",
    "0x10",
    "1 OR 1=1",
    "2147483648",
  ])("ignores the invalid value %j", (value) => {
    expect(readCookie(`usesend-active-team=${value}`)).toBeNull();
  });
});

describe("getActiveTeamUser", () => {
  beforeEach(() => {
    mockDb.teamUser.findFirst.mockReset();
  });

  it("asks for the oldest team, by creation then id, when none is preferred", async () => {
    mockDb.teamUser.findFirst.mockResolvedValue({ teamId: 1 });

    await expect(getActiveTeamUser(7)).resolves.toEqual({ teamId: 1 });
    expect(mockDb.teamUser.findFirst).toHaveBeenCalledTimes(1);
    expect(mockDb.teamUser.findFirst).toHaveBeenCalledWith({
      where: { userId: 7 },
      orderBy: [{ team: { createdAt: "asc" } }, { teamId: "asc" }],
      include: { team: true },
    });
  });

  it("uses the preferred team for a member, checking membership", async () => {
    mockDb.teamUser.findFirst.mockResolvedValue({ teamId: 2 });

    await expect(getActiveTeamUser(7, 2)).resolves.toEqual({ teamId: 2 });
    expect(mockDb.teamUser.findFirst).toHaveBeenCalledWith({
      where: { userId: 7, teamId: 2 },
      include: { team: true },
    });
  });

  it("falls back to the oldest team for a non-member", async () => {
    mockDb.teamUser.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ teamId: 1 });

    await expect(getActiveTeamUser(7, 2)).resolves.toEqual({ teamId: 1 });
  });
});
