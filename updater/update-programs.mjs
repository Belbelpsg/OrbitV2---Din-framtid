// OrbitV2 – daglig uppdatering av traineeprogram från TraineeGuiden.
// Körs av GitHub Actions varje natt (se .github/workflows/update.yml).
//
// Vad den gör:
//  1. Hämtar listan över alla program från TraineeGuidens öppna API (WordPress).
//  2. För nya program, och program som ändrats sen senaste kollen, läses programsidan
//     och "Ansök senast" / "Programstart" plockas ut.
//  3. Nya program läggs till, befintliga får nya deadlines. Program som användare
//     lagt till själva (source = manual) rörs aldrig.
//
// Miljövariabler: SUPABASE_URL, SUPABASE_SERVICE_KEY (hemlig, finns bara i GitHub Secrets)
// Testkörning utan att spara: DRY_RUN=1 node updater/update-programs.mjs

import { guessDeadline } from './deadline.js'

const SITE = process.env.TG_SITE || 'https://www.traineeguiden.se' // TG_SITE bara för tester
const API = `${SITE}/wp-json/wp/v2/trainee-program`
const { SUPABASE_URL, SUPABASE_SERVICE_KEY, DRY_RUN } = process.env
const UA = 'OrbitV2-updater/1.0 (personligt traineeverktyg; en körning per dygn)'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const EDU = { 'education-ekonomi': 'Ekonomi', 'education-ingenjor': 'Ingenjör', 'education-it-systemvetare': 'IT/Systemvetare' }
const CITY = {
  goteborg: 'Göteborg', malmo: 'Malmö', stockholm: 'Stockholm', linkoping: 'Linköping', norrkoping: 'Norrköping', vasteras: 'Västerås',
  orebro: 'Örebro', umea: 'Umeå', lulea: 'Luleå', vaxjo: 'Växjö', jonkoping: 'Jönköping', ostersund: 'Östersund', gavle: 'Gävle',
  sodertalje: 'Södertälje', borlange: 'Borlänge', trollhattan: 'Trollhättan', karlskrona: 'Karlskrona', sundsvall: 'Sundsvall',
  uppsala: 'Uppsala', lund: 'Lund', helsingborg: 'Helsingborg', karlstad: 'Karlstad', internationellt: 'Internationellt',
}

const decode = (s) => String(s || '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
  .replace(/&ndash;/g, '–').replace(/&mdash;/g, '—').replace(/&hellip;/g, '…')

const htmlToText = (html) => decode(html
  .replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/(p|div|li|h\d|span|dt|dd|section|a|strong|b)>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')

async function get(url, json = true) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: json ? 'application/json' : 'text/html' } })
      if (r.ok) return { body: json ? await r.json() : await r.text(), headers: r.headers }
      if (r.status === 400 && json) return { body: [], headers: r.headers } // sida utanför intervallet
      console.warn(`  ${r.status} för ${url}`)
    } catch (e) { console.warn(`  fel för ${url}: ${e.message}`) }
    await sleep(2000 * (i + 1))
  }
  return null
}

// Plockar ut info från en programsida
export function parseProgramPage(html, companies = []) {
  let text = htmlToText(html)
  const cut = text.search(/Liknande trainee/i) // allt efter detta handlar om andra program
  if (cut > 0) text = text.slice(0, cut)
  const after = (label) => {
    const m = text.match(new RegExp(`${label}:?\\s*\\n?\\s*([^\\n]{2,90})`, 'i'))
    const v = m?.[1]?.replace(/^:\s*/, '').trim()
    return v && !/^(läs mer|ansök|programstart)/i.test(v) ? v : null
  }
  const deadline_text = after('Ansök senast') || after('Ansökningsperiod') || after('Ansök')
  const start_text = after('Programstart')
  const certified = /Certifierat traineeprogram/i.test(text)
  let company = null
  // Företagsnamnet: det företag från TraineeGuidens företagslista som nämns först på sidan
  const low = text.toLowerCase()
  let best = Infinity
  const isLetter = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch)
  const findWord = (name) => { // hela ord: "SJ" ska inte hittas i "själv"
    const n = name.toLowerCase()
    for (let i = low.indexOf(n); i >= 0; i = low.indexOf(n, i + 1)) {
      if (!isLetter(low[i - 1]) && !isLetter(low[i + n.length])) return i
    }
    return -1
  }
  for (const c of companies) {
    const i = findWord(c)
    if (i >= 0 && (i < best || (i === best && c.length > company.length))) { best = i; company = c }
  }
  const org = html.match(/"hiringOrganization"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/)
  if (!company && org) company = decode(org[1])
  if (!company) {
    const a = html.match(/href="[^"]*\/(?:foretag|trainee-company|company)\/[^"]+"[^>]*>\s*([^<]{2,60})</i)
    if (a) company = decode(a[1]).trim()
  }
  return { deadline_text, start_text, certified, company }
}

async function supa(path, opts = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...opts,
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      // nya nycklar (sb_secret_…) skickas bara som apikey, gamla (service_role-JWT) även som Bearer
      ...(SUPABASE_SERVICE_KEY.startsWith('sb_') ? {} : { Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` }),
      'Content-Type': 'application/json', ...(opts.headers || {}),
    },
  })
  const body = await r.text()
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${body}`)
  return body ? JSON.parse(body) : null
}

async function main() {
  if (!DRY_RUN && (!SUPABASE_URL || !SUPABASE_SERVICE_KEY)) throw new Error('SUPABASE_URL och SUPABASE_SERVICE_KEY saknas')
  const now = new Date().toISOString()
  const today = now.slice(0, 10)

  // 1. Det som redan finns i databasen
  const existing = DRY_RUN ? [] : await supa('programs?select=id,slug,source,deadline,closed,last_checked')
  const bySlug = new Map(existing.filter((p) => p.slug).map((p) => [p.slug, p]))
  console.log(`Databasen har ${existing.length} program`)

  // 2. Alla program hos TraineeGuiden
  const remote = []
  for (let page = 1; page <= 10; page++) {
    const res = await get(`${API}?per_page=100&page=${page}&_fields=id,slug,link,title,modified_gmt,class_list`)
    if (!res || !res.body.length) break
    remote.push(...res.body)
    const total = +res.headers.get('x-wp-totalpages') || 1
    if (page >= total) break
    await sleep(800)
  }
  if (!remote.length) throw new Error('Fick inga program från TraineeGuiden – avbryter utan att ändra något')

  // Företagslistan (för att hitta företagsnamn på nya program)
  const companies = []
  for (let page = 1; page <= 5; page++) {
    const res = await get(`${SITE}/wp-json/wp/v2/trainee-company?per_page=100&page=${page}&_fields=title`)
    if (!res || !res.body.length) break
    companies.push(...res.body.map((c) => decode(c.title?.rendered).trim()).filter((c) => c.length >= 2))
    if (page >= (+res.headers.get('x-wp-totalpages') || 1)) break
    await sleep(800)
  }
  console.log(`TraineeGuiden har ${companies.length} företag`)
  console.log(`TraineeGuiden har ${remote.length} program`)

  // 3. Läs sidorna som är nya, ändrade eller inte kollade på en vecka
  const upserts = []
  for (const r of remote) {
    const ex = bySlug.get(r.slug)
    if (ex?.source === 'manual') continue
    const modified = Date.parse((r.modified_gmt || '') + 'Z')
    const checked = ex?.last_checked ? Date.parse(ex.last_checked) : 0
    const stale = Date.now() - checked > 7 * 86400000
    if (ex && modified < checked && !stale) continue

    const page = await get(r.link, false)
    await sleep(700)
    if (!page) continue
    const info = parseProgramPage(page.body, companies)
    const tags = r.class_list || []
    const guess = guessDeadline(info.deadline_text)
    const closed = /stängd/i.test(info.deadline_text || '') || (guess?.date && guess.date < today && !guess.estimated)

    const row = {
      slug: r.slug,
      deadline_text: info.deadline_text,
      deadline: guess?.date || null,
      deadline_estimated: guess ? guess.estimated : false,
      certified: info.certified,
      closed: !!closed,
      last_checked: now,
      updated_at: now,
    }
    if (info.start_text) row.start_text = info.start_text
    if (!ex) {
      const title = decode(r.title?.rendered || r.slug)
      Object.assign(row, {
        company: info.company || title.split(/\s[–-]\s/)[0],
        name: title,
        education: tags.map((t) => EDU[t]).filter(Boolean).join(', ') || null,
        cities: [...new Set(tags.filter((t) => t.startsWith('location-') && t !== 'location-sverige').map((t) => { const k = t.slice(9); return CITY[k] || k[0].toUpperCase() + k.slice(1) }))].join(', ') || null,
        guide_url: r.link,
        source: 'traineeguiden',
      })
      console.log(`  NYTT: ${row.company} – ${row.name} (${row.deadline_text || 'inget datum'})`)
    } else if (ex.deadline !== row.deadline) {
      console.log(`  ÄNDRAT: ${r.slug}: ${ex.deadline} → ${row.deadline} (${row.deadline_text})`)
    }
    upserts.push(row)
  }

  // 4. Program som försvunnit från TraineeGuiden och vars deadline passerat → stängda
  const remoteSlugs = new Set(remote.map((r) => r.slug))
  const gone = existing.filter((p) => p.source === 'traineeguiden' && !p.closed && !remoteSlugs.has(p.slug) && p.deadline && p.deadline < today)

  console.log(`Sparar ${upserts.length} program, stänger ${gone.length}`)
  if (DRY_RUN) { console.log(JSON.stringify(upserts.slice(0, 5), null, 2)); return }

  // Nya och gamla rader har olika kolumner → skicka i två omgångar
  const fresh = upserts.filter((u) => !bySlug.has(u.slug))
  const known = upserts.filter((u) => bySlug.has(u.slug))
  // Nya program läggs till i omgångar
  for (let i = 0; i < fresh.length; i += 50) {
    await supa('programs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(fresh.slice(i, i + 50)) })
  }
  // Befintliga uppdateras ett i taget (bara datum, status m.m. – namn och företag rörs inte)
  for (const { slug, ...patch } of known) {
    await supa(`programs?slug=eq.${encodeURIComponent(slug)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) })
  }
  for (const p of gone) {
    await supa(`programs?id=eq.${p.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ closed: true, updated_at: now }) })
  }
  console.log('Klart!')
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e.message); process.exit(1) })
}
