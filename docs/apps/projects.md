# commonProjects

A project is a shared folder with a goal. It keeps the tasks, schedule and files for one piece of work together, and everyone who has the folder has all of it.

![A project board in commonProjects](../images/project.webp)

## Start a project

1. Choose **New → Project** and name it. commonplace creates a folder for its files.
2. On **Home**, write the goal, and set a due date if there is one.
3. Add the first tasks, or paste a list of them.
4. Choose **Share** to add people.

To add a goal and tasks to an existing folder, choose **Convert to project** in its menu. Jira (`.csv`) and Trello (`.json`) exports import as projects.

## Sections

| Section | Contains |
|---|---|
| **Home** | The goal, status, next tasks, changes since your last visit, and files |
| **Tasks** | All the work, as a board, checklist, table, timeline, dependency tree or reports |
| **Files** | The project’s folder |
| **Calendar** | Deadlines, milestones, sprints, due dates and events in one month view |
| **Sprints** | Work planned in cycles, with a backlog |
| **Requests** | Work that people outside the project have asked for |

The last three are optional. Choose **Customize** to add or hide one. Hiding a section keeps its content.

## Tasks

### Add tasks quickly

Write the details on the same line as the name:

```
Fix the sign-in page /bug #web @tom !high *3 friday
```

| Write | Sets |
|---|---|
| `#web` | A label |
| `@tom` | The person it’s assigned to |
| `!high` | The priority: `!highest`, `!high`, `!medium`, `!low` or `!lowest` |
| `/bug` | The type |
| `*3` | Points |
| `friday`, `24 dec`, `in 3 days`, `2027-01-15` | The due date |
| `every week`, `every 2 months` | Repetition |

Text that isn’t recognized stays in the name, so `C#` and `me@home` are safe.

Paste a list to create several tasks at once. Indented lines become the tasks of an epic, and `(after Book the hall)` makes a task depend on another.

### What a task holds

A description that several people can edit together, an assignee, start and due dates, a priority, points, labels, a checklist, subtasks, links to files and other tasks, time spent, and any custom fields the project defines. **Updates** lists comments, status updates (*On track*, *At risk*, *Off track*) and every change.

Each task opens in its own tab, and has a link you can send to people in the project.

### Time spent

Choose **Add… → Time spent** in a task.

- **Start timer** counts while you work, even if you close commonplace. You can have one timer running at a time, and other people in the project see that you’re working on the task.
- **Add time…** records time you’ve already spent, such as `1h 30m`, `90m` or `1:30`, with a day and a note.
- **Set a plan…** says how long the task should take. The task then shows how much is left, or how far over it is.

**Reports** shows the time for each person and week, and the tasks that took the most. To get every entry, export the project as a **Timesheet (.csv)**.

### Types and levels

| Level | Use it for |
|---|---|
| Epic | A larger piece of work that contains tasks |
| Task | One piece of work |
| Subtask | A part of a task |

These are the only three levels. A **milestone** is a date by which something is reached. **Types** such as *Task*, *Bug* and *Story*, or ones you add, describe the kind of work and all behave the same way.

### Dependencies

A task can be blocked by another task, in this project or a different one. If a task is due to start before the one it depends on is finished, both are flagged, and commonplace offers to reschedule. It never moves a date without asking.

Someone who can’t open the other project sees that a dependency exists and whether it’s done, but not what it is.

## Views

| View | Best for |
|---|---|
| Board | Moving tasks through lists. Group rows by person, epic or priority |
| Checklist | Working through tasks in order |
| Table | Editing many tasks at once |
| Timeline | Seeing dates and overlaps |
| Dependencies | Seeing what blocks what. Drag from one task to another to link them |
| Reports | Burndown, workload and time for each person and week, velocity and throughput |

Filter any view and choose **Save as view…** to keep it for everyone in the project. In a saved view, *You* means whoever is looking at it.

### Control how work moves

In a list’s options:

- **Set a limit…** highlights the list when it holds more tasks than the limit.
- **Allowed moves…** chooses which lists a task can move to next, for example to require a review before *Done*.

## Sprints

Plan a sprint by dragging tasks from the backlog, then start it. When you complete it, choose where unfinished tasks go: the next sprint, another one, or the backlog.

## Requests

Turn on **Requests** so that people outside the project can ask it for work. Each person sees only their own requests.

1. In **Set up…**, list what people can request and any questions to ask them.
2. Share the queue.
3. For each request, choose **Accept**, **Ask a question**, **Forward…** or **Decline…**.

An accepted request becomes a task. The person who asked can follow its progress without seeing the project.

## My work

**My work** in the sidebar lists the tasks assigned to you in every project, earliest first. It also has a private inbox for tasks that don’t belong to a project.

## Link files from elsewhere

A project can link to files outside its folder. Linking doesn’t share them. The project shows who can’t open a linked file and lets its owner give them access.

## Exports and limits

Tasks export as `.csv` or as a Markdown checklist, and time as a timesheet in `.csv`. A task can link to 100 other tasks and 50 files, and hold 200 checklist items and 500 time entries. A project can have 40 custom fields and 60 saved views.
