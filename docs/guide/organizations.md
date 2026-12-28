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

Who may invite people is enforced by every computer in the organization. The other rules are applied by the app itself.

## When changes take effect

An admin’s computer has to be online to carry out a change, such as giving a new group member their folders. Any admin’s computer can do it, whoever made the change.

For this to work at any hour, add an [always-on computer](always-on.md) under **People → Always available**:

- As a **relay**, it holds files and messages for members who are offline, without being able to read them.
- As a **server**, it’s also an admin. It can read the organization’s folders, and adds people at any hour.

If two admins change the same setting without having seen each other’s change, the later one applies, and the other admin is told in Activity.

## Remove someone

Choose **Remove from…** in their menu under **People**. They lose every folder and its nested folders, commonplace deletes the copies it kept on their computers, and each folder gets a new key. Files they changed on disk outside commonplace aren’t deleted.

## Requests to a group

A group can accept requests from everyone in the organization, such as design work or IT help. Choose **Accept requests** in the group’s menu. See [Requests](../apps/projects.md#requests).

## Activity

**Activity** lists every change to people, groups, folders and rules. Each entry is signed by the admin who made it.
