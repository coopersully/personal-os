# Texting for every connected agent

Owner: Cooper. Requested December 30, 2026: any agent, in any model or chat, should be able to use
texting as an ordinary nohmi tool, with the same permissions as Memory and the workspaces.

- [x] The Agents page offers Off, Read or Change for Texting on every connected app. It was hidden unless
      the app already had it, so nobody could turn it on without connecting again.
- [x] `send_text_message` works in one call. A receipt is needed only when the person has texted since the
      last text to them. Repeated words are refused for ten minutes. The caps are unchanged.
- [x] `get_nohmi_context` and `find_nohmi_tools` name the parts of nohmi that are off for a connection and
      where the person turns them on.
- [x] A Texting page in the guide people and agents share.
- [x] The hourly and daily caps are counted under the lock, so texts sent at once can't pass them.
- [x] December 31, 2026 (Cooper): texting has no separate MCP. `/mcp/texting`, its sign-in and its setup
      step are gone, migration 0305 ends its old sign-ins, and the routine that answers texts runs on
      the ordinary connection.
- [ ] Follow-up, older than this work: raising any access of a connection that holds the exact Tasks or
      Calendar upkeep grant ends that grant's write limits (`routes/support.ts`). Texting is one more
      way to do that.
- [ ] After deployment, text Cooper's phone from an ordinary connection. This needs his number confirmed
      again (disconnected December 18) and Texting turned on for that app.

Not in this effort: answering an incoming text by itself still needs a Claude routine with an API
trigger. Other apps read waiting texts on their next run.

## Evidence

- `apps/api/src/texting/service.integration.test.ts`, `integration/workspace-agent/texting.integration.test.ts`
- `apps/mcp/src/tool-listing.test.ts`, `apps/mobile/src/features/settings/agent-pages.test.tsx`
