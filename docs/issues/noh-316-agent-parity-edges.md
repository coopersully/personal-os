# Tidy the agent parity edges left after PR 602

[NOH-316](https://linear.app/nohmi/issue/NOH-316): non-blocking findings from the independent
review of PR 602 (NOH-315). Rule (CS-19): agent tools show everything the app shows.

- [x] `list_waiting_mail_senders` pages: `limit` (up to 200, default 100), `cursor`, `nextCursor`;
      `total` still counts every waiting sender.
- [x] Finance question pages never fail on an unreadable pending question: it is listed under
      `unreadable` with its failing field paths only, and `nextAfter` continues past it.
- [x] Mail maintenance notes no longer claim later passes reach cut-off threads. An
      all-outstanding pass rereads the same 500 least recently updated threads; the note points to
      window passes.
- [x] OpenAPI documents `GET /v1/mail/senders/waiting` and `PUT /v1/mail/senders/screen-batch`.
- [x] New-sender answers record one Activity event each (`mail.sender_screened`,
      `mail.senders_screened`) with every address's earlier answer.
- [ ] Integration tests on the MacBook, review, merge.
