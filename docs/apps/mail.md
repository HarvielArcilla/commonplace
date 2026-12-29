# commonMail

commonMail connects an email account you already have and turns it into an inbox a team can share. It isn’t an email provider: your messages stay with yours.

## Connect an account

1. Choose **New → Mailbox**, open it and choose **Connect an account**.
2. Choose **Microsoft**, **Google** or **Another account**.
3. Sign in on the provider’s page, or enter the address and password. The servers are filled in for Gmail, iCloud, Yahoo, AOL and Fastmail.

| Provider | What to use |
|---|---|
| Outlook, Hotmail, Microsoft 365 | Microsoft’s own sign-in. It needs an [application ID](../guide/sign-in.md) |
| Gmail, Google Workspace | Google’s own sign-in with an [application ID](../guide/sign-in.md), or an app password. For the password, turn on 2-Step Verification, then create one under Security in your Google Account |
| iCloud | An app-specific password from account.apple.com |
| Yahoo, AOL, Fastmail | An app password from the account’s security settings |
| Others | Any provider with IMAP. Ask it for the IMAP and SMTP server names |

Your password or sign-in is stored in this computer’s keychain and is never shared, including with people who have the mailbox.

## What gets fetched

New mail arrives as the server receives it, while commonplace is open on the connected computer. It starts with the newest 200 messages from the last 90 days. Choose **Fetch older mail** for more.

commonMail reads the inbox and Sent. In the account settings, **Folders to show** adds others.

## Keep the inbox tidy

- **Archive**, **Delete** and **Move to…** file a conversation. Deleted mail goes to the account’s Trash.
- **Snooze** hides a conversation until later, or until there’s a reply.
- **Rules…** act on new mail as it arrives. A rule looks at who a message is from or to, its subject or its text, and can file it, mark it as read, or assign it to someone.
- **Automatic reply…** answers people while you’re away, between two dates, at most once every four days to each person. Mailing lists and automatic messages aren’t answered.

These changes are also made in the account, so your phone shows the same. To keep them in this mailbox only, turn off **Mark as read, move and delete in the account too** in the account settings.

Rules and automatic replies run on a computer that has the account, while commonplace is open.

## Share the inbox

Share a mailbox like any other file. Everyone who can edit it can:

- **Assign** a conversation to a person.
- **Mark as done** to clear it from the inbox. It returns if there’s a reply.
- **Add an internal note**, which only the team sees.
- Write a reply together. A draft is shared as you type it, like a document.

## How messages are sent

Mail is sent by the computer that has the account. If you write on a different one, your message waits for that computer. Its owner chooses whether to approve each message, or to **Send messages from others in this mailbox without asking me**, up to 300 a day.

If the connection fails partway through, the draft is marked *status unknown* and isn’t sent again by itself, so nobody receives it twice.

## Safety

- Remote images are blocked, because they can tell the sender that you opened a message.
- Messages can’t run scripts or load anything from the internet.
- A message that claims another message’s identity can’t replace it.
- Passwords are only sent over encrypted connections.

## Open saved mail

`.eml`, `.emlx`, `.mbox`, Outlook `.msg`, `.pst` and `.ost` files open as read-only mailboxes that you can search. Attachments can be saved.

## Limits

| | |
|---|---|
| Attachments in one message | 15 MB |
| Recipients in one message | 100 |
| Received message size | 25 MB |
| Text kept for each message | 200,000 characters |

Attachments aren’t copied to everyone. Saving one downloads it from the mail server, so it needs a computer that’s connected to the account.
