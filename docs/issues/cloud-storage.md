# Cloud storage: iCloud, Google and Dropbox in one place

Owner: Cooper. Approved in full December 25, 2026, from the
[feasibility report](https://claude.ai/artifact/BSx4VWqtobCQ8HeQc9rMvP) and the
[mockups](https://claude.ai/artifact/VvSRcdsCXPxj4ySLLcv4e2). Built on [Devices](devices.md).

## How full each account is

- [x] Google and Dropbox totals, read by nohmi. Google gives Gmail and Photos only as one sum.
- [x] iCloud totals, read by a Mac linked under Devices with `brctl quota`. Apple has no way in for other
      apps. nohmi never asks for an Apple password. The plan is a guess the person can correct.
- [x] One reading a day, a fill-up date after a week of them, and what each account costs from the
      person's own transactions.
- [x] Settings, Cloud storage on iPhone, Mac and web, and a page for each account.

## Asking and acting

- [x] One yes or no at a time, on the page and in Today: empty Google's trash before it is full, or stop
      paying for a Dropbox nobody uses.
- [x] File names and sizes, only when the person says so, with the biggest files and one search.
- [x] Off, Read or Change for agents in each Dropbox account, on top of each app's own access. A move or
      a rename happens at once. Anything for the trash waits for the person's yes. Both can be undone for
      30 days.
- [x] `get_cloud_storage`, `search_cloud_files`, `open_cloud_file`, `organize_cloud_files` and
      `undo_cloud_change` for an agent the person directs.

## iCloud files through the Mac

- [x] File names, sizes and dates of iCloud Drive, once the person turns them on in nohmi. The first Mac
      that can lists them every 6 hours. macOS asks the person on that Mac, one time. No file is
      downloaded, and `"icloud": false` in the reporter's settings keeps it out.
- [x] Agents move, rename and trash iCloud files under the same Off, Read or Change. The Mac makes the
      change only when the file is still the same, never replaces one, and puts it back on Undo.
- [x] (Dec 25) Tried on a MacBook with macOS 27.2: a full list of 1,217 files in a second, a move onto a
      taken name, the trash and both undos, also with a file that wasn't downloaded. Nothing was
      downloaded.
- [x] (Dec 25) The list and moves through launchd, with macOS's question answered. macOS's own way to
      trash a file wants access to the whole disk there, so the reporter moves it into iCloud's trash
      folder itself.
- [x] (Dec 25) The trash and its undo through launchd, built that way: also after a lost record, onto a
      name already in the trash, for a file that wasn't downloaded and for a document folder.

## After merging

- [x] (Dec 25) Merge the first part, PR 805.
- [ ] Deferred by Cooper on December 25: register nohmi with Dropbox and set `DROPBOX_CLIENT_ID`
      and `DROPBOX_CLIENT_SECRET` in production. Until then Dropbox is not offered.
- [x] (Dec 25) Turn on the Drive API in nohmi's Google project and declare the two Drive permissions.
- [x] (Dec 26) Fix what the review of PR 810 found, before any Mac gets the new reporter: saving before
      the account loaded could turn names off, a Mac's late answer was dropped, a second Mac could be
      sent the first one's undo or inherit its agent access, a list in progress could bring back a
      trashed file, and a move counted as failed when only its note couldn't be written.
- [ ] Set the reporter up again on the Macs, so they read iCloud.
- [ ] Link each real account once and compare its numbers with the provider's own page.
- [ ] See the pages in a new iPhone build.

## Not in this change

- Calling back a move a Mac already picked up. Turning agents down stops what still waits; a move the
  Mac did in that moment is shown as done and can be undone.
- Rolling the server back below PR 810 once a Mac has reporter version 2. The older server refuses its
  reports, so the Macs would need the older reporter too.
- Opening what is inside an iCloud file. An agent can find, move and trash it.
- Agents in Google files. That waits for an answer on Google's
  [AI agent rule](google-agent-access.md) of February 1, 2027.
- OneDrive. It waits for nohmi's Microsoft registration.

## Evidence

- Rules and wording: `packages/domain/src/cloud-storage.test.ts`.
- Linking, readings, questions, files, agent access and undo against PostgreSQL:
  `apps/api/src/cloud-storage/storage.integration.test.ts`. The providers are stand-ins, so it does not prove a
  real account.
- Every page: `apps/mobile/src/features/settings/cloud-storage.test.tsx`. The pages were looked at in a
  browser with sample data, in phone and desktop sizes, not in an iPhone build.
- iCloud through the Mac: `apps/api/src/computers/icloud-reporter.test.ts` runs the reporter's own programs on real
  files, with the call to nohmi as a stand-in. The server's side is in the integration
  test above.
