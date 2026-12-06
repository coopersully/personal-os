import { getDefaultWorkspacePreferences } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React, { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { SidebarProvider } from "@/components/ui/sidebar";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import finance from "./finance-fixtures.json";
import mail from "./mail-fixtures.json";

export function StoryHost({ children, workspace }) {
  const [client] = useState(() => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false },
        mutations: { retry: false },
      },
    });
    const records = [
      [["me"], { id: mail.thread.accountId, timezone: "UTC", planningTimezone: "UTC" }],
      [["finance-period-review", finance.review.id], finance.review],
      [["domain-profile", "calendar"], { status: "draft", preferences: {} }],
      [["mail-thread-stewardship", mail.thread.id], mail.stewardship],
      [["finance-budget-buckets", "2026-12"], { taxonomy: { buckets: [], categories: [] } }],
      [["finance-categories"], finance.categories],
      [["finance-reimbursements"], { reimbursements: [finance.claim] }],
      [["finance-questions", undefined], []],
      [["finance-action-reviews", undefined], []],
      [["plaid-status"], { available: false }],
      [
        ["mail-threads", "navigation-counts", []],
        { all: 3, unread: 1, starred: 0, snoozed: 0, sent: 0, drafts: 1 },
      ],
    ];
    for (const key of ["mail", "calendar", "finances", "tasks"])
      records.push([
        ["workspace-settings", key],
        { workspace: key, preferences: getDefaultWorkspacePreferences(key), revision: 1 },
      ]);
    for (const [key, value] of records) client.setQueryData(key, value);
    return client;
  });
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/" + workspace]}>
        <TooltipProvider>
          <SidebarProvider style={{ minHeight: 0 }} className="block min-w-0">
            {children}
          </SidebarProvider>
          <Toaster />
        </TooltipProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
export function Reopen({ label, children }) {
  const [open, setOpen] = useState(true);
  return open ? (
    children(() => setOpen(false))
  ) : (
    <Button onClick={() => setOpen(true)}>{label}</Button>
  );
}
