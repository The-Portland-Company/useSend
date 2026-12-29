import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { NODE_ENV: "production" },
  getSession: vi.fn(),
  findFirst: vi.fn(),
}));

vi.mock("~/env", () => ({ env: mocks.env }));
vi.mock("~/server/auth", () => ({ getServerAuthSession: mocks.getSession }));
vi.mock("~/server/db", () => ({
  db: { teamUser: { findFirst: mocks.findFirst } },
}));

import { POST } from "./route";

const call = (body: string) =>
  POST(
    new Request("http://localhost/api/team/active", { method: "POST", body }),
  );

describe("POST /api/team/active", () => {
  beforeEach(() => {
    mocks.env.NODE_ENV = "production";
    mocks.getSession.mockResolvedValue({
      user: { id: 1, isWaitlisted: false },
    });
    // The user belongs to teams 1 (oldest) and 2 only.
    mocks.findFirst.mockImplementation(async ({ where }) => {
      const teamId = where.teamId ?? 1;
      return [1, 2].includes(teamId) ? { teamId } : null;
    });
  });

  it("sets a protected cookie for a member", async () => {
    const res = await call('{"teamId":2}');

    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain("usesend-active-team=2");
    expect(cookie).toContain("Path=/");
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).toMatch(/Secure/i);
  });

  it("leaves Secure off outside production", async () => {
    mocks.env.NODE_ENV = "development";
    const res = await call('{"teamId":2}');
    expect(res.headers.get("set-cookie")).not.toMatch(/Secure/i);
  });

  it("refuses a team the person is not a member of", async () => {
    const res = await call('{"teamId":99}');
    expect(res.status).toBe(404);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it.each([null, { user: { id: 1, isWaitlisted: true } }])(
    "refuses the session %j",
    async (session) => {
      mocks.getSession.mockResolvedValue(session);
      const res = await call('{"teamId":2}');
      expect(res.status).toBe(401);
      expect(res.headers.get("set-cookie")).toBeNull();
    },
  );

  it.each([
    "not json",
    "{}",
    '{"teamId":"2"}',
    '{"teamId":0}',
    '{"teamId":9999999999}',
  ])("rejects the body %s", async (body) => {
    expect((await call(body)).status).toBe(400);
  });
});
