# Devices: the person's own computers

Owner: Cooper. Approved in full December 25, 2026, from the
[proposal](https://claude.ai/artifact/1cDXCNAHFYKr1pdxe4ScPn) and the
[mockups](https://claude.ai/artifact/4JkzPFF9228HRp7RFHHD8V).

## Watching

- [x] A small reporter for Mac and Windows that calls out to nohmi, every 30 seconds from a Mac and every minute
      from a PC. One line sets it up; the line works once, for half an hour.
- [x] Storage, memory, processor, temperature, battery, updates and backups, with 30 days of storage.
      What fills the disk, what can be cleared and whether there is a backup come from a Mac only.
- [x] Settings, Devices on iPhone, Mac and web, and a page for each computer.
- [x] A computer that is off shows the date its numbers are from.
- [x] An outside check every 15 minutes, because nohmi can't report that its own computer is down.

## Asking and acting

- [x] One yes or no at a time, in Devices and in Today: clear an exact list of files, make room, update,
      set up a copy, or remove a computer that has been silent for a month.
- [x] Wake through another computer at home, restart nohmi, restart a computer, clear a saved list.
- [x] Off, Look or Run for each connected app on each computer. Every app starts at Off. Waking is
      immediate with Run; a restart or a clear waits for the person's yes.
- [x] `list_computers`, `add_computer` and `run_computer_action` for an agent the person directs.
      The grants nohmi makes for the coordinator, Calendar and Tasks upkeep are refused outright. Mail
      upkeep uses the person's own Mail connection, so it is Off like any app until they turn it on.
- [x] A pending question is the person's: an agent sees that its own request is `asked`, and never the
      question list.

## After merging

- [x] Install the reporter on both Macs and compare its numbers with the Macs' own (December 25, 2026).
      System version, disk, uptime, updates and backup time matched. Two faults showed only there: measuring
      another account's whole home made macOS ask about its Desktop, and a named folder inside the
      person's own home was counted twice. Both are fixed with tests.
- [x] Set what the Mac that runs nohmi may do: restart nohmi, clear, and folders that are never touched.
- [x] Give up on `brctl quota` after 20 seconds: on one Mac it never answers, and a waiting report stops all
      the ones after it. A storage scan no longer starts while the last one is going.
- [x] Put reporter version 2 on the Mac that runs nohmi. It kept reporting during a storage scan.
- [x] Notice a part of the storage scan that failed. One scan lost its largest part when another program on
      that Mac ended it, and the page called the space the person's own files. A failed part now keeps its last
      size or shows as "Not measured yet", and is tried again after six hours. The check for a running scan
      goes by its process number, not by words that any program may use.
- [ ] Put that version on both Macs, once it is live, and see the right breakdown.
- [ ] Wake a sleeping Mac on the home network.
- [ ] Install on the Windows PC and wake it twice, once someone can turn it on.
- [ ] See the pages in a new iPhone build.

## Evidence

- Rules and wording: `packages/domain/src/computers.test.ts`.
- Pairing, reports, actions, access and answers against PostgreSQL:
  `apps/api/src/routes/computers.integration.test.ts`.
- Both reporters: `apps/api/src/computers/reporter.test.ts`. They run with stand-ins for macOS and Windows,
  so they do not prove a real computer. The Windows ones are skipped where PowerShell is missing.
- Two independent reviews of the first candidate, December 25, 2026. They found that no Mac could send a
  wake-up, no PC could report, and that a question could show other files than the ones it cleared. All
  required findings are fixed and tested.
- Every page: `apps/mobile/src/features/settings/devices.test.tsx`. The pages were looked at in a browser
  against a real API and database, in phone and desktop sizes, light and dark, not in an iPhone build.
