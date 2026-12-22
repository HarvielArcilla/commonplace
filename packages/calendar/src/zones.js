// Times written with a time zone's name ("TZID=America/New_York"), to and
// from the moment they are.

// Outlook's names, as everyone else's.
const WINDOWS = {
  'UTC': 'UTC', 'GMT Standard Time': 'Europe/London', 'Greenwich Standard Time': 'Atlantic/Reykjavik', 'W. Europe Standard Time': 'Europe/Berlin', 'Central Europe Standard Time': 'Europe/Budapest', 'Romance Standard Time': 'Europe/Paris', 'Central European Standard Time': 'Europe/Warsaw', 'E. Europe Standard Time': 'Europe/Chisinau', 'GTB Standard Time': 'Europe/Bucharest', 'FLE Standard Time': 'Europe/Kiev', 'Turkey Standard Time': 'Europe/Istanbul', 'Israel Standard Time': 'Asia/Jerusalem', 'Egypt Standard Time': 'Africa/Cairo', 'South Africa Standard Time': 'Africa/Johannesburg', 'Russian Standard Time': 'Europe/Moscow', 'Arab Standard Time': 'Asia/Riyadh', 'Arabian Standard Time': 'Asia/Dubai', 'Iran Standard Time': 'Asia/Tehran', 'Pakistan Standard Time': 'Asia/Karachi', 'India Standard Time': 'Asia/Kolkata', 'Bangladesh Standard Time': 'Asia/Dhaka', 'SE Asia Standard Time': 'Asia/Bangkok', 'China Standard Time': 'Asia/Shanghai', 'Singapore Standard Time': 'Asia/Singapore', 'Taipei Standard Time': 'Asia/Taipei', 'W. Australia Standard Time': 'Australia/Perth', 'Tokyo Standard Time': 'Asia/Tokyo', 'Korea Standard Time': 'Asia/Seoul', 'AUS Central Standard Time': 'Australia/Darwin', 'Cen. Australia Standard Time': 'Australia/Adelaide', 'AUS Eastern Standard Time': 'Australia/Sydney', 'E. Australia Standard Time': 'Australia/Brisbane', 'New Zealand Standard Time': 'Pacific/Auckland', 'Hawaiian Standard Time': 'Pacific/Honolulu', 'Alaskan Standard Time': 'America/Anchorage', 'Pacific Standard Time': 'America/Los_Angeles', 'US Mountain Standard Time': 'America/Phoenix', 'Mountain Standard Time': 'America/Denver', 'Central Standard Time': 'America/Chicago', 'Canada Central Standard Time': 'America/Regina', 'Central America Standard Time': 'America/Guatemala', 'Eastern Standard Time': 'America/New_York', 'US Eastern Standard Time': 'America/Indianapolis', 'SA Pacific Standard Time': 'America/Bogota', 'Atlantic Standard Time': 'America/Halifax', 'Newfoundland Standard Time': 'America/St_Johns', 'E. South America Standard Time': 'America/Sao_Paulo', 'Argentina Standard Time': 'America/Buenos_Aires', 'Pacific SA Standard Time': 'America/Santiago'
}

const made = new Map()
function clock (tzid) {
  const name = WINDOWS[tzid] || String(tzid || '').replace(/^\/[^/]+\/(?:[^/]*\/)?(?=[A-Z][a-z]+\/)/, '')
  if (!made.has(name)) {
    let f = null
    try { f = name ? new Intl.DateTimeFormat('en-US', { timeZone: name, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }) : null } catch {}
    made.set(name, f)
  }
  return made.get(name)
}
export const knows = (tzid) => Boolean(clock(tzid))

// What a clock there says at a moment: [y, m, d, h, min, s].
export function there (ms, tzid) {
  const p = Object.fromEntries(clock(tzid).formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]))
  return [p.year, p.month, p.day, p.hour, p.minute, p.second]
}

// The moment a clock there says this.
export function moment ([y, m, d, h, min, s], tzid) {
  const want = Date.UTC(y, m - 1, d, h, min, s)
  let at = want
  for (let i = 0; i < 2; i++) { const [Y, M, D, H, Mi, S] = there(at, tzid); at += want - Date.UTC(Y, M - 1, D, H, Mi, S) }
  return at
}
