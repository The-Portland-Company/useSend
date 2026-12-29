import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/server/mailer", () => ({
  sendMail: vi.fn(),
  sendTeamInviteEmail: vi.fn(),
}));

import { db } from "~/server/db";
import { getActiveTeamUser } from "~/server/service/active-team";
import { TeamService } from "~/server/service/team-service";
import {
  attachUserToTeam,
  createTeam,
  createUser,
} from "~/test/factories/core";
import {
  closeIntegrationConnections,
  integrationEnabled,
  resetDatabase,
} from "~/test/integration/helpers";

const describeIntegration = integrationEnabled ? describe : describe.skip;

const input = {
  tpcOrgId: "0b8f6f0e-3c55-4a51-9d0f-6f1a4f0c1a11",
  name: "Example Team",
  ownerSub: "7d3c2b1a-9e8f-4d6c-8b5a-4f3e2d1c0b22",
  dailyEmailLimit: 100,
};

describeIntegration("team provisioning", () => {
  beforeEach(resetDatabase);
  afterAll(closeIntegrationConnections);

  it("creates one team when equal calls race", async () => {
    const user = await createUser();
    await db.account.create({
      data: {
        userId: user.id,
        type: "oauth",
        provider: "tpc",
        providerAccountId: input.ownerSub,
      },
    });

    const results = await Promise.all(
      Array.from({ length: 5 }, () => TeamService.provisionTeam(input)),
    );

    expect(results.filter((result) => result?.created)).toHaveLength(1);
    expect(new Set(results.map((result) => result?.team.id)).size).toBe(1);
    await expect(
      db.team.findMany({ include: { teamUsers: true } }),
    ).resolves.toMatchObject([
      {
        tpcOrgId: input.tpcOrgId,
        dailyEmailLimit: 100,
        teamUsers: [{ userId: user.id, role: "ADMIN" }],
      },
    ]);
  });

  it("creates nothing for an unknown owner", async () => {
    await expect(TeamService.provisionTeam(input)).resolves.toBeNull();
    await expect(db.team.count()).resolves.toBe(0);
    await expect(db.user.count()).resolves.toBe(0);
  });

  it("picks the preferred team only for members, else the oldest", async () => {
    const user = await createUser();
    const newer = await createTeam({
      name: "T",
      createdAt: new Date("2026-02-01"),
    });
    const older = await createTeam({
      name: "T",
      createdAt: new Date("2026-01-01"),
    });
    const foreign = await createTeam({
      name: "T",
      createdAt: new Date("2025-01-01"),
    });
    await attachUserToTeam(user.id, newer.id);
    await attachUserToTeam(user.id, older.id);

    const pick = async (preferred?: number) =>
      (await getActiveTeamUser(user.id, preferred))?.teamId;

    await expect(pick()).resolves.toBe(older.id);
    await expect(pick(newer.id)).resolves.toBe(newer.id);
    await expect(pick(foreign.id)).resolves.toBe(older.id);
  });
});
