// Datum, deadlines och statusar

export const STATUSES = [
  { key: 'Ej sökt', color: '#8d8a99' },
  { key: 'Ska söka', color: '#d4ff5c' },
  { key: 'Sökt', color: '#7cc7ff' },
  { key: 'Test', color: '#c3a6ff' },
  { key: 'Intervju', color: '#ffcf6b' },
  { key: 'Case/Assessment', color: '#ffab8a' },
  { key: 'Slutintervju', color: '#ffb86b' },
  { key: 'Erbjudande', color: '#6be3a0' },
  { key: 'Antagen', color: '#3ee07a' },
  { key: 'Tackat nej', color: '#a59fb3' },
  { key: 'Nekad', color: '#ff6b6b' },
]
export const statusColor = (s) => STATUSES.find((x) => x.key === s)?.color || '#5b5866'
// Räknas som "aktiv ansökan" (inte Ej sökt / tomt)
export const isActive = (s) => !!s && s !== 'Ej sökt'
export const IN_PROCESS = ['Sökt', 'Test', 'Intervju', 'Case/Assessment', 'Slutintervju']
export const INTERVIEWS = ['Intervju', 'Case/Assessment', 'Slutintervju']

export const EDUCATIONS = ['Ekonomi', 'Ingenjör', 'IT/Systemvetare']

// Dagens datum lokalt (inte UTC)
export const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d) }

export function daysLeft(deadline) {
  if (!deadline) return null
  const t = parseDate(todayStr())
  return Math.round((parseDate(deadline) - t) / 86400000)
}

export const isClosed = (p) => p.closed || (p.deadline && daysLeft(p.deadline) < 0)

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec']
export const fmtDate = (s) => { if (!s) return ''; const d = parseDate(s); return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` }

export function deadlineLabel(p) {
  if (p.closed) return { big: 'Stängd', tone: 'closed' }
  const n = daysLeft(p.deadline)
  if (n === null) return { big: 'Okänt', tone: 'unknown' }
  if (n < 0) return { big: 'Stängd', tone: 'closed' }
  const pre = p.deadline_estimated ? 'ca ' : ''
  if (n === 0) return { big: 'Idag!', tone: 'urgent' }
  if (n === 1) return { big: pre + '1 dag', tone: 'urgent' }
  return { big: `${pre}${n} dagar`, tone: n <= 3 ? 'urgent' : n <= 7 ? 'soon' : p.deadline_estimated ? 'est' : 'ok' }
}

// Gissar ett slutdatum från texter som "6 jan 2027", "Öppnar december 2026", "Våren 2027"
const FULL = ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
const lastDay = (y, m) => new Date(y, m + 1, 0).getDate()
const iso = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
const monthIdx = (w) => { w = w.toLowerCase(); const i = FULL.findIndex((f) => f.startsWith(w.slice(0, 3))); return i }

export function guessDeadline(text) {
  if (!text) return null
  const t = text.toLowerCase()
  if (/stängd/.test(t)) return null
  // exakta datum: ta det sista som står (t.ex. "4 januari - 29 januari 2027")
  const exact = [...t.matchAll(/(\d{1,2})\s+([a-zåäö]{3,})\.?\s+(\d{4})/g)].filter((m) => monthIdx(m[2]) >= 0)
  const onlyOpening = /^öppnar\s+\d/.test(t.trim()) && !/[-–]/.test(t)
  if (exact.length && !onlyOpening) {
    const m = exact[exact.length - 1]
    return { date: iso(+m[3], monthIdx(m[2]), +m[1]), estimated: false }
  }
  // "december 2026", "januari – mars 2027" → sista dagen i sista nämnda månaden
  const months = [...t.matchAll(/([a-zåäö]{3,})\s*(?:[-–\/]\s*[a-zåäö]+\s*)?(\d{4})/g)].filter((m) => monthIdx(m[1]) >= 0)
  if (months.length) {
    const m = months[months.length - 1]
    const words = t.match(/[a-zåäö]+/g).filter((w) => monthIdx(w) >= 0)
    const mi = monthIdx(words[words.length - 1])
    return { date: iso(+m[2], mi, lastDay(+m[2], mi)), estimated: true }
  }
  const y = t.match(/(\d{4})/)?.[1]
  if (!y) return null
  if (/vår/.test(t)) return { date: `${y}-05-31`, estimated: true }
  if (/sommar/.test(t)) return { date: `${y}-08-31`, estimated: true }
  if (/höst/.test(t)) return { date: `${y}-12-31`, estimated: true }
  if (/årsskiftet/.test(t)) return { date: `${(+y.slice(0, 4)) + (t.includes('/') ? 1 : 0)}-01-31`, estimated: true }
  return { date: `${y}-12-31`, estimated: true }
}

// Normaliserar namn för matchning (Excel-import m.m.)
export const norm = (s) => (s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

export const slugify = (s) => norm(s).replace(/ /g, '-').slice(0, 80)
