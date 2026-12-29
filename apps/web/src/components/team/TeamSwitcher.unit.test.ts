import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SidebarProvider } from "@usesend/ui/src/sidebar";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { useTeam } = vi.hoisted(() => ({ useTeam: vi.fn() }));
vi.mock("~/providers/team-context", () => ({ useTeam }));

import { TeamSwitcher } from "./TeamSwitcher";

function render(teams: { id: number; name: string }[]) {
  useTeam.mockReturnValue({ teams, currentTeam: teams[0] ?? null });
  return renderToStaticMarkup(
    React.createElement(
      SidebarProvider,
      null,
      React.createElement(TeamSwitcher),
    ),
  );
}

describe("TeamSwitcher", () => {
  beforeEach(() => {
    vi.stubGlobal("React", React);
  });

  it("is hidden for people with fewer than two teams", () => {
    expect(render([])).not.toContain("<button");
    expect(render([{ id: 1, name: "First" }])).not.toContain("<button");
  });

  it("shows the current team to people with two teams", () => {
    const html = render([
      { id: 2, name: "Second" },
      { id: 1, name: "First" },
    ]);
    expect(html).toContain("Switch team, current team Second");
  });
});
