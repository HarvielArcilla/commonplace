# commonCalendar

commonCalendar is a calendar you can share like any other file. It shows events in each person’s own time zone, and can include the dates of your projects.

## Add an event

Select a day in the month view, or a time in the week or day view. The agenda lists what’s coming up. An event can have a location, notes, guests, a color, a reminder and a repetition.

Drag an event to another day to move it.

### Repeating events

Choose a common repetition, or **Custom…** for a rule such as “the last Friday of every other month”. Set an end date or a number of occurrences. When you delete one, choose whether to delete only that event or all of them.

### Reminders

Reminders appear from 1 day before to the start of the event, while commonplace is running.

## Invite people by email

Guests don’t need commonplace. This requires a mailbox connected in [commonMail](mail.md).

1. Add their email addresses under **Guests** and save the event.
2. Choose **Send**. commonplace asks before sending anything.

They can reply from any mail or calendar app. Their replies appear on the event, and they’re told if you change or delete it.

An invitation you receive in commonMail has **Accept**, **Maybe** and **Decline**, and is added to the calendar you choose.

## Find a time

In an event, choose **Find a time…**, select the calendars of the people and rooms involved, and pick one of the times when nobody is busy.

- Someone who doesn’t want to share details can create a calendar with **Show only when I’m busy…**. It shows busy and free times for the next 90 days, without titles, and you share it like any calendar.
- A meeting room can have a calendar of its own. An event there makes it busy.
- Set **Show as** to *Free* on an event that doesn’t block your time.

## Connect an online calendar

Under **Online** in the calendar’s sidebar:

| | Accounts | Changes |
|---|---|---|
| **Calendar account…** | iCloud, Fastmail, Nextcloud and any other CalDAV server | Both ways |
| **Google Calendar…** | Google, with its own sign-in. It needs an [application ID](../guide/sign-in.md) | Both ways |
| **Calendar link…** | Any `.ics` address, including Outlook’s | Read only |

The computer that connected keeps the calendar current for everyone who has it: accounts every five minutes and a few seconds after a change, links every half hour. The password and the address stay on that computer.

## Meeting notes

**Meeting notes** on an event creates a shared page with the date, location, attendees and agenda. For a repeating event, each page links to the previous one.

## Show project dates

**Show dates from** adds the deadlines, milestones and due tasks of the projects you choose. Only you see them there. To give everyone in a project one calendar, add the **Calendar** section to the [project](projects.md#sections) instead.

## Files

| | Formats |
|---|---|
| Opens and saves in place | `.ics` |
| Imports and exports | `.ics`, for Google Calendar, Apple Calendar and Outlook |

An imported `.ics` file is a copy from the time you imported it. To keep it current, connect it as a calendar link instead.
