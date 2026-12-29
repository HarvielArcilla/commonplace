# Backup and recovery

commonplace has no accounts, so nobody can reset your access. A recovery key brings back your identity, folders and files if you lose your computer. Set one up before you rely on commonplace.

## Set up recovery

1. Open **Settings → Recovery** and choose **Set up recovery…**.
2. Copy the recovery key, which has 25 letters and numbers, to a password manager or paper. It’s shown only once.
3. Check where your files will come back from:

| You have | What recovery restores |
|---|---|
| An [always-on computer](always-on.md) | Everything, with only the key |
| No always-on computer | Everything in a **backup file**, with the key. commonplace updates the file daily. Keep it somewhere other than this computer |

A backup file contains your documents, but not photos, videos and other uploads. Those come back from people you shared them with.

> [!WARNING]
> Anyone with your recovery key can take over your identity. Don’t store it beside the backup file, and don’t send it to anyone.

## Recover on a new computer

1. Install commonplace and choose **Recover your files** in the introduction.
2. Enter your recovery key. If you use a backup file, choose **Use a backup file…**.

Your always-on computer has to be turned on. Newer changes arrive from the people you share with.

## Use several computers

**Settings → Your computers** connects your own computers to one identity.

- **Link another computer…** keeps both in sync. Enter the code shown on one into the other within 15 minutes, and check that the three words match.
- **Move to another computer…** transfers everything to a new one.

### If a computer is lost or stolen

Turn on **Protect with recovery key…** before this happens. Each computer then has its own key, and removing one ends its access immediately.

Without that protection, every computer holds your account key, and removing one only asks it to sign out the next time it connects.

## If you lost everything

If someone loses every computer and has no recovery key, they start again with a new identity. The people they work with can give their access back:

1. Send them a link to any one file.
2. After they open it, choose **Replace with their new identity…** beside their old name in **Share**.
3. Call or meet them, and compare the number that’s shown.
4. Confirm. Their access to everything you manage moves to the new identity.

Files that only the lost identity owned can’t be transferred, unless they have a [co-owner](sharing.md#roles).

## Protect commonplace with a passphrase

**Settings → Security** can require a passphrase when commonplace starts. It’s optional. Until it’s entered, what commonplace stores can’t be read, even by someone who takes the disk. When commonplace locks, it closes and forgets its key, so a computer that’s taken while it’s on stays sealed and receives nothing more. Files sync again once you unlock it. A [home server](home-server.md), or a computer that keeps files for others, goes on syncing while it’s locked.

A passphrase can’t be reset. If you forget it, you need your recovery key. Folders kept as ordinary files aren’t covered.

## Limit how much space is used

**Settings → Storage** sets a limit for this computer.

- **With a [home server](home-server.md) or an [always-on computer](always-on.md)**, uploads that you haven’t opened for a while are kept only there when you get near the limit. They stay in your Drive and return when you open them. A file leaves this computer only after that one has read all of its own copy.
- **Without either**, commonplace first clears previews and temporary data. Then it asks. New files wait, and what you type is still saved. **Choose files to remove** says whether someone else has each file.

Documents always stay on your computer, and so does anything marked **Always keep on this computer**.
