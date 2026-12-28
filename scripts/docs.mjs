// Fills in the parts of the documentation that come from the code: what each
// AI tool takes, the limits and their defaults, every app's
// shortcuts, and the list of pages.
// Each goes between <!-- from the code: name --> and <!-- end -->.
//
//   npm run docs       (test/site.test.js fails when they're out of date)

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { TOOLS } from '../apps/desktop/src/ai/tools.js'
import { POLICY_FIELDS, POLICY_GROUPS } from '../packages/drive/src/policy.js'
import { APPS, SECTIONS } from '../site/pages.mjs'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8')
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ')
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---|').join('')}`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n')

const typeOf = (p) => (p.enum ? p.enum.map((x) => `\`${x}\``).join(', ') : p.type === 'array' ? `array of ${p.items.type}s` : p.type)
const takes = (name) => {
  const t = TOOLS.find((x) => x.name === name)
  if (!t) throw new Error(`There’s no tool called ${name}`)
  return table(['Parameter', 'Type', 'Required'], Object.entries(t.input).map(([k, p]) => [`\`${k}\``, typeOf(p), t.needs?.includes(k) ? 'Yes' : 'No']))
}

const size = (n) => { const u = ['bytes', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++ } return `${n} ${u[i]}` }
const said = ({ kind, default: d }) => (kind === 'bytes' ? (d ? size(d) : 'None') : kind === 'bool' ? (d ? 'On' : 'Off') : d.toLocaleString('en'))
const limits = () => table(['Setting', 'Default', 'Applies to'], Object.values(POLICY_FIELDS).filter((f) => f.group && f.group !== 'app').map((f) => [f.label, said(f), POLICY_GROUPS[f.group]]))

const shortcuts = () => APPS.flatMap((a) => {
  const found = /\n## Keyboard shortcuts\n([\s\S]*?)(?=\n## |$)/.exec(read(a.doc))
  return found ? [`## ${a.name}\n\n${found[1].trim()}`] : []
}).join('\n\n')

const index = () => SECTIONS.map((s) => `## ${s.name}\n\n${s.shelves.map(([g, list]) => `### ${g}\n\n${list.map((p) => `- [${p.name}](${p.doc.replace('docs/', '')}): ${p.line}`).join('\n')}`).join('\n\n')}`).join('\n\n')

const PARTS = { limits, shortcuts, index }
const partOf = (name) => (name.startsWith('tool ') ? takes(name.slice(5)) : PARTS[name]?.())
const MARK = /(<!-- from the code: ([^>]+?) -->\n)[\s\S]*?(<!-- end -->)/g

export const filled = (text) => text.replace(MARK, (all, open, name, end) => {
  const part = partOf(name)
  if (part == null) throw new Error(`Nothing in the code goes by “${name}”`)
  return `${open}\n${part}\n\n${end}`
})

// Every page with such a part: [file, as it is, as it should be].
export const pages = () => fs.readdirSync(path.join(root, 'docs'), { recursive: true }).filter((f) => f.endsWith('.md')).map((f) => path.posix.join('docs', f.split(path.sep).join('/'))).map((f) => [f, read(f)]).filter(([, text]) => text.includes('<!-- from the code: ')).map(([f, text]) => [f, text, filled(text)])

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const [f, was, now] of pages()) if (was !== now) { fs.writeFileSync(path.join(root, f), now); console.log(`Updated ${f}`) }
