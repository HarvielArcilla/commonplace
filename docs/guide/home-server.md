# Home server

A home server is one of your own computers that stays on and keeps all of your files. Your laptop then needs to keep only what you use, and can get everything else from wherever you are. It’s optional: with one computer, or two that you keep in step, you don’t need one.

It’s signed in as you, like any computer you link, and it’s the full app: you can go on using it for work.

## Set it up

1. On the computer that will stay on, open **Settings → Your computers** and choose **Make this computer my home server…**. When you first open commonplace, the introduction asks the same question.
2. There, choose **Link another computer…**. On your laptop, choose **Transfer from another computer** in the introduction and enter the code.
3. Both computers show the same three words. Confirm that they match.
4. Your laptop asks what it’s for. Choose **I work on it**, and how much space your files may take.

If your computers are already linked, only the first step is needed. To save space on the others, set a limit under **Settings → Storage**.

## What each computer keeps

| | Home server | A computer with a storage limit | A computer without a limit |
|---|---|---|---|
| **Documents, spreadsheets and other commonplace files** | All | All | All |
| **Photos, videos and other uploads** | All of them, up to 2 GB each | What you’ve used recently, and what’s small | All |
| **Limits on other people’s files** | Apply, until you accept a file on any of your computers | Apply | Apply |

- Everything is listed on every computer. A file that’s only on the home server says so, and downloads when you open it. Videos and recordings start playing right away, while the rest downloads.
- On the home server, a large file that’s also in a folder kept as files takes its space on the disk once, where the disk allows it: on a Mac, and in the **commonplace** folder on Windows and Linux.
- When a computer nears its limit, the uploads you opened longest ago go first. Before removing a file, it asks the home server, which reads the whole file from its disk to be certain. Without a clear yes, nothing is removed.
- To have files with you on a trip, choose **Always keep on this computer** in the menu of a file or folder.

## Open its other folders

You can also open ordinary folders of the home server, such as Downloads or a disk of old photos, without adding them to commonplace.

1. On the home server, open **Settings → Your computers** and choose **Add a folder…** under **Open this computer’s folders from your other computers**.
2. On your laptop, the folder appears in the sidebar under the name of the home server.

Files open there to read, watch or listen to. To work on one, choose **Make a copy in My Drive** from its menu, or **Save a copy…** to put it on your laptop. Nothing in these folders can be changed from another computer, and only your own computers can see them. Hidden files aren’t shown.

## While your laptop is off or offline

- Edits made by people you share with go to the home server, and reach your laptop when it’s back.
- People you’ve invited are let in, and can download your files.
- What you write offline is saved on your laptop, and merges with everyone else’s changes when you reconnect.

## Keep it running

You can close the window: commonplace keeps working in the background, asks the computer not to sleep, and starts when you sign in. It takes about 200 MB of memory and 1% of one processor core when nothing is changing.

- **After a restart or a power cut,** it starts once someone signs in to the computer. If commonplace has a passphrase there, it also waits for that.
- **To start without anyone signing in,** turn on **Also run when nobody is signed in, such as after a power cut**. Your files can then be reached as soon as the computer is on, and also after you quit commonplace. Mail, calendars and automations wait until you open the app. Some computers need to be told to turn on again after a power cut, in their own settings.
  - The key to your files is then kept on the disk, so encrypt the disk if someone could take the computer. It can’t be combined with a passphrase.
  - On a Mac, this isn’t available with FileVault, which waits for someone to sign in. Without anyone signed in, macOS may also keep Desktop, Documents and Downloads closed to commonplace.
  - On Linux, it needs systemd.
- **Use a desktop or a mini PC.** A laptop left plugged in all the time can wear out or swell its battery.
- **Leave space on its disk.** When it’s full, it says so on all of your computers, and files stay where they are.
- **Back it up.** Files that are only there are lost if its disk fails. Pin what matters on another computer, or include the commonplace folder in the computer’s own backups.

## If your laptop is lost or stolen

Remove it on the home server, under **Settings → Your computers**. To cut it off completely, you need a [recovery key](recovery.md), so set one up beforehand. A [passphrase](recovery.md#protect-commonplace-with-a-passphrase) on the laptop protects what’s already on it. It’s optional.

## Change your mind

Choose **Stop using it as a home server…** at any time. Every file stays where it is. Your other computers download what they have room for, and can open the rest whenever that computer is on. Making another computer your home server works the same way.

To remove a home server from your computers, download the files that are only there first. commonplace offers to do that.

## When you can’t reach it

Your computers connect directly, which some networks don’t allow, such as in hotels or offices. Your files on the laptop still work. Try another network or your phone’s hotspot, or [add a relay](always-on.md) that both computers can reach. **Settings → Network → Check connection** says what your network allows.

## Home server or relay?

| | Home server | [Relay](always-on.md) |
|---|---|---|
| **Whose computer** | Yours, and only you use it | Rented, borrowed or shared |
| **Can read your files** | Yes, it’s signed in as you | No |
| **Keeps** | Everything in your Drive | Sealed copies of what you choose |

Don’t make a rented server your home server: whoever runs it could act as you.
