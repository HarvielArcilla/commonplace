# Troubleshooting

Start with **Check connection**, in the ••• menu of a file or folder. It tests your network, looks for other people with the file, and says what to do.

## A shared file doesn’t arrive

| What Check connection says | What to do |
|---|---|
| No other computer with this file is online | Files arrive while someone who has them is online. Ask them to open commonplace, or use an [always-on computer](../guide/always-on.md) |
| This network blocks the type of traffic that commonplace uses | The network blocks outgoing UDP, which is common at companies, schools and hotels. Try another network or a phone’s hotspot, or ask the administrator to allow outgoing UDP |
| This network restricts direct connections | You can connect to most people, but not to someone whose network has the same restriction. An always-on computer connects both of you |
| Direct connections are turned off in Settings | You chose to hide your IP address, so files arrive only through an always-on computer |

Also check that:

- both computers run a current version of commonplace, in **Settings → Updates**
- your firewall allows commonplace, on private and public networks
- the invite link hasn’t expired or been used already.

## An invite link doesn’t work

- **It expired.** Links last 7 days unless the sender chose otherwise. Ask for a new one.
- **It was for one person.** A single-use link stops working after someone joins.
- **It’s waiting for approval.** The sender chose to approve each person, and has to be online to do so.
- **It was cut off.** Some apps break long links. Copy the whole link again.

## A file is paused

A file from someone else is paused if it’s larger than your limits, or if it’s a type that can run programs. Open it to see the reason and choose to download it. To change the limits, see [Limits](limits.md).

## Your system won’t open commonplace

commonplace isn’t signed with a paid developer certificate, so your system asks once.

- **macOS:** open **System Settings → Privacy & Security** and choose **Open Anyway**.
- **Windows:** choose **More info**, then **Run anyway**.
- **Linux:** run `chmod +x` on the AppImage first.

## Something was changed or deleted by mistake

- Press Mod+Z to undo your own change.
- Open **••• → History** and restore an earlier version.
- Look in the **Trash**, under **More** in the sidebar.
- For a change by an AI tool, choose **Restore** in **Settings → AI tools → Activity**.
- For a file on your computer that was edited in place, choose **Earlier versions…** in its menu. The last 20 are kept.

## A conversion looks different from the original

If fonts are missing from your computer, text is shown in a similar one and its layout can shift. Content that commonplace doesn’t support is kept in the file, and a notice lists it.

If something that should work doesn’t, [report it](https://github.com/HarvielArcilla/commonplace/issues) and attach the file if it isn’t private.

## The disk is filling up

Open **Settings → Storage** to see the largest files, set a limit, or empty the Trash. A folder kept as ordinary files uses its space twice.

## 3D models, photos or maps are blank

These use your computer’s graphics hardware. Update your graphics driver, and if maps are slow, turn off **Show the world as a globe when zoomed out** in **Settings → Appearance and language**.

## An AI tool can’t connect

- commonplace has to be open and unlocked.
- Restart the AI tool after setting it up.
- If the key was replaced or the tool was removed, choose **Set up again** in **Settings → AI tools**.
- If it says that it has no files, choose some for it there.

## A notebook doesn’t run

commonNotebook uses the Python, R or Octave on your computer. Install the language, then reopen the notebook. If a package is missing, install it in the same installation, or in a `.venv` in the notebook’s folder.

## You forgot your passphrase

It can’t be reset. Install commonplace again and choose **Recover your files**, with your [recovery key](../guide/recovery.md).

## Report a problem

Open an issue on [GitHub](https://github.com/HarvielArcilla/commonplace/issues) with your operating system, the version from **Settings → Updates**, what you did and what happened. For security problems, see [Security](../SECURITY.md).
