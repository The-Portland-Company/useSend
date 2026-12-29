"use client";

import { useEffect, useState } from "react";
import { Check, ChevronsUpDown, UsersIcon } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@usesend/ui/src/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@usesend/ui/src/sidebar";
import { toast } from "@usesend/ui/src/toaster";
import { useTeam } from "~/providers/team-context";

/** Shown only to people who belong to two or more teams. */
export function TeamSwitcher() {
  const { currentTeam, teams } = useTeam();
  const [isSwitching, setIsSwitching] = useState(false);
  const hasSeveralTeams = teams.length >= 2;

  // Going back can restore a frozen page that still shows the other team.
  useEffect(() => {
    if (!hasSeveralTeams) return;
    const reloadIfRestored = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", reloadIfRestored);
    return () => window.removeEventListener("pageshow", reloadIfRestored);
  }, [hasSeveralTeams]);

  if (!currentTeam || !hasSeveralTeams) return null;

  const switchTo = async (teamId: number) => {
    if (teamId === currentTeam.id) return;
    setIsSwitching(true);
    try {
      const res = await fetch("/api/team/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ teamId }),
      });
      if (!res.ok) throw new Error(`Switching team failed: ${res.status}`);
      // A full page load drops every cached query. The dashboard is used
      // because the current page may belong to the team being left.
      window.location.assign("/dashboard");
    } catch {
      toast.error("Could not switch team");
      setIsSwitching(false);
    }
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              disabled={isSwitching}
              aria-label={`Switch team, current team ${currentTeam.name}`}
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <UsersIcon />
              <span className="flex-1 truncate">{currentTeam.name}</span>
              <ChevronsUpDown className="ml-auto" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-56 rounded-xl"
            align="start"
            sideOffset={4}
          >
            {teams.map((team) => (
              <DropdownMenuItem
                key={team.id}
                onSelect={() => void switchTo(team.id)}
              >
                <span className="flex-1 truncate">{team.name}</span>
                {team.id === currentTeam.id ? <Check /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
