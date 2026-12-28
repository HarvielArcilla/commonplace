# Browser links

A browser link lets someone without commonplace view a file, answer a form or leave comments in a browser, on a computer or phone. The page comes directly from your computer, or from an [always-on computer](always-on.md) of yours. The project operates no servers for it.

## Create a link

1. Open the file and choose **Share**.
2. Choose **View in a browser** (for a form, **Answer in a browser**), then **New browser link…**.
3. Choose how it should work:

| Option | What it does |
|---|---|
| **I approve each person** | You’re asked before anyone sees the file |
| **Let people comment** | People you approve can comment beside the file |
| **Keep it working while my computers are off** | Your always-on computer shows it when you’re offline |
| **Link expires after**, **Password** | When it stops working, and what people need to open it |
| **Link name** | Tells your links apart. For a form, it’s shown with the responses |

4. Choose **Create and copy**, and send the link.

Changes you make appear on the page within a few seconds. To end access, choose **Turn off…** beside the link. The file closes at once for everyone viewing it.

## Forms

Anyone with the link can fill in the form. Answers are encrypted in their browser so that only the people who can edit the form can read them. They appear with the other responses, under the name you gave the link.

Give each group its own link, such as “Parents” and “Teachers”, to tell their responses apart. The browser asks for nothing that identifies a person, so add a question for their name if you need it. A link doesn’t prevent someone from answering twice.

Turn off **Accepting responses** to close the form. The page then says so.

## Comments

People you approve can start a thread about the file and reply in it. You see their comments beside everyone else’s, marked “through a browser link”, and get a notification.

They see only the threads that began through the same link, and your replies to them. Your own comments stay private. The name shown is the one they typed.

## Video, music and notebooks

Video and audio start playing while the rest arrives. commonplace prepares a version that browsers can play, once, and keeps it on your computer until the file changes. A video is shown with your edits, at up to 1080p. Its location and camera details are removed.

A notebook shows its text, code and saved results. Charts appear as pictures. Nothing in it runs.

## While your computers are off

With an always-on computer, choose **Keep it working while my computers are off**. commonplace leaves an encrypted copy of the page there and replaces it when the file changes. The computer can’t read it, even if it’s only a [relay](always-on.md#what-it-keeps). Form responses wait there, also encrypted, until one of your computers is online to collect them.

- The page shows the file as it was when one of your computers was last online.
- Links where you approve people, including those with comments, need you to be online.
- If you turn a link off while the always-on computer is unreachable, it goes on showing the page until the two connect again. An expiration date takes effect either way.

Without an always-on computer, a link works while commonplace is open on one of your computers. If none is online, the page says so and keeps trying.

## What people can see

| Included | Not included |
|---|---|
| The current version of the file, as you’d export it | Earlier versions and edit history |
| Your name, as you set it in commonplace | Your comments, unapproved suggestions, who has access |
| Only the file you chose | The folder it’s in, linked files, other files |
| Values in a spreadsheet | Formulas, hidden rows |
| Slides you present | Hidden slides, speaker notes |
| A photo or video as edited | The original, its location and camera details |
| A form’s questions | Its responses |

People can’t edit or join. Someone who can view a file can always copy what they see.

Books, 3D models, and files that commonplace only stores can’t be shown yet.

## Who can create one

The owner and people who can share. A browser link isn’t available when people who can only view or comment aren’t allowed to copy, since a browser can’t enforce it.

If your [IP address is hidden](../PRIVACY.md#your-ip-address), links are available only through an always-on computer.

An organization’s limits on how long links last also apply to browser links.

## How it works

The link opens a page on commonplace’s website. The part after `#` never leaves the browser, so the website doesn’t receive it. It contains a random secret and a fingerprint, neither of which is related to the file’s keys.

1. The browser sends an encrypted message through public introduction servers. They see two IP addresses and random data.
2. Your computer answers, and signs its answer with a key made for this link. The browser checks the signature against the fingerprint, so nobody else who has the link can pose as your computer.
3. The two connect directly. Your computer checks the password or asks you, and then sends a finished page, encrypted with a key that comes from the link and the password.
4. The browser opens the page and shows it in a frame that can’t run scripts, submit forms or load anything. Forms, players and comments are drawn by the page itself, from text alone.
5. An answer or a comment is encrypted to a key that only your computers have, so others with the link can’t read it.

[Security](../SECURITY.md#browser-links) lists what was tested. [Privacy](../PRIVACY.md#your-ip-address) lists who can see your address.

## Use your own servers

In **Settings → Network → Servers** you can replace the introduction servers with any [Nostr relay](https://github.com/nostr-protocol/nostr), including your own. You can also host the page yourself: copy the `open` folder and its fonts from [the site](../developers/building.md) to any web server, and enter its address. New links then use both.

## If a link doesn’t open

| The page says | What to do |
|---|---|
| This file isn’t available right now | Check that commonplace is open, online and unlocked on a computer that has the file, or use an always-on computer. Some company networks block direct connections |
| This file couldn’t be shown | It may be too large: 80 MB for a page, 500 MB for a video |
| This link is incomplete | Send the whole link again. Some apps cut off the end |
| This link is no longer available | It was turned off or expired. Create another |

To send something that works without any computer of yours, use **Export → Web page** instead.
