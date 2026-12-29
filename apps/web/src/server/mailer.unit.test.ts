import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  getDomains: vi.fn(),
  sendEmail: vi.fn(),
}));

vi.mock("~/utils/common", () => ({ isSelfHosted: () => true }));
vi.mock("~/server/db", () => ({
  db: { team: { findFirst: mocks.findFirst } },
}));
vi.mock("~/server/service/domain-service", () => ({
  getDomains: mocks.getDomains,
}));
vi.mock("~/server/service/email-service", () => ({
  sendEmail: mocks.sendEmail,
}));
vi.mock("usesend-js", () => ({ UseSend: vi.fn() }));
vi.mock("~/server/email-templates", () => ({}));

import { sendMail } from "~/server/mailer";

describe("sendMail when self-hosted", () => {
  beforeEach(() => {
    mocks.findFirst.mockResolvedValue({ id: 1 });
    mocks.getDomains.mockResolvedValue([{ name: "example.com" }]);
  });

  it("sends from the oldest team, so a new team cannot take over", async () => {
    await sendMail("person@example.org", "Subject", "text", "<p>html</p>");

    expect(mocks.findFirst).toHaveBeenCalledWith({
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });
    expect(mocks.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: 1, from: "hello@example.com" }),
    );
  });
});
