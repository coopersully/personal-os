# Chat

nohmi, Mail, Tasks, Calendar and Finances each have a chat, and all of them are one design. Only the
name, mark, color, words and starter questions differ, and they live in
`apps/mobile/src/components/chat/voice.ts`. The pieces are in the same folder. Never draw a bubble,
message field or waiting state of your own. Notes has no agent, so it uses nohmi's chat.

## What a person sees

- **Who is talking.** The person is on the right in the workspace's color, ink for nohmi. The agent is on
  the left under its round mark and name, shown once for each group.
- **When.** A time shows above the first message and after a pause of an hour or more. Nowhere else.
- **What it is about.** Records are pills inside the message, and each one opens the record.
- **Numbers.** A two-column table is a list of names and answers. Amounts in one unit get a bar each, as
  long as their share of the largest. Totals, mixed units and negative amounts get none.
- **Long replies.** The newest message is always whole. An earlier long one shows its start and “Show more”.
- **Is it working?** The mark breathes only while an agent is really working. Otherwise it says “Message
  saved” and when the next check is. Never fake typing.
- **Nobody to answer.** One card: “Connect your agent”. From a workspace's chat it also offers nohmi.
- **How to start.** An empty chat shows its mark and “Ask about your …”. Three starter questions sit over the
  message field while the chat is quiet. A tap writes one there and never sends it. They only ask; none
  changes a record. They
  hide while a decision waits or no agent can answer.
- **What waits.** Decisions wait as one line over the message field on a phone, so the page opens on the talk.

## Where chats open

Chat is the last page in the bar of Tasks, Mail, Finances and Calendar, so the header, the bar and the way back
stay where they are. It is never a round button or a page of its own on top. Tasks, Mail and Calendar show it
once an agent is connected; Finances always has it. nohmi's chat opens from the round button on Today, and
keeps the same frame with Back in the header. Today, Notes, Memory, Settings and Your week use nohmi's.

“Agent chat” in the iPhone header opens the chat of the workspace the person is in. The pane beside a page on
the web and Mac does the same.

## One frame

`ChatPage` and `ChatTranscript` in `components/chat/page.tsx` own every margin, so no chat sets its own:

- Messages, decisions and the message field keep the header's 18-point edge on a phone, 20 on a wide page and
  12 in the pane.
- The field sits 8 points above the bar, or above the home indicator when there is no bar, and above the
  keyboard when it is open.
- Messages fade into the page before they reach the header or the field. Loading, “Try again” and “Earlier messages” look the same everywhere.

Failures and confirmations follow [feedback](feedback.md), decisions follow [decisions](decisions.md), and a
new message arrives with `Arrived` from [loading and motion](loading-and-motion.md).
