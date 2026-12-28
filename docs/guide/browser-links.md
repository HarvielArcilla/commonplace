# Browser links

A browser link lets someone view a file in a browser, on a computer or phone, without installing commonplace. Nothing is uploaded: the page comes directly from your computer.

## Create a link

1. Open the file and choose **Share**.
2. Under **View in a browser**, choose **Create browser link…**.
3. Set how long it works. Add a password, or choose **I approve each person**.
4. Choose **Create and copy**, and send the link.

The link works while commonplace is open on one of your computers. If none is online, the page says so and keeps trying. Changes you make appear on the page within a few seconds.

To end access, choose **Turn off…** beside the link. The file closes at once for everyone viewing it.

## What people can see

| Included | Not included |
|---|---|
| The current version of the file, as you’d export it | Earlier versions and edit history |
| Your name, as you set it in commonplace | Comments, unapproved suggestions, who has access |
| Only the file you chose | The folder it’s in, linked files, other files |
| Values in a spreadsheet | Formulas, hidden rows |
| Slides you present | Hidden slides, speaker notes |
| A photo as edited | The original, its location and camera details |

People can’t edit, comment or join. Someone who can view a file can always copy what they see.

Documents, spreadsheets, slides, designs, boards, paintings, maps, tables, project tasks, code, text, PDFs, photos, and Word, Excel, PowerPoint and OpenDocument files can be viewed. Video, music, notebooks, books and 3D models can’t yet.

## Who can create one

The owner and people who can share. A browser link isn’t available when:

- People who can only view or comment aren’t allowed to copy, since a browser can’t enforce it.
- Your IP address is hidden, since a browser connects to your computer directly.

An organization’s limits on how long links last also apply to browser links.

## How it works

The link opens a page on commonplace’s website. The part after `#` never leaves the browser, so the website doesn’t receive it. It contains a random secret and a fingerprint, neither of which is related to the file’s keys.

1. The browser sends an encrypted message through public introduction servers. They see two IP addresses and random data.
2. Your computer answers, and signs its answer with a key made for this link. The browser checks the signature against the fingerprint, so nobody else who has the link can pose as your computer.
3. The two connect directly, with encryption. Your computer checks the password or asks you, and then sends a finished page.
4. The browser shows that page in a frame that can’t run scripts, submit forms or load anything.

[Security](../SECURITY.md#browser-links) lists what was tested. [Privacy](../PRIVACY.md#your-ip-address) lists who can see your address.

## Use your own servers

In **Settings → Network → Browser links** you can replace the introduction servers with any [Nostr relay](https://github.com/nostr-protocol/nostr), including your own. You can also host the page yourself: copy the `open` folder and its fonts from [the site](../developers/building.md) to any web server, and enter its address. New links then use both.

## If a link doesn’t open

| The page says | What to do |
|---|---|
| This file isn’t available right now | Check that commonplace is open, online and unlocked on a computer that has the file. Some company networks block direct connections |
| This link is incomplete | Send the whole link again. Some apps cut off the end |
| This link is no longer available | It was turned off or expired. Create another |

To send something that works without your computer, use **Export → Web page** instead.
