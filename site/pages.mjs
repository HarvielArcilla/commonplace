// What's on the documentation site, in order. The words of each page are its
// file in docs/ (also readable on GitHub); here is what surrounds them.
//
// Icons are commonplace's own: heavy on the left like a book's spine, and
// hairline elsewhere.

const icon = (spine, lines) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${spine}" stroke-width="2.3" stroke-linecap="butt"/><g stroke-width="1">${lines}</g></svg>`

export const APPS = [
  { path: 'apps/drive', doc: 'docs/apps/drive.md', name: 'commonDrive', group: 'Files and reading', color: '#2f6b55', line: 'Files, folders, tags, links and search, with each file in its own tab', icon: icon('M2.4 3v10', '<path d="M3.5 3.5h3l1.4 1.6h5.6v7.4h-10"/>') },
  { path: 'apps/docs', doc: 'docs/apps/docs.md', name: 'commonDocs', group: 'Office', color: '#4f6a8c', line: 'Paged and Markdown documents with comments, suggestions, math and mail merge', icon: icon('M3.4 1.5v13', '<path d="M4.5 2h5.5l3 3v9H4.5"/><path d="M10 2v3h3M7 8h3.5M7 10.5h3.5"/>') },
  { path: 'apps/sheets', doc: 'docs/apps/sheets.md', name: 'commonSheets', group: 'Office', color: '#3f7a56', line: 'Formulas, charts, pivot tables, conditional formatting and dashboards', icon: icon('M2.4 2.500v11', '<path d="M3.5 3h10.5v10H3.5M3.5 6.3h10.5M3.5 9.7h10.5M8.7 3v10"/>') },
  { path: 'apps/slides', doc: 'docs/apps/slides.md', name: 'commonSlides', group: 'Office', color: '#b0772f', line: 'Presentations with charts, tables, animations and a presenter view', icon: icon('M2.4 2.500v9', '<path d="M3.5 3h10.5v8H3.5M8 11v2.5M5.5 13.5h5M6 6h4.5M6 8.3h2.5"/>') },
  { path: 'apps/tables', doc: 'docs/apps/tables.md', name: 'commonTables', group: 'Office', color: '#8a6a3a', line: 'Linked records with typed columns, as a grid, board, calendar, gallery or map', icon: icon('M2.9 2v12', '<path d="M4 2.5h9.500v11H4M4 6h9.500M4 9.750h9.500M8 6v7.500"/>') },
  { path: 'apps/forms', doc: 'docs/apps/forms.md', name: 'commonForms', group: 'Office', color: '#8a5c8f', line: 'Forms whose responses only editors can read', icon: icon('M3.4 1.500v13', '<path d="M4.5 2h8.5v12H4.5M9 5.5h2M9 9.5h2"/><circle cx="7" cy="5.5" r=".9"/><circle cx="7" cy="9.5" r=".9" fill="currentColor"/>') },
  { path: 'apps/projects', doc: 'docs/apps/projects.md', name: 'commonProjects', group: 'Teamwork', color: '#6f5f9a', line: 'Boards, sprints, epics, timelines, dependencies and requests from other teams', icon: icon('M2.900 2v12.500', '<path d="M3.200 2.700h9.600l-2.200 3.200 2.200 3.200H3.200"/>') },
  { path: 'apps/calendar', doc: 'docs/apps/calendar.md', name: 'commonCalendar', group: 'Teamwork', color: '#2f7d80', line: 'Shared calendars that include project dates', icon: icon('M2.4 3v11', '<path d="M3.5 3.5h10.5v10H3.5M3.5 6.7h10.5M5.8 1.8v2.7M11 1.8v2.7"/><circle cx="10.8" cy="10.3" r=".9" fill="currentColor" stroke="none"/>') },
  { path: 'apps/messages', doc: 'docs/apps/messages.md', name: 'commonMessages', group: 'Teamwork', color: '#4a7a6a', line: 'Direct messages, group conversations and folder chats, encrypted end to end', icon: icon('M2.4 2.500v9', '<path d="M3.5 3H14v8H8.300l-2.800 2.500V11h-2M6.300 5.800h5M6.300 8.200h3.200"/>') },
  { path: 'apps/mail', doc: 'docs/apps/mail.md', name: 'commonMail', group: 'Teamwork', color: '#8c5a3c', line: 'Your existing email account as a shared inbox', icon: icon('M2.4 3v10', '<path d="M3.5 3.5h10.5v9H3.5M3.5 4.2l5.2 4.3L14 3.9"/>') },
  { path: 'apps/contacts', doc: 'docs/apps/contacts.md', name: 'commonContacts', group: 'Teamwork', color: '#486f8f', line: 'Shared address books', icon: icon('M3.4 1.500v13', '<path d="M4.5 2h8.5v12H4.5"/><circle cx="8.8" cy="6.3" r="1.6"/><path d="M6.3 11c.3-1.5 1.2-2.2 2.5-2.2s2.2.7 2.5 2.2"/>') },
  { path: 'apps/board', doc: 'docs/apps/board.md', name: 'commonBoard', group: 'Teamwork', color: '#a3852b', line: 'Whiteboards, flowcharts and diagrams', icon: icon('M2.4 2.500v9', '<path d="M3.5 3h10.5v8H3.5M5.7 13.8 6.7 11M11.3 13.8l-1-2.8M6 8.3l1.8-2.3 1.7 1.4L12 5"/>') },
  { path: 'apps/design', doc: 'docs/apps/design.md', name: 'commonDesign', group: 'Studio', color: '#a4566b', line: 'Vector graphics, components, automatic layout, print, prototypes and motion', icon: icon('M2.4 2v12', '<path d="M3.5 2.5H14v11H3.5"/><circle cx="7.7" cy="7" r="2"/><path d="M8.7 8.3h3v3h-3z"/>') },
  { path: 'apps/photos', doc: 'docs/apps/photos.md', name: 'commonPhotos', group: 'Studio', color: '#7a6a9a', line: 'RAW developing, color grading, layers, masks and retouching', icon: icon('M2.4 2.5v11', '<path d="M3.5 3H14v10H3.5M3.5 11l3.200-3.400 2.300 2.400 1.700-1.700L14 11.300"/><circle cx="10.600" cy="5.900" r=".9"/>') },
  { path: 'apps/video', doc: 'docs/apps/video.md', name: 'commonVideo', group: 'Studio', color: '#8a4f4a', line: 'A multitrack timeline with keyframes, chroma key, titles and captions', icon: icon('M2.4 2.5v11', '<path d="M3.5 3H14v10H3.5M7.200 5.700v4.600l3.800-2.300z"/>') },
  { path: 'apps/music', doc: 'docs/apps/music.md', name: 'commonMusic', group: 'Studio', color: '#4f6fa8', line: 'Instruments, drums, recording, a mixer and effects', icon: icon('M2.4 2v12', '<path d="M3.500 2.500H14v11H3.500"/><path d="M7.700 10.300V5.200l4-.9v5.100"/><circle cx="6.600" cy="10.300" r="1.100" fill="currentColor"/><circle cx="10.600" cy="9.400" r="1.100" fill="currentColor"/>') },
  { path: 'apps/paint', doc: 'docs/apps/paint.md', name: 'commonPaint', group: 'Studio', color: '#b0587d', line: 'Pressure-sensitive brushes, layers and retouching', icon: icon('M2.4 2v12', '<path d="M3.5 2.5H14v11H3.5"/><path d="M11.7 4.8 8.2 8.3M8.2 8.3c-.9-.4-1.7.1-1.8 1-.1.7-.4 1-1 1.3 1.5.5 3.5.2 3.5-1.3 0-.4-.2-.8-.7-1z"/>') },
  { path: 'apps/solids', doc: 'docs/apps/solids.md', name: 'commonSolids', group: 'Studio', color: '#6a7f8c', line: 'Parametric 3D modeling, with technical drawings and export for manufacturing', icon: icon('M2.400 2v12', '<path d="M3.500 2.500H14v11H3.500"/><path d="m8.800 4.600 3 1.500v3.800l-3 1.500-3-1.500V6.100z"/><path d="m5.800 6.100 3 1.500 3-1.500M8.800 7.600v3.800"/>') },
  { path: 'apps/code', doc: 'docs/apps/code.md', name: 'commonCode', group: 'Technical', color: '#5c6470', line: 'More than one hundred languages, live previews, Git and LaTeX', icon: icon('M2.4 2.500v11', '<path d="M7.7 5 5.2 8l2.5 3M11.5 5 14 8l-2.5 3"/>') },
  { path: 'apps/notebook', doc: 'docs/apps/notebook.md', name: 'commonNotebook', group: 'Technical', color: '#a8603a', line: 'Jupyter, R Markdown and Quarto notebooks, run with your own Python, R or Octave', icon: icon('M2.4 2v12', '<path d="M3.5 2.5h10.5v11H3.5M6 5.5h5.5M6 10.5h3.5"/><path d="m6 7.2 1.3.9L6 9"/><path d="M9 8.1h2.5"/>') },
  { path: 'apps/maps', doc: 'docs/apps/maps.md', name: 'commonMaps', group: 'Technical', color: '#3f7d78', line: 'Places, routes and areas on a globe or street map, with layers and notes', icon: icon('M2.4 3.200v10.300', '<path d="M3.500 3.400l3 .9 4-1.800 3.500 1v9.300l-3.500-1-4 1.800-3-.9M6.500 4.300v9.300M10.500 2.500v9.300"/>') },
  { path: 'apps/books', doc: 'docs/apps/books.md', name: 'commonBooks', group: 'Files and reading', color: '#7a5a3a', line: 'Customizable reading, with shared highlights', icon: icon('M3.4 1.5v13', '<path d="M4.5 2H13v12H4.5M4.5 11.700H13M7 5h3.700"/>') },
  { path: 'apps/pdfs', doc: 'docs/apps/pdfs.md', name: 'PDFs', group: 'Files and reading', color: '#a3392b', line: 'Notes, forms, signatures, page tools and redaction', icon: icon('M3.4 1.500v13', '<path d="M4.5 2h5.5l3 3v9H4.5M10 2v3h3"/>') }
]

// (Guides, reference and developer pages.)
export const PAGES = [
  { path: 'guide/install', doc: 'docs/guide/install.md', name: 'Install commonplace', group: 'Start here', line: 'macOS, Windows and Linux' },
  { path: 'guide/getting-started', doc: 'docs/guide/getting-started.md', name: 'Getting started', group: 'Start here', line: 'From a new copy to a shared document in ten minutes' },
  { path: 'guide/import', doc: 'docs/guide/import.md', name: 'Import from another app', group: 'Start here', line: 'Notion, Obsidian, Google Drive, Jira and Trello' },
  { path: 'guide/files', doc: 'docs/FILES.md', name: 'Supported files', group: 'Start here', line: 'What can be edited, viewed and stored' },
  { path: 'guide/sharing', doc: 'docs/guide/sharing.md', name: 'Sharing and access', group: 'Working together', line: 'Links, roles, end dates and passwords' },
  { path: 'guide/browser-links', doc: 'docs/guide/browser-links.md', name: 'Browser links', group: 'Working together', line: 'Showing a file to people without commonplace' },
  { path: 'guide/collaboration', doc: 'docs/guide/collaboration.md', name: 'Working together', group: 'Working together', line: 'Comments, approvals, calls and transcription' },
  { path: 'guide/organizations', doc: 'docs/guide/organizations.md', name: 'Organizations', group: 'Working together', line: 'Groups, folders and rules for a company, class or club' },
  { path: 'guide/sign-in', doc: 'docs/guide/sign-in.md', name: 'Microsoft and Google sign-in', group: 'Working together', line: 'Create the application ID that these providers ask for' },
  { path: 'guide/automations', doc: 'docs/guide/automations.md', name: 'Automations', group: 'Working together', line: 'When something happens, do something else' },
  { path: 'guide/ai-tools', doc: 'docs/guide/ai-tools.md', name: 'AI tools', group: 'Working together', line: 'Connect Claude, Cursor and other assistants to files you choose' },
  { path: 'guide/home-server', doc: 'docs/guide/home-server.md', name: 'Home server', group: 'Your computers', line: 'One of your computers keeps everything, and the others stay light' },
  { path: 'guide/always-on', doc: 'docs/guide/always-on.md', name: 'Relays and servers', group: 'Your computers', line: 'Keeping files available on computers that aren’t signed in as you' },
  { path: 'guide/recovery', doc: 'docs/guide/recovery.md', name: 'Backup and recovery', group: 'Your computers', line: 'Recovery keys, several computers and storage' },
  { path: 'guide/privacy', doc: 'docs/PRIVACY.md', name: 'Privacy', group: 'Trust', line: 'What leaves your computer, and who receives it' },
  { path: 'guide/security', doc: 'docs/SECURITY.md', name: 'Security', group: 'Trust', line: 'What has been attacked, what was found and what remains' },
  { path: 'reference/troubleshooting', doc: 'docs/reference/troubleshooting.md', name: 'Troubleshooting', group: 'Help', line: 'What to do when something doesn’t work' },
  { path: 'reference/glossary', doc: 'docs/reference/glossary.md', name: 'Glossary', group: 'Help', line: 'The terms commonplace uses' },
  { path: 'reference/settings', doc: 'docs/reference/settings.md', name: 'Settings', group: 'Look up', line: 'What each page of Settings is for' },
  { path: 'reference/shortcuts', doc: 'docs/reference/shortcuts.md', name: 'Keyboard shortcuts', group: 'Look up', line: 'Every app, on one page' },
  { path: 'reference/formulas', doc: 'docs/reference/formulas.md', name: 'Formula reference', group: 'Look up', line: 'Every function in commonSheets and commonTables' },
  { path: 'reference/limits', doc: 'docs/reference/limits.md', name: 'Limits', group: 'Look up', line: 'How large files can be, and what others can send you' },
  { path: 'reference/languages', doc: 'docs/LANGUAGES.md', name: 'Code languages', group: 'Look up', line: 'What commonCode highlights, by file name' },
  { path: 'developers/overview', doc: 'docs/developers/overview.md', name: 'Build with commonplace', group: 'Integrate', line: 'The three ways in, and how to choose' },
  { path: 'developers/mcp', doc: 'docs/developers/mcp.md', name: 'MCP server', group: 'Integrate', line: 'Connections, keys, permissions and errors' },
  { path: 'developers/mcp-tools', doc: 'docs/developers/mcp-tools.md', name: 'MCP tools', group: 'Integrate', line: 'Every tool, with its parameters and examples' },
  { path: 'developers/files-on-disk', doc: 'docs/developers/files-on-disk.md', name: 'Files on disk', group: 'Integrate', line: 'Using folders from scripts, editors and Git' },
  { path: 'developers/server', doc: 'docs/developers/server.md', name: 'Server command', group: 'Integrate', line: 'Running an always-on computer without a screen' },
  { path: 'guide/how-it-works', doc: 'docs/ARCHITECTURE.md', name: 'How it works', group: 'Under the hood', line: 'Peer to peer, from the file to the network' },
  { path: 'guide/merging', doc: 'docs/CRDTS.md', name: 'How changes merge', group: 'Under the hood', line: 'The rules for each kind of data, and the proofs' },
  { path: 'guide/performance', doc: 'docs/PERFORMANCE.md', name: 'Performance', group: 'Under the hood', line: 'Measurements with large files and many people' },
  { path: 'developers/building', doc: 'docs/developers/building.md', name: 'Build from source', group: 'Contribute', line: 'Running, testing and finding your way around' },
  { path: 'guide/translating', doc: 'docs/TRANSLATING.md', name: 'Translating', group: 'Contribute', line: 'English, Spanish, French and German so far' },
  { path: 'guide/roadmap', doc: 'docs/ROADMAP.md', name: 'Roadmap', group: 'Contribute', line: 'What comes next' }
]

// The parts of the site, in the bar across the top. Each has a page of its
// own that lists what's in it.
export const SECTIONS = [
  { id: 'guide', name: 'Guides', line: 'Learn commonplace step by step: installing, sharing, working together and staying in control.', groups: ['Start here', 'Working together', 'Your computers', 'Trust'] },
  { id: 'apps', name: 'Apps', line: 'What each app does, how its tools work, and what it opens and saves.', groups: ['Files and reading', 'Office', 'Teamwork', 'Studio', 'Technical'] },
  { id: 'reference', name: 'Reference', line: 'Shortcuts, formulas, settings and limits to look up, and help when something doesn’t work.', groups: ['Look up', 'Help'] },
  { id: 'developers', name: 'Developers', line: 'Connect AI tools and scripts, run a server, or work on commonplace itself.', groups: ['Integrate', 'Under the hood', 'Contribute'] }
].map((s) => ({ ...s, shelves: s.groups.map((g) => [g, [...APPS, ...PAGES].filter((p) => p.group === g)]) }))
