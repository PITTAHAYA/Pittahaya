import type { Client, EmailMessage, FileItem, Note, Stage, StageStep, Task, TimelineEvent } from './types'
import { STAGE_ORDER } from './types'

/** The CRM's calendar is anchored to the real date so recordings always look current. */
export const NOW = new Date()
// mid-day of today, so 'now' is never exactly on a month boundary
export const NOW_MONTH = NOW.getMonth() + (NOW.getDate() - 0.5) / new Date(NOW.getFullYear(), NOW.getMonth() + 1, 0).getDate()
export const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
export const USER = { name: 'Juan Moscoso', first: 'Juan', role: 'Founder · Pittahaya' }
export const COMPANY = 'Pittahaya'
export const HQ = { city: 'Vancouver', country: 'Canada', lat: 49.2827, lng: -123.1207 }

function mulberry32(a: number) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Seed = [
  name: string,
  role: string,
  company: string,
  city: string,
  country: string,
  lat: number,
  lng: number,
  value: number,
  stage: Stage,
  engagement: number,
  lastContact: number,
  project: string,
  projectEs: string,
  tags: string[],
  /** o = overdue task · u = our last email unanswered · L = won last month */
  flags?: string,
]

// prettier-ignore
const SEEDS: Seed[] = [
  ['Marco Salazar', 'CEO', 'Andes Coffee Export', 'Guayaquil', 'Ecuador', -2.19, -79.89, 185000, 'proposal', 74, 11, 'export packaging & brand identity', 'empaque de exportación e identidad de marca', ['Coffee', 'Export', 'Enterprise'], 'ou'],
  ['William Chen', 'Principal', 'Chen Capital Family Office', 'Vancouver', 'Canada', 49.28, -123.12, 295000, 'negotiation', 86, 3, 'private members club', 'club privado de socios', ['Finance', 'Hospitality', 'Enterprise']],
  ['Hannah Goldberg', 'President', 'Goldberg & Lane Jewelers', 'New York', 'USA', 40.71, -74.0, 342000, 'negotiation', 84, 2, 'Fifth Avenue flagship redesign', 'rediseño de la tienda insignia en la Quinta Avenida', ['Jewelry', 'Retail', 'Enterprise']],
  ['Daniela Cevallos', 'Founder', 'Páramo Chocolate', 'Quito', 'Ecuador', -0.18, -78.47, 64000, 'qualified', 70, 3, 'bean-to-bar packaging line', 'línea de empaque bean-to-bar', ['Food', 'Packaging']],
  ['Grace Whitfield', 'Managing Partner', 'Whitfield Estates', 'San Francisco', 'USA', 37.77, -122.42, 420000, 'negotiation', 80, 4, 'penthouse marketing suite', 'sala de ventas del penthouse', ['Real Estate', 'Enterprise']],
  ['Andrés Villacís', 'General Manager', 'Hacienda Zuleta Lodge', 'Quito', 'Ecuador', -0.22, -78.51, 128000, 'negotiation', 82, 2, 'boutique lodge identity', 'identidad del lodge boutique', ['Hospitality', 'Tourism']],
  ['Ethan Brooks', 'Head of Marketing', 'Brooks & Rowe Yachts', 'Miami', 'USA', 25.76, -80.19, 140000, 'qualified', 54, 21, 'yacht interior & brand film', 'interiorismo de yate y película de marca', ['Marine', 'Enterprise'], 'o'],
  ['Élise Tremblay', 'Brand Director', 'Maison Tremblay', 'Montreal', 'Canada', 45.5, -73.57, 156000, 'proposal', 72, 5, 'couture campaign & lookbook', 'campaña de alta costura y lookbook', ['Fashion', 'Campaign']],
  ['Javier Ortega', 'Managing Director', 'Ortega Hoteles', 'Madrid', 'Spain', 40.42, -3.7, 275000, 'negotiation', 88, 3, 'flagship hotel brand identity', 'identidad de marca para su hotel insignia', ['Hospitality', 'Enterprise', 'Referral']],
  ['Gabriela Ortiz', 'Brand Director', 'Toquilla & Co.', 'Cuenca', 'Ecuador', -2.9, -79.0, 42000, 'proposal', 66, 4, 'toquilla hat e-commerce', 'e-commerce de sombreros de paja toquilla', ['Fashion', 'Digital']],
  ['Ethan MacLeod', 'VP Brand', 'Northshore Hotels', 'Toronto', 'Canada', 43.65, -79.38, 238000, 'qualified', 66, 5, 'guest experience design system', 'sistema de diseño de experiencia del huésped', ['Hospitality']],
  ['Mateo Restrepo', 'CEO', 'Café Sierra Nevada', 'Medellín', 'Colombia', 6.24, -75.58, 98000, 'proposal', 47, 20, 'coffee tasting room experience', 'experiencia de sala de cata de café', ['Coffee', 'Hospitality'], 'u'],
  ['Felipe Andrade', 'COO', 'Pacífico Shrimp Co.', 'Guayaquil', 'Ecuador', -2.17, -79.92, 96000, 'qualified', 55, 12, 'export brand system', 'sistema de marca de exportación', ['Export', 'Food'], 'o'],
  ['Julian Ashford', 'Founder', 'Ashford Motor Club', 'Los Angeles', 'USA', 34.05, -118.24, 226000, 'proposal', 66, 6, 'members clubhouse interior', 'interiorismo de la casa club', ['Automotive', 'Hospitality']],
  ['Rafael Mendoza', 'Co-founder', 'Casa Ámbar Tequila', 'Mexico City', 'Mexico', 19.43, -99.13, 96000, 'negotiation', 78, 4, 'bottle & label design', 'diseño de botella y etiqueta', ['Spirits', 'Packaging']],
  ['Priya Raman', 'Founder', 'Saffron & Silk', 'Toronto', 'Canada', 43.66, -79.4, 112000, 'proposal', 64, 12, 'textile collection campaign', 'campaña de la colección textil', ['Fashion']],
  ['Olivia Hart', 'CEO', 'Hartwell Skincare', 'London', 'UK', 51.51, -0.13, 154000, 'won', 92, 1, 'packaging system & retail', 'sistema de empaque y retail', ['Beauty', 'Retail']],
  ['Ximena Garza', 'Principal', 'Garza Arquitectos', 'Monterrey', 'Mexico', 25.69, -100.32, 48000, 'lead', 33, 26, 'studio identity', 'identidad del estudio', ['Architecture'], 'o'],
  ['Valeria Montalvo', 'Owner', 'Galápagos Blue Expeditions', 'Guayaquil', 'Ecuador', -2.2, -79.88, 210000, 'won', 90, 9, 'expedition yacht brand film', 'película de marca del yate de expediciones', ['Tourism', 'Marine'], 'L'],
  ['Liam Wong', 'Director of Design', 'Granville Mobility', 'Vancouver', 'Canada', 49.26, -123.11, 264000, 'qualified', 76, 2, 'EV showroom experience', 'experiencia de showroom de autos eléctricos', ['Automotive', 'Retail']],
  ['Marcus Hale', 'CEO', 'Hale Audio', 'Austin', 'USA', 30.27, -97.74, 126000, 'proposal', 50, 8, 'speaker launch campaign', 'campaña de lanzamiento de bocinas', ['Audio', 'Product'], 'u'],
  ['Núria Puig', 'Creative Director', 'Puig Atelier', 'Barcelona', 'Spain', 41.39, 2.17, 88000, 'proposal', 52, 13, 'showroom interior concept', 'concepto de interiorismo para su showroom', ['Furniture', 'Interior']],
  ['Mariana López', 'Brand Director', 'Tapatía Boutique Hotels', 'Guadalajara', 'Mexico', 20.67, -103.35, 132000, 'proposal', 68, 5, 'boutique hotel identity', 'identidad del hotel boutique', ['Hospitality']],
  ['Camila Reyes', 'Principal', 'Reyes Arquitectura', 'Bogotá', 'Colombia', 4.71, -74.07, 52000, 'qualified', 59, 6, 'studio identity', 'identidad del estudio', ['Architecture']],
  ['Noah Fraser', 'CEO', 'Coast Mountain Outfitters', 'Vancouver', 'Canada', 49.29, -123.13, 74000, 'lead', 58, 4, 'brand refresh', 'renovación de marca', ['Lifestyle']],
  ['Sarah Kim', 'COO', 'Lakeshore Hospitality', 'Chicago', 'USA', 41.88, -87.63, 120000, 'won', 86, 6, 'resort wayfinding & identity', 'señalética e identidad del resort', ['Hospitality', 'Wellness']],
  ['Carmen Navarro', 'CEO', 'Navarro Aceites', 'Seville', 'Spain', 37.39, -5.98, 58000, 'qualified', 61, 7, 'estate label refresh', 'renovación de la etiqueta de la hacienda', ['Food', 'Packaging']],
  ['Isabella Duarte', 'Owner', 'Duarte Joyas', 'Cartagena', 'Colombia', 10.39, -75.51, 64000, 'lead', 38, 17, 'e-commerce art direction', 'dirección de arte para e-commerce', ['Jewelry', 'Digital']],
  ['Diego Herrera', 'Owner', 'Mezcal Herrera', 'Oaxaca', 'Mexico', 17.07, -96.73, 36000, 'qualified', 57, 16, 'heritage storytelling site', 'sitio web de historia y herencia', ['Spirits', 'Digital']],
  ['James Whitmore', 'General Manager', 'Whitmore Spa', 'Edinburgh', 'UK', 55.95, -3.19, 92000, 'proposal', 63, 3, 'spa interior & identity', 'interiorismo e identidad del spa', ['Wellness', 'Hospitality']],
  ['Sebastián Ponce', 'Director', 'Quito Design Week', 'Quito', 'Ecuador', -0.21, -78.49, 18000, 'lead', 48, 5, 'festival identity', 'identidad del festival', ['Culture', 'Events']],
  ['Chloé Gagnon', 'Owner', 'Gagnon Pâtisserie', 'Montreal', 'Canada', 45.52, -73.58, 31000, 'qualified', 60, 6, 'flagship store interior', 'interiorismo de la tienda insignia', ['Food', 'Retail']],
  ['Pablo Soler', 'Owner', 'Soler Cerámica', 'Valencia', 'Spain', 39.47, -0.38, 27000, 'lead', 46, 9, 'trade fair pavilion', 'pabellón para feria comercial', ['Materials', 'Events']],
  ['Lucía Arévalo', 'Founder', 'Casa Arévalo Ceramics', 'Cuenca', 'Ecuador', -2.89, -79.01, 22000, 'lead', 52, 8, 'ceramics catalogue', 'catálogo de cerámica', ['Craft']],
  ['Tomás Vélez', 'Founder', 'Vélez Surf Co.', 'Cartagena', 'Colombia', 10.4, -75.5, 12000, 'lead', 50, 6, 'surf shop identity', 'identidad de la tienda de surf', ['Lifestyle']],
  ['Amelia Clarke', 'Curator', 'Northern Light Gallery', 'Manchester', 'UK', 53.48, -2.24, 5000, 'lead', 55, 4, 'exhibition identity', 'identidad de la exposición', ['Art', 'Culture']],
]

const HUES = [330, 320, 186, 42, 280, 170, 345, 200, 30, 300]

const TASKS: Record<Stage, string[]> = {
  lead: ['Send studio credentials deck', 'Book discovery call', 'Share relevant case study', 'Intro call with founder'],
  qualified: ['Run creative workshop', 'Scope deliverables & budget', 'Site visit & brief', 'Share moodboard direction'],
  proposal: ['Follow up on proposal', 'Walk through proposal live', 'Revise fee structure', 'Send revised timeline'],
  negotiation: ['Finalize contract terms', 'Send signature request', 'Align on payment schedule', 'Confirm kickoff date'],
  won: ['Schedule kickoff', 'Send onboarding pack', 'Introduce project team'],
  lost: ['Send thank-you note', 'Log loss reasons'],
}

function emailThread(c: { first: string; name: string; company: string; project: string; stage: Stage; lastContact: number; email: string; unanswered: boolean }): EmailMessage[] {
  const L = c.lastContact
  const us = 'Juan Moscoso'
  const subj = `${c.company} × Pittahaya — ${c.project}`
  const msgs: EmailMessage[] = [
    {
      id: 'e1', tpl: 'e1', from: 'them', author: c.name, subject: subj, daysAgo: L + 24,
      body: `Hi Juan,\n\nWe've admired Pittahaya's work for a while. We're planning a ${c.project} for next year and would love to explore working together.\n\nBest,\n${c.first}`,
    },
    {
      id: 'e2', tpl: 'e2', from: 'us', author: us, subject: `Re: ${subj}`, daysAgo: L + 22,
      body: `Dear ${c.first},\n\nThank you. I've attached our credentials and two relevant case studies.\n\nJuan`,
    },
    {
      id: 'e3', tpl: 'e3', from: 'them', author: c.name, subject: `Re: ${subj}`, daysAgo: L + 12,
      body: `Juan,\n\nThe team loved the session. Could you send over scope and fees?\n\n${c.first}`,
    },
  ]
  if (c.stage !== 'lead') {
    msgs.push({
      id: 'e4', tpl: 'e4', from: 'us', author: us, subject: `Proposal — ${c.project}`, daysAgo: c.unanswered ? L : L + 4,
      body: `Hi ${c.first},\n\nPlease find our proposal attached.\n\nJuan`,
    })
    if (!c.unanswered)
      msgs.push({
        id: 'e5', tpl: c.stage === 'won' ? 'e5won' : 'e5', from: 'them', author: c.name, subject: `Re: Proposal — ${c.project}`, daysAgo: L,
        body: c.stage === 'won' ? `Juan — signed copy attached.\n\n${c.first}` : `Thanks Juan. Two small questions — can we discuss this week?\n\n${c.first}`,
      })
  }
  return msgs
}

function timeline(c: { first: string; company: string; stage: Stage; lastContact: number; unanswered: boolean }, emails: EmailMessage[]): TimelineEvent[] {
  const L = c.lastContact
  const ev: TimelineEvent[] = [
    { id: 't1', tpl: 'inbound', kind: 'email', title: 'Inbound enquiry', detail: `${c.first} reached out via the studio site`, daysAgo: L + 24 },
    { id: 't2', tpl: 'discovery', kind: 'call', title: 'Discovery call', detail: '42 min · brief, budget band, decision makers', daysAgo: L + 20 },
    { id: 't3', tpl: 'workshop', kind: 'meeting', title: 'Creative workshop', detail: 'Moodboards reviewed at the Vancouver studio', daysAgo: L + 14 },
  ]
  if (STAGE_ORDER.indexOf(c.stage) >= 1 || c.stage === 'lost') ev.push({ id: 't4', tpl: 'toQualified', kind: 'stage', title: 'Moved to Qualified', detail: 'Budget and timeline confirmed', daysAgo: L + 13 })
  if (STAGE_ORDER.indexOf(c.stage) >= 2 || c.stage === 'lost') ev.push({ id: 't5', tpl: 'proposalSent', kind: 'proposal', title: 'Proposal sent', detail: 'Three phases · 14 weeks', daysAgo: c.unanswered ? L : L + 4 })
  if (STAGE_ORDER.indexOf(c.stage) >= 3) ev.push({ id: 't6', tpl: 'board', kind: 'meeting', title: 'Board presentation', detail: `Presented to the ${c.company} board`, daysAgo: L + 2 })
  if (c.stage === 'won') ev.push({ id: 't7', tpl: 'signedInit', kind: 'won', title: 'Contract signed', detail: 'Kickoff scheduled', daysAgo: L })
  else if (c.stage === 'lost') ev.push({ id: 't7', tpl: 'lostInit', kind: 'stage', title: 'Marked as Lost', detail: 'Went with an in-house team', daysAgo: L })
  else if (!c.unanswered) {
    const last = emails[emails.length - 1]
    ev.push({ id: 't8', tpl: last.from === 'them' ? 'reply' : 'followUp', p: { email: last.tpl ?? '' }, kind: 'email', title: last.from === 'them' ? `Reply from ${c.first}` : 'Follow-up sent', detail: last.subject, daysAgo: L })
  }
  return ev.sort((a, b) => a.daysAgo - b.daysAgo)
}

function notes(c: { first: string; project: string; engagement: number }, rnd: () => number): Note[] {
  const pool = [
    `${c.first} prefers short voice notes over long emails. Responds fastest early morning.`,
    `Decision is shared with the board — prepare a one-page summary for every milestone.`,
    `Loved the brass and travertine palette in the workshop. Keep that thread alive.`,
    `Budget flexible if we can hit the spring launch window.`,
    `Mentioned a second property opening next year — potential follow-on project.`,
    `Wants a single point of contact; assign a dedicated creative director.`,
  ]
  const a = Math.floor(rnd() * pool.length)
  const b = (a + 1 + Math.floor(rnd() * (pool.length - 1))) % pool.length
  return [
    { id: 'n1', tpl: a, text: pool[a], daysAgo: 3 + Math.floor(rnd() * 6), author: 'Juan Moscoso' },
    { id: 'n2', tpl: b, text: pool[b], daysAgo: 12 + Math.floor(rnd() * 10), author: 'Luca Ferri' },
  ]
}

function files(c: { company: string; stage: Stage }, rnd: () => number): FileItem[] {
  const slug = c.company.split(' ')[0]
  const out: FileItem[] = [
    { id: 'f1', name: `${slug}_Moodboard.fig`, kind: 'fig', size: `${(8 + rnd() * 30).toFixed(1)} MB`, daysAgo: 18 },
    { id: 'f2', name: `${slug}_Brief.pdf`, kind: 'pdf', size: `${(1 + rnd() * 4).toFixed(1)} MB`, daysAgo: 22 },
  ]
  if (c.stage !== 'lead') out.push({ id: 'f3', name: `${slug}_Proposal_v3.pdf`, kind: 'pdf', size: `${(3 + rnd() * 6).toFixed(1)} MB`, daysAgo: 6 })
  if (c.stage === 'negotiation' || c.stage === 'won') out.push({ id: 'f4', name: `${slug}_Contract.doc`, kind: 'doc', size: '412 KB', daysAgo: 2 })
  out.push({ id: 'f5', name: `${slug}_Workshop.key`, kind: 'key', size: `${(20 + rnd() * 60).toFixed(0)} MB`, daysAgo: 14 })
  return out
}

/** Builds a plausible stage history ending at the client's current stage "now". */
function history(stage: Stage, rnd: () => number): { created: number; steps: StageStep[]; wonMonth?: number } {
  const now = NOW_MONTH
  const path: Stage[] = stage === 'lost'
    ? ['lead', 'qualified', 'proposal', 'lost']
    : STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(stage) + 1)
  const span = Math.min(now - 0.2, 1.2 + path.length * (0.9 + rnd() * 0.9))
  const created = Math.max(0.05, now - span)
  const steps: StageStep[] = []
  path.forEach((s, i) => {
    const t = path.length === 1 ? 0 : i / (path.length - 1)
    const jitter = i === 0 || i === path.length - 1 ? 0 : (rnd() - 0.5) * 0.3
    steps.push({ month: created + (now - 0.12 - created) * Math.pow(t, 0.9) + jitter, stage: s })
  })
  // forecast: hot deals continue to close after today
  if (stage === 'negotiation') steps.push({ month: now + 0.6 + rnd() * 0.8, stage: 'won' })
  if (stage === 'proposal' && rnd() > 0.45) steps.push({ month: now + 0.8 + rnd() * 0.9, stage: 'negotiation' })
  const wonStep = steps.find((s) => s.stage === 'won')
  return { created, steps, wonMonth: wonStep?.month }
}

function tasksFor(stage: Stage, taskIdx: number, dueIn: number, overdue: boolean, L: number): Task[] {
  const out: Task[] = []
  if (overdue) {
    const key = stage === 'lead' ? 'lead.1' : stage === 'qualified' ? 'qualified.1' : 'proposal.0'
    out.push({ id: 'k0', tpl: key, title: TASK_TEXT[key], due: -3, done: false })
  }
  const key = `${stage}.${taskIdx}`
  if (!overdue || stage === 'won') out.push({ id: 'k1', tpl: key, title: TASKS[stage][taskIdx], due: dueIn, done: false })
  // one completed task from earlier in the relationship
  const prev = stage === 'lead' ? 'lead.0' : 'lead.1'
  out.push({ id: 'k2', tpl: prev, title: TASK_TEXT[prev], due: -(L + 18), done: true, doneDaysAgo: L + 20 })
  return out
}

const TASK_TEXT: Record<string, string> = Object.fromEntries(
  (Object.keys(TASKS) as Stage[]).flatMap((st) => TASKS[st].map((t, i) => [`${st}.${i}`, t])),
)

/** Deterministic seed data: same 36 clients, same numbers, on every load and every reset. */
export function generateClients(): Client[] {
  return SEEDS.map((s, i) => {
    const [name, role, company, city, country, lat, lng, value, stage, engagement, lastContact, project, projectEs, tags, flags = ''] = s
    const rnd = mulberry32(1000 + i * 7919)
    const first = name.split(' ')[0]
    const id = slugify(name)
    const email = `${plainLower(first)}@${plainLower(company).slice(0, 14)}.com`
    const unanswered = flags.includes('u')
    const base = { first, name, company, project, stage, lastContact, email, engagement, unanswered }
    const emails = emailThread(base)
    const h = history(stage, rnd)
    const lastMonth = flags.includes('L')
    let wonMonth = h.wonMonth
    if (stage === 'won') wonMonth = lastMonth ? Math.max(0.2, Math.floor(NOW_MONTH) - 0.5) : Math.floor(NOW_MONTH) + 0.15 + rnd() * 0.3
    if (stage === 'won' && wonMonth !== undefined) {
      const last = h.steps[h.steps.length - 1]
      // keep this month's wins inside the current month even on the 1st
      last.month = lastMonth ? Math.min(wonMonth, NOW_MONTH - 0.02) : Math.max(Math.floor(NOW_MONTH) + 0.002, Math.min(wonMonth, NOW_MONTH - 0.002))
      wonMonth = last.month
    }
    const tasks = TASKS[stage]
    const taskIdx = Math.floor(rnd() * tasks.length)
    const dueIn = Math.floor(rnd() * 5)
    const taskList = tasksFor(stage, taskIdx, dueIn, flags.includes('o'), lastContact)
    const firstOpen = taskList.find((t) => !t.done)!
    return {
      id,
      name,
      first,
      role,
      company,
      initial: company[0],
      email,
      hue: HUES[i % HUES.length] + Math.floor((rnd() - 0.5) * 16),
      palette: i % 6,
      value,
      stage,
      engagement,
      lastContactDays: lastContact,
      nextTask: firstOpen.title,
      nextTaskDue: dueIn === 0 ? 'Today' : dueIn === 1 ? 'Tomorrow' : `In ${dueIn} days`,
      taskKey: firstOpen.tpl ?? '',
      dueIn: firstOpen.due,
      project,
      projectEs,
      tasks: taskList,
      emails,
      notes: notes(base, rnd),
      timeline: timeline(base, emails),
      files: files(base, rnd),
      tags,
      country,
      city,
      lat,
      lng,
      created: h.created,
      history: h.steps,
      wonMonth,
      seed: rnd() * 100,
    }
  })
}

const plainLower = (s: string) => s.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')
export const slugify = (name: string) => name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '')

/** Revenue booked from deals that closed before these clients entered the galaxy. */
/**
 * Revenue booked from deals that closed before these clients entered the galaxy, laid out
 * relative to the current month (the calendar follows the real date), so past months always
 * read as a healthy, growing year and the current month is still in progress.
 */
const PAST_MONTHS = [182000, 246000, 214000, 305000, 278000, 362000, 331000, 296000, 418000, 388000, 402000] // oldest → last month
export const ARCHIVED_REVENUE = Array.from({ length: 12 }, (_, m) => {
  const cur = Math.floor(NOW_MONTH)
  if (m === cur) return 72000
  if (m > cur) return 0
  return PAST_MONTHS[PAST_MONTHS.length - (cur - m)] ?? 0
})
export const ARCHIVED_WINS = 38
export const ARCHIVED_LOSSES = 19

export function stageAt(c: Client, month: number): Stage | null {
  if (month < c.created) return null
  let s: Stage = c.history[0].stage
  for (const step of c.history) if (step.month <= month) s = step.stage
  return s
}

/** Continuous stage index for smooth orbit transitions in the time machine. */
export function stageProgressAt(c: Client, month: number): { stage: Stage | null; blend: number; from: Stage } {
  if (month < c.created) return { stage: null, blend: 0, from: c.history[0].stage }
  let idx = 0
  for (let i = 0; i < c.history.length; i++) if (c.history[i].month <= month) idx = i
  const cur = c.history[idx]
  const prev = c.history[Math.max(0, idx - 1)]
  const blend = Math.min(1, (month - cur.month) / 0.25)
  return { stage: cur.stage, blend: idx === 0 ? 1 : blend, from: prev.stage }
}

export function valueAt(c: Client, month: number): number {
  if (month < c.created) return 0
  const t = Math.min(1, (month - c.created) / Math.max(0.5, NOW_MONTH - c.created))
  return c.value * (0.45 + 0.55 * t)
}

export function initialsOf(name: string) {
  return name.split(' ').map((p) => p[0]).slice(0, 2).join('')
}
