// Every app that has a file type of its own: what the desktop app opens, and
// what a server can keep in full.
import { docsApps } from '@commonplace/docs'
import { sheetsApp } from '@commonplace/sheets'
import { dashboardApp } from '@commonplace/dashboard'
import { slidesApp } from '@commonplace/slides'
import { tablesApp } from '@commonplace/tables'
import { projectsApp } from '@commonplace/projects'
import { taskApp } from '@commonplace/tasks'
import { requestsApp } from '@commonplace/requests'
import { calendarApp } from '@commonplace/calendar'
import { whiteboardApp } from '@commonplace/whiteboard'
import { designApp } from '@commonplace/design'
import { paintApp } from '@commonplace/paint'
import { musicApp } from '@commonplace/music'
import { solidsApp } from '@commonplace/solids'
import { mapsApp } from '@commonplace/maps'
import { formsApp } from '@commonplace/forms'
import { codeApp } from '@commonplace/code'
import { notebookApp } from '@commonplace/notebook'
import { mailApp } from '@commonplace/mail'
import { contactsApp } from '@commonplace/contacts'

export const APPS = [...docsApps, sheetsApp, dashboardApp, slidesApp, tablesApp, projectsApp, taskApp, requestsApp, calendarApp, whiteboardApp, designApp, paintApp, musicApp, solidsApp, mapsApp, formsApp, codeApp, notebookApp, mailApp, contactsApp]
