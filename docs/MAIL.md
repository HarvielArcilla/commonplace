# commonMail

commonplace isn't an email provider and won't become one. commonMail
connects an account you already have, best a shared address like
hello@ your team, to a mailbox in your Drive, and everyone with that
mailbox reads it together. Mail archives open the same way, read-only.

## What's built (the starter)

- **A mailbox** is a file like any other (kind `mail`). Before anyone
  connects it, it shows how.
- **Connecting** asks for the address, password and IMAP server (filled in
  for Gmail, iCloud, Yahoo, AOL and Fastmail). The sign-in is checked, then
  kept in this computer's keychain, sealed by the system. It is never put
  in the mailbox or sent to anyone. A computer with no keychain can't
  connect. Port 993 is encrypted from the start; any other port must
  upgrade with STARTTLS, so a password never crosses the network in the
  clear.
- **Fetching** is done by the computer that connected, every five minutes
  while it runs: the newest 200 messages from the last 90 days at first,
  then whatever is new. It's read-only on the server: nothing is marked
  read, moved or deleted there. More computers can connect the same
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
- **Archives**: .eml (one message), .emlx (Apple Mail's own) and .mbox
  (many: Google Takeout, Apple Mail and Thunderbird exports) uploaded to
  the Drive open in the same reader, read-only. Attachments can be saved.

## Next

- **Sending**: replies and new mail through the account's SMTP server,
  sent by a computer that connected; written together like a document;
  waiting in an outbox when none is online.
- **Working the inbox together**: assign a conversation, mark it done,
  comments only the team sees.
- **More folders** than the inbox, and older mail on request.
- **Outlook**: Microsoft only allows its own sign-in (OAuth) now, so this
  needs an app registered with Microsoft (free). Company accounts may need
  an admin to approve it once.
- **Gmail without an app password**: Google treats every scope that can
  read mail as restricted and requires verification, so a user's own
  OAuth client, or app passwords, stay the way in for now.
- **Invites**: an .ics in the mail, accepted into commonCalendar.
- **Archives**: Outlook .msg and .pst.

## Bookings

A booking page has to reach people who don't have commonplace, and there's
no server. In order:

1. **By email**: someone writes to the connected address; the reply offers
   open times from commonCalendar; their answer books it and sends an
   invite.
2. **A page on a team's own server**, for teams that run one.
3. **The provider's own page**: when the account is Google or Microsoft,
   their booking pages, with commonCalendar's busy times kept in step.
