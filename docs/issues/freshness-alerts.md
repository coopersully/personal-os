# Stop the freshness alert firing for a refused iCloud password

Requested by Cooper on December 25, 2026: look through Grafana and the freshness alerts, and fix them.

## Findings

- "Connector freshness over 24 hours" fired without a break since production returned on December 22,
  and emailed every four hours. It was the only alert still firing.
- One iCloud account, added December 3, had never synced. Its mail was refused as a wrong password. Its
  calendar was recorded as a network failure and retried 448 times. The other connections were current.
- The CalDAV library reports a refused sign-in as an error without a status, so nohmi could not tell it
  from a network failure. A connection waiting for its owner is left out of freshness; a network
  failure is not. That mail was refused with the same password is why a wrong password is the likely
  cause here. The deployed fix will confirm it.
- During an outage, four rules reported the same missing data.

## Done

- [x] A refused iCloud Calendar sign-in is recorded as needing a new app password. The person is asked
      to reconnect and nohmi stops retrying. Outages and network failures still retry.
- [x] Tests run the real CalDAV library, so an upgrade that changes its errors fails them.
- [x] Grafana rules: one alert per outage, one reminder a day, and no repeated on and off emails. See
      [live alert rules](../../deploy/observability/README.md#live-alert-rules).

## Remaining

- [ ] After deployment: the account's next calendar attempt asks to reconnect, and the alert resolves.
- [x] The collector on the Mac Mini is restarted with the current `config.alloy`, so the app probe
      checks `app.nohmi.xyz`. The app.nohmi.xyz move did this, and all three probes pass.
