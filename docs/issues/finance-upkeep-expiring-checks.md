# Finance upkeep: checks that expire unread

Production health checks on December 22, 26, 30 and 31 reported upkeep runs that sat six hours in
`awaiting_agent_challenge` and closed without changing anything. The scheduled host was not missing:
it ran at 8 AM and 8 PM each day.

## Causes

- [x] The main one, since #861 on December 29: "needs review" also began to match settled
      transactions with a case still open, mostly possible transfers. Upkeep turned them into
      questions, then read each as changed evidence when saving, and started over every time. On
      December 31, run `36545922` restarted this way five seconds after its check was accepted.
- [x] Evidence preparation releases the run after every page, so a host has to call back once per
      page. When it stops early, the scheduled tick finishes preparing at one page a minute, after
      the host's session is over, and nobody is there for the check.
- [x] A rulebook change mid-run queued a replacement with no host. Approving a budget did this on
      December 30, not a deploy: `adc01e42` ended `finance_rulebook_changed` and `32d96e8c` replaced it.
- [x] The 8 PM host was then refused with "The current run belongs to a different host schedule",
      because the waiting run had no schedule at all.

## Fix

- [x] Upkeep asks only about transactions that carry the review flag. Lists and Review still show both.
- [x] A call follows one restart, so the new check opens in the same session.
- [x] One `maintain_finances` call keeps preparing until the check opens, for up to 25 seconds.
- [x] A replacement run keeps its host, and the host's call continues with it.
- [x] A scheduled start takes over an unhosted run that has waited 15 minutes with no submitted check.
- [x] Tests: settled transactions with an open case, one restart, paging, no progress, time limit,
      replacement, takeover, and refusals (just started,
      check submitted or resolved).

## After release

- [ ] Two scheduled Finance runs in a row settle without `finance_challenge_expired`.
