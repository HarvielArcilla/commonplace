// Has the system run the home server as the computer starts, before anyone
// signs in (home-alone.js). Each system has its own way, and asks the
// person's permission in its own window:
//
//   Linux    a systemd service of theirs, which goes on with nobody signed in
//   macOS    a launch daemon that runs as them (not with FileVault: then
//            nothing starts until someone has signed in)
//   Windows  a scheduled task at startup that runs as them
//
// None of them runs as an administrator.

import { $t } from '@commonplace/words'
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const NAME = 'commonplace-home'
const LABEL = 'org.commonplace.home'
const TASK = 'commonplace home server'
const PLIST = `/Library/LaunchDaemons/${LABEL}.plist`
const DECLINED = new Set([126, 127]) // pkexec: the person said no, or couldn't

const call = (program, args) => new Promise((resolve, reject) => execFile(program, args, { encoding: 'utf8', windowsHide: true }, (err, out, said) => {
  if (!err) return resolve(out)
  reject(Object.assign(new Error((said || err.message).trim()), { code: err.code }))
}))
const xml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// ---- what each system is told. program: [what to run, ...its arguments] ------------------

const quoted = (s) => `"${String(s).replace(/(["\\])/g, '\\$1').replace(/%/g, '%%').replace(/\$/g, '$$$$')}"`
export const unit = (program) => `[Unit]
Description=commonplace home server

[Service]
ExecStart=${program.map(quoted).join(' ')}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
`

export const plist = (program, user, home) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key><array>${program.map((a) => `<string>${xml(a)}</string>`).join('')}</array>
  <key>UserName</key><string>${xml(user)}</string>
  <key>EnvironmentVariables</key><dict><key>HOME</key><string>${xml(home)}</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
</dict></plist>
`

// (As Windows splits them again: backslashes count only before a quote.)
const argument = (s) => `"${String(s).replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`
export const task = ([command, ...args], user) => `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>
  <Principals><Principal id="me"><UserId>${xml(user)}</UserId><LogonType>S4U</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Hidden>true</Hidden>
  </Settings>
  <Actions Context="me"><Exec><Command>${xml(command)}</Command><Arguments>${xml(args.map(argument).join(' '))}</Arguments></Exec></Actions>
</Task>
`

// ---- telling it ---------------------------------------------------------------------------

const LINUX = {
  file: () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'systemd', 'user', `${NAME}.service`),
  why: () => (fs.existsSync('/run/systemd/system') ? null : $t('This needs systemd, which this computer doesn’t have.')),
  async install (program) {
    const user = os.userInfo().username
    // (First what may be refused.)
    await call('loginctl', ['enable-linger', user]).catch(() => call('pkexec', ['loginctl', 'enable-linger', user]))
    fs.mkdirSync(path.dirname(this.file()), { recursive: true })
    fs.writeFileSync(this.file(), unit(program))
    await call('systemctl', ['--user', 'daemon-reload'])
    await call('systemctl', ['--user', 'enable', NAME])
    await call('systemctl', ['--user', 'restart', '--no-block', NAME])
  },
  async uninstall () {
    await call('systemctl', ['--user', 'disable', '--now', NAME]).catch(() => {})
    fs.rmSync(this.file(), { force: true })
    await call('systemctl', ['--user', 'daemon-reload']).catch(() => {})
  }
}

const sh = (s) => `'${String(s).replace(/'/g, '\'\\\'\'')}'`
const MAC = {
  why: async () => ((await call('/usr/bin/fdesetup', ['isactive']).catch(() => '')).trim() === 'true' ? $t('This Mac uses FileVault, so nothing can start until someone signs in after a restart.') : null),
  // (root: how a command is run as an administrator.)
  async install (program, { dir, root = this.root }) {
    const made = path.join(dir, `${LABEL}.plist`)
    fs.writeFileSync(made, plist(program, os.userInfo().username, os.homedir()))
    try { await root(`/bin/launchctl bootout system/${LABEL} 2>/dev/null; /usr/bin/install -o root -g wheel -m 644 ${sh(made)} ${PLIST} && /bin/launchctl bootstrap system ${PLIST}`) } finally { fs.rmSync(made, { force: true }) }
  },
  async uninstall ({ root = this.root } = {}) {
    if (fs.existsSync(PLIST)) await root(`/bin/launchctl bootout system/${LABEL}; /bin/rm -f ${PLIST}`)
  },
  root: (command) => call('/usr/bin/osascript', ['-e', `do shell script "${command.replace(/(["\\])/g, '\\$1')}" with administrator privileges`])
}

const WINDOWS = {
  why: () => null,
  async install (program, { dir, root = this.root }) {
    const made = path.join(dir, `${NAME}.xml`)
    fs.writeFileSync(made, `\uFEFF${task(program, `${process.env.USERDOMAIN}\\${process.env.USERNAME}`)}`, 'utf16le')
    try { await root(`schtasks /Create /F /TN "${TASK}" /XML "${made}" && schtasks /Run /TN "${TASK}"`) } finally { fs.rmSync(made, { force: true }) }
  },
  async uninstall ({ root = this.root } = {}) {
    await root(`schtasks /End /TN "${TASK}" & schtasks /Delete /F /TN "${TASK}"`)
  },
  // (Encoded, so nothing in a path is read as a command on the way.)
  root (command) {
    const line = `$p = Start-Process cmd.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '/d /s /c "${command.replace(/'/g, '\'\'')}"'; exit $p.ExitCode`
    return call('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(line, 'utf16le').toString('base64')])
  }
}

const SYSTEMS = { linux: LINUX, darwin: MAC, win32: WINDOWS }
const here = () => SYSTEMS[process.platform]

// Why it can't be done on this computer, or null.
export const whyNot = async () => (here() ? here().why() : $t('This isn’t available on this system.'))

// options: { dir: a folder for a moment, root: for trying it out }
export async function install (program, options) {
  try { await here().install(program, options) } catch (err) {
    if (DECLINED.has(err.code) || /-128|cancell?ed/i.test(err.message)) throw new Error($t('Permission wasn’t given, so nothing was changed.'))
    throw err
  }
}
export const uninstall = (options) => here().uninstall(options)
