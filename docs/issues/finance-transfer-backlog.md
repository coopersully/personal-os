# Finance transfer review backlog

About 800 transfers wait in Finances Review in production (Dec 16, 2026: 801 open review
cases, 743 of them `possible_transfer`). This checklist tracks clearing them through nohmi's own
preview, owner-approval and undo paths.

## Why the backlog stays flat

- Upkeep only flags transfer candidates. By design it never pairs them; only an owner-confirmed,
  revision-bound review batch may exclude a pair from spending.
- No batches had been prepared, so nothing reached the owner.
- 213 of the 218 SoFi vault pairs could not be prepared at all: the savings-side leg
  ("To Tithes Vault") carries the vault's purpose as its provider category and was marked
  `confirmed` alone by a legacy heuristic, so the pair validator rejected it.

## Tasks

- [x] Accept bank vault wording as transfer evidence inside one provider connection, and let an
      unbound legacy confirmation be paired (receipt-bound legs stay excluded).
- [ ] Admit missing provider direction and currency on the legacy vault legs from provider evidence.
- [ ] Prepare transfer-pair batches and publish them to Finances chat for one-tap owner approval.
- [ ] Ask the owner about one-sided movements (Venmo, recurring "SoFi" withdrawals) instead of guessing.
- [x] Same-day duplicate amounts between SoFi Savings and Checking (about 60 legs) and repeated
      sub-$1 vault round-ups (34 legs) pair 1:1 when their counterparts are interchangeable
      duplicates inside one connection (closed same-account, same-day, same-amount group).

## Acceptance evidence

- `review-batch-service.integration.test.ts`: vault pair across one connection previews and
  applies; across two connections and with a receipt-bound leg it is rejected. Full file: 139 passed.
- `review-batch-service.integration.test.ts`: two identical outs and two identical ins pair 1:1
  in one batch; three outs against two ins pair two and reject the third; counterparts differing
  by posting day or account still reject. Full file: 146 passed.
