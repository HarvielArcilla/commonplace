# Automations

An automation does something for you when something else happens, such as adding a task when a deal is won.

![An automation that adds a task when a deal is won](../images/automate.webp)

## Create one

1. Open **Settings → Automations** and choose **New automation…**, or choose **Automate…** in the menu of a file or folder.
2. Under **When**, choose what starts it.
3. Under **Then**, add up to five actions.
4. Check the preview, which shows what it would do for a real example.
5. Turn it on.

An automation applies to things that happen from then on. To run it for ones that already match, choose **Include them**.

## Triggers

| When | Options |
|---|---|
| A record in a table | Is added, or meets a condition such as *Stage is Won* |
| A task | Is done, or is in a list you choose |
| A form is submitted | |
| A file is added | To a folder you choose |
| A file is approved | |
| A scheduled time | Every day, weekday, week or month, at a time you choose |

## Actions

| Then | Notes |
|---|---|
| Add a task | To a project or your inbox, with an assignee and a due date |
| Add a record to a table | Fill in any columns |
| Update a column | Of the record that started it |
| Create a page | From a template or blank |
| Write a project update | A summary of what was finished and what’s next |
| Post in a folder’s chat | |
| Notify me | On this computer |

## Use values

Write a name in double braces to insert its value:

```
Send the contract to {{Name}} by {{Due}}
```

**Insert** lists what’s available. It depends on the trigger:

| Trigger | Values |
|---|---|
| Record | Every column, by its name |
| Task | `Task`, `Notes`, `Due`, `List`, `Assignee` |
| Form | Every question, and `Respondent` and `Submitted` |
| File | `File`, `Owner` |
| Any | `Date`, `Today`, `Weekday` |

## How they run

- **On your computer, in your name.** An automation runs while commonplace is open. What it missed while closed, it does the next time you open it.
- **Once for each thing.** A record that meets a condition starts the automation once, unless it stops meeting the condition and meets it again.
- **After ten seconds.** commonplace waits until a record or task hasn’t changed for ten seconds, so that it doesn’t act on something half typed.
- **Never in a chain.** What an automation creates doesn’t start another one.

If you can’t edit a file, an automation can’t either. The changes it makes are visible to everyone with the file. The automation itself is visible only to you.

## When one turns itself off

An automation stops, and says why, if it can’t complete an action, for example because a column was deleted, or if it runs more than 60 times in an hour. Fix the cause and turn it on again.

You can have up to 100 automations.
