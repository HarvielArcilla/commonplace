# commonMail

commonplace isn't an email provider and won't become one. commonMail
connects an account you already have, best a shared address like
hello@ your team, to a mailbox in your Drive, and everyone with that
mailbox reads and answers it together. Mail archives open the same way, read-only.

## What's built

- **A mailbox** is a file like any other (kind `mail`). Before anyone
  connects it, it shows how.
- **Connecting** is by Microsoft's or Google's own sign-in, in the browser
  (with an application ID: [guide/sign-in.md](guide/sign-in.md)), or asks
  for the address, password and IMAP server (filled in for Gmail, iCloud,
  Yahoo, AOL and Fastmail). The sign-in is checked, then
  kept in this computer's keychain, sealed by the system. It is never put
  in the mailbox or sent to anyone. A computer with no keychain can't
  connect. Port 993 is encrypted from the start; any other port must
  upgrade with STARTTLS, so a password never crosses the network in the
  clear.
- **Fetching** is done by the computer that connected, as the server says
  there's something (IDLE) and every five minutes in any case: the newest 200 messages from the last 90 days at first,
  then whatever is new, and older mail when asked. Its Sent folder comes
  too, so conversations are whole, and other folders if asked for. More computers can connect the same
  mailbox; each fetches, and messages are kept once.
- **What's kept** per message: who, when, the subject, the text (up to
  200,000 characters) and the HTML (up to 400,000), and each attachment's
  name and size. Attachments aren't copied to everyone: saving one fetches
  it again, so only a computer that connected can.
- **Reading**: conversations (by the references replies carry, then by
  subject) down the left, search across them, the conversation on the
  right. HTML mail is cleaned (no scripts, frames, forms or handlers) and
  shown in a sandboxed frame where nothing runs and nothing loads from the
  web, so tracking pictures never report back.
- **Archives**: .eml (one message), .emlx (Apple Mail's own), .msg and .pst
  (Outlook) and .mbox (many: Google Takeout, Apple Mail and Thunderbird exports) uploaded to
  the Drive open in the same reader, read-only. Attachments can be saved.

- **Writing**: replies, forwards and new messages, typed together like a
  document, with files (15 MB) and addresses from your contacts. A draft
  is part of the mailbox until it's sent.
- **Sending** goes through the account's own SMTP server, encrypted from
  the start (port 465) or upgraded before signing in, from a computer that
  connected. Written somewhere else, a message is asked of that computer:
  it waits there for somebody to press Send, or goes by itself if whoever
  connected it allows that (at most 300 a day).
- **Once, or it says so.** Only the computer a draft names sends it, and it
  is marked as going before it goes. If the line drops or the app stops
  in between, the draft says it may have gone and waits for a person.
- **The password goes only to the servers you signed in to.** Those are
  kept on the computer with it. The mailbox's own note of the server is
  for showing; changing it changes nothing.
- **Working through it together**: who has a conversation, done (until
  there's more), and notes only the team sees.
- **Invitations**: an invitation in the mail shows as one, and Going, Maybe
  or Can't go puts it in a calendar and tells whoever asked. Guests on an
  event in commonCalendar are emailed an invitation any calendar app reads;
  their answers land on the event, each only for themselves; and they're
  told when it changes or is off.

- **Filing**: archive, delete, move and mark as read. What someone does is
  noted in the mailbox (`mail.filed`), and a computer with the account does
  the same there, unless its owner turned that off. Snoozing hides a
  conversation until a time, or a reply.
- **Rules and the automatic reply** (`mail.rules`) act on new mail, once, on
  a computer with the account. The reply answers each person at most every
  four days, never a list, a robot or another automatic reply.

## Next

- **An application ID of commonplace's own**, so nobody has to make one:
  free with Microsoft; with Google, anything that reads mail needs a yearly
  security assessment that costs money, so a person's own ID, or an app
  password, stays the way in.

## Bookings

A booking page has to reach people who don't have commonplace, and there's
no server. In order:

1. **By email**: someone writes to the connected address; the reply offers
   open times from commonCalendar; their answer books it and sends an
   invite.
2. **A page on a team's own server**, for teams that run one.
3. **The provider's own page**: when the account is Google or Microsoft,
   their booking pages, with commonCalendar's busy times kept in step.
