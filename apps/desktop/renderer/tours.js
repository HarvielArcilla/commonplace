// What each introduction points at, and says (tour.js). `at` is a selector,
// or several: the first one on screen. A step whose thing isn't there is
// left out. Keep each to what someone needs in their first few minutes.

import { $t } from '@commonplace/words'

const MORE = { at: '[data-action="more"]', title: $t('More options'), text: $t('Version history, calls and export are in this menu. You can also reopen this introduction here.') }
const SHARE = { at: '[data-action="share"]', title: $t('Share'), text: $t('Create a link to invite people to view, comment or edit. Changes sync directly between your computers.') }
const PANEL = '#doc-margin'

export const TOURS = {
  drive: [
    { at: '#drive-nav-list', title: $t('Your Drive'), text: $t('My Drive is private to you. Shared folders appear below it and stay in sync with everyone in them. You can also open folders that are already on this computer.') },
    { at: '[data-action="new"]', title: $t('Create or add files'), text: $t('Create documents, spreadsheets, presentations, projects and more, or add files you already have, including Office, PDF and image files.') },
    { at: '.nav-find', title: $t('Search everything'), text: $t('Find files, text inside files, and any command or setting.') },
    { at: '[data-action="activity"]', title: $t('Activity'), text: $t('Mentions, replies and requests from other people appear here.') },
    { at: '#split', title: $t('Work side by side'), text: $t('Each file opens in its own tab. Use this button to show two at once.') },
    { at: '[data-action="profile"]', title: $t('Settings'), text: $t('Manage your backup, your other computers, privacy and language. You can reopen this introduction from here.') }
  ],
  paged: [
    { at: '[data-cmd="block"]', title: $t('Styles'), text: $t('Use heading styles to structure the document. They create the outline and the table of contents.') },
    { at: '[data-cmd="link"]', title: $t('Format and insert'), text: $t('Format text and insert links, images, tables, equations and footnotes. Type @ to mention a person, a file or a date.') },
    { at: '[data-cmd="mode"]', title: $t('Suggest changes'), text: $t('Switch from Editing to Suggesting to propose changes that others can accept or reject.') },
    { at: PANEL, title: $t('Outline and comments'), text: $t('This panel shows the document’s outline and its open comments.') },
    SHARE, MORE
  ],
  sheet: [
    { at: '.formula-bar', title: $t('Formula bar'), text: $t('Start with = to enter a formula, such as =SUM(A1:A10). Suggestions appear as you type.') },
    { at: '[data-cmd="format"]', title: $t('Number formats'), text: $t('Show values as currency, percentages, dates or a custom format.') },
    { at: '[data-cmd="chart"]', title: $t('Charts and pivot tables'), text: $t('Select a range, then insert a chart or summarize it with a pivot table.') },
    { at: '.sheet-tabs', title: $t('Sheets'), text: $t('Add, rename and reorder the sheets of this workbook.') },
    SHARE, MORE
  ],
  slides: [
    { at: PANEL, title: $t('Slides'), text: $t('Drag slides to reorder them. Right-click a slide for more options.') },
    { at: '[data-cmd="newSlide"]', title: $t('Add slides'), text: $t('Choose a layout for each new slide, then add text, shapes, images, tables and charts.') },
    { at: '[data-cmd="theme"]', title: $t('Themes and animation'), text: $t('Change the colors and typefaces of the whole presentation, and add transitions and animations.') },
    { at: '.tool-present', title: $t('Present'), text: $t('Present in full screen, or open the presenter view to see your notes and the next slide.') },
    SHARE, MORE
  ],
  project: [
    { at: ['#doc-rooms', '.project'], title: $t('Project areas'), text: $t('A project brings together its tasks, files, calendar and progress. Switch between them here.') },
    { at: '.project-room', title: $t('Overview'), text: $t('The overview shows what is due, overdue or blocked, and recent updates.') },
    SHARE, MORE
  ],
  markdown: [
    { at: '[data-cmd="block"]', title: $t('Write and format'), text: $t('Use the toolbar or type Markdown, such as # for a heading. The file is stored as plain Markdown.') },
    { at: '[data-cmd="pageLink"]', title: $t('Link pages'), text: $t('Type [[ to link to another page. Each page lists the pages that link to it.') },
    SHARE, MORE
  ],
  table: [
    { at: PANEL, title: $t('Tables and views'), text: $t('Show the same records as a grid, board, calendar, gallery or map.') },
    { at: '[data-cmd="add"]', title: $t('Add records'), text: $t('Each row is a record. Columns can hold text, numbers, dates, people, files, formulas and links to other tables.') },
    { at: '[data-cmd="automate"]', title: $t('Automate'), text: $t('Run actions when a record changes, such as adding a task or posting a message.') },
    SHARE, MORE
  ],
  whiteboard: [
    { at: '[data-cmd="tool-sticky"]', title: $t('Add notes and shapes'), text: $t('Choose a tool, then click or drag on the board.') },
    { at: '[data-cmd="tool-connect"]', title: $t('Connect shapes'), text: $t('Connectors stay attached when you move shapes. Use auto-arrange to lay out a diagram.') },
    SHARE, MORE
  ],
  design: [
    { at: '[data-cmd="tool-rect"]', title: $t('Drawing tools'), text: $t('Draw shapes, text, paths and frames. Hold Shift to keep proportions.') },
    { at: '.design-inspector', title: $t('Properties'), text: $t('Change the position, size, fill and effects of what you selected.') },
    { at: PANEL, title: $t('Layers'), text: $t('Select, reorder, hide and lock layers.') },
    { at: '[data-cmd="components"]', title: $t('Components'), text: $t('Turn a design into a reusable component. Changes to it update every instance.') },
    SHARE, MORE
  ],
  music: [
    { at: '.mu-bar', title: $t('Playback'), text: $t('Play, record, and set the tempo, key and loop.') },
    { at: '.mu-middle', title: $t('Tracks'), text: $t('Add a track, then drag in instruments, patterns or recordings. Double-click a clip to edit its notes.') },
    SHARE, MORE
  ],
  solid: [
    { at: '[data-cmd="sketch"]', title: $t('Start with a sketch'), text: $t('Draw a 2D profile on a plane or a face, and set its dimensions.') },
    { at: '[data-cmd="extrude"]', title: $t('Make it 3D'), text: $t('Extrude or revolve the sketch, then add holes, fillets and other features.') },
    { at: PANEL, title: $t('Parameters and steps'), text: $t('Edit any step or named dimension, and the model updates.') },
    SHARE, MORE
  ],
  map: [
    { at: '[data-cmd="tool-place"]', title: $t('Add places and routes'), text: $t('Select a tool, then click on the map. Double-click to finish a route or an area.') },
    { at: '.maps-search', title: $t('Find a place'), text: $t('Search for a town, or enter coordinates. The search works offline.') },
    { at: PANEL, title: $t('Layers'), text: $t('Group places in layers that you can show or hide. An imported file becomes its own layer.') },
    SHARE, MORE
  ],
  form: [
    { at: '[data-cmd="addQuestion"]', title: $t('Add questions'), text: $t('Choose from text, multiple choice, checkboxes, scales, dates and more.') },
    { at: '.form-tabs', title: $t('Questions and responses'), text: $t('Preview the form and view responses as they arrive. You can save responses to a table.') },
    { ...SHARE, text: $t('Create a link that lets people respond. Respondents can’t see each other’s answers.') }, MORE
  ],
  notebook: [
    { at: '[data-cmd="run"]', title: $t('Run cells'), text: $t('Press Shift+Enter to run a cell. Code runs on your computer, and only with your permission.') },
    { at: '[data-cmd="add-code"]', title: $t('Add cells'), text: $t('Combine code cells with formatted text.') },
    SHARE, MORE
  ]
}
