# 02: One glance payload for Today, widgets, the morning notification, the menu bar and Siri

- **Status:** in review (#505)
- **Pull request:** #505, base #502
- **Decisions:** 9, 10, 17 (and the data behind 3, 4, 5, 13, 18)

## Scope

A versioned `TodayGlance` domain type (`packages/domain/src/today-glance.ts`). `GET /v1/today/glance`
(scope `today:read`), the API client method `getTodayGlance()`, and a read-only MCP tool,
`get_today_glance`. The payload carries:

- the verdict;
- up to 5 needs-you items in fixed order: overdue, timed today, due today;
- up to 3 checklist items;
- the next event with a leave-by time;
- the money line;
- the handled count;
- each source's checked-at time and coverage: covered, stale, failed, not connected or no access.

## Acceptance

- An unconnected or failed source is never counted as clear. A stale or failed connected source
  replaces the verdict with "Last checked 6:10".
- A source that cannot be read is marked failed and the rest of the glance still answers.
- Without an agent there are no reasons and no decision rows.
- A caller without a workspace's read scope gets `no_access` for that workspace.
- A provider that is briefly retrying keeps a fresh last result. The staleness limits are Mail 2 h,
  Calendar 6 h and Finances 36 h.

## Verification

- Unit tests: domain glance (17) and glance service (16), plus the OpenAPI, API client and MCP
  catalog, surface and server tests.
- `tsc` passes for domain, api, api-client and mcp. Biome and import boundaries pass.
- Not run: PostgreSQL-backed integration tests for the glance's reads.

## Follow-ups

- `leaveBy` is always null: events have no travel-time field.
- Decision rows cover schedule proposals only. Mail, Finance and rule decisions need a server-side
  decision queue.
- Finance reviews add no rows yet.
- The checklist uses `todayChecklistSeam` until the Tasks daily checklist (NOH-186, #470) lands.
- `handledCount` counts Mail only: rule-filed mail and agent archives, snoozes and drafts.
