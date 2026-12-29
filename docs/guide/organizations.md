# Organizations

An organization gives a company, class or club its own people, groups and folders. People get access when they join a group and lose it when they leave.

It runs on its members’ own computers, like everything in commonplace. There’s no server to rent and no administrator account.

## Set one up

1. Open **Settings → Organization** and choose **Create an organization…**.
2. Choose **Invite people…** and send everyone the same link.
3. Under **Groups**, create groups such as *Design* and add people.
4. Under **Folders**, add folders and choose which groups get each one, and at what level.

> [!IMPORTANT]
> Make a second person an admin immediately. If the only admin loses their computer and recovery key, nobody can manage the organization.

## Who can do what

| | Member | Admin |
|---|---|---|
| Open folders given to them | Yes | Yes, every folder |
| See who belongs to the organization | Yes | Yes |
| Add and remove people | | Yes |
| Change groups, folders and rules | | Yes |
| See members’ personal Drives | | **No** |
| Read private messages | | **No** |

If someone has access to a folder in more than one way, the higher level applies.

## Security levels

Under **Rules**, choose a level or set each rule yourself. Rules apply to every folder in the organization.

| Rule | Relaxed | Standard | Strict |
|---|---|---|---|
| Who can invite people from outside | Anyone who can share a folder | Anyone who can share a folder | Admins |
| Invite links work for up to | No limit | 30 days | 7 days |
| Outside access lasts up to | No limit | No limit | 90 days |
| Viewers can copy, print and export | Yes | Yes | No |
| Folders can be kept as ordinary files | Yes | Yes | No |
| Passphrase required | No | No | Yes |

Three more rules can be turned on with any level: [signing in with a company account](#sign-in-with-a-company-account), [recording who opens files](#record-who-opens-files) and [keeping removed files](#keep-removed-files).

Who may invite people is enforced by every computer in the organization. The other rules are applied by the app itself.

## When changes take effect

An admin’s computer has to be online to carry out a change, such as giving a new group member their folders. Any admin’s computer can do it, whoever made the change.

For this to work at any hour, add an [always-on computer](always-on.md) under **People → Always available**:

- As a **relay**, it holds files and messages for members who are offline, without being able to read them.
- As a **server**, it’s also an admin. It can read the organization’s folders, and adds people at any hour.

If two admins change the same setting without having seen each other’s change, the later one applies, and the other admin is told in Activity.

## Sign in with a company account

Members can be asked to confirm regularly that they still have their company account. Someone who leaves the company and loses the account then loses the organization’s folders too, without an admin having to remember.

It works with Microsoft Entra, Google Workspace, Okta and any service that supports OpenID Connect.

1. In your sign-in service, register commonplace as a desktop (native) app. Use the return address `http://127.0.0.1:47811/`, or `http://localhost` for Microsoft.
2. In **Rules**, choose **Set up…** next to *Sign in with a company account*. Enter the service’s address and the application ID.
3. Choose how often people sign in again, from every day to every 30 days.

| Service | Address |
|---|---|
| Microsoft Entra | `https://login.microsoftonline.com/<tenant ID>/v2.0` |
| Google Workspace | `https://accounts.google.com`, with your **Email domain** |
| Okta | `https://<company>.okta.com` |

Members sign in in their browser and have seven days for the first time. After that, the organization’s files stay closed on their computers until they sign in. Three days after a sign-in expires, admins’ computers remove the person’s access. Signing in again restores it. Admins are asked to sign in too, but never lose access.

There’s no server of ours in between. The service signs a note that says who signed in, and each admin’s computer checks the signature itself.

## Record who opens files

With **Record who opens files**, admins can see who opened which of the organization’s files, and when, under **Activity → Opened files**. Members can see in **Rules** that it’s on.

Each member’s app reports this itself, when an admin’s computer is online. Each admin’s computer keeps what it receives for a year. It’s a record for ordinary use, not proof against someone who modifies the app.

## Keep removed files

With **Keep files removed from folders**, admins’ computers keep a file for the time you choose after someone takes it out of a folder. It’s listed under **Folders → Removed, but kept**, and **Put back** returns it for everyone.

## Remove someone

Choose **Remove from…** in their menu under **People**. They lose every folder and its nested folders, commonplace deletes the copies it kept on their computers, and each folder gets a new key. Files they changed on disk outside commonplace aren’t deleted.

## Requests to a group

A group can accept requests from everyone in the organization, such as design work or IT help. Choose **Accept requests** in the group’s menu. See [Requests](../apps/projects.md#requests).

## Activity

**Activity** lists every change to people, groups, folders and rules. Each entry is signed by the admin who made it.
