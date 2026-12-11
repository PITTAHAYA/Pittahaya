export type Stage = 'lead' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost'

export const OPEN_STAGES: Stage[] = ['lead', 'qualified', 'proposal', 'negotiation']
export const STAGE_ORDER: Stage[] = ['lead', 'qualified', 'proposal', 'negotiation', 'won']

export const STAGE_LABEL: Record<Stage, string> = {
  lead: 'Lead',
  qualified: 'Qualified',
  proposal: 'Proposal',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
}

export interface EmailMessage {
  id: string
  from: 'them' | 'us'
  author: string
  subject: string
  body: string
  daysAgo: number
  /** template key: the text is rendered in the active language (see i18n/content.ts) */
  tpl?: string
}

export type TimelineKind = 'email' | 'call' | 'meeting' | 'proposal' | 'stage' | 'note' | 'won' | 'file'

export interface TimelineEvent {
  id: string
  kind: TimelineKind
  title: string
  detail: string
  daysAgo: number
  tpl?: string
  p?: Record<string, string>
}

export interface Note {
  id: string
  text: string
  daysAgo: number
  author: string
  /** index into the localized note pool; absent for notes the user typed */
  tpl?: number
}

export interface FileItem {
  id: string
  name: string
  kind: 'pdf' | 'fig' | 'key' | 'img' | 'doc'
  size: string
  daysAgo: number
}

export interface StageStep {
  month: number // fractional month index in the current year (0 = Jan)
  stage: Stage
}

/** A to-do attached to a client. `due` is in days relative to the app clock (negative = overdue). */
export interface Task {
  id: string
  title: string
  /** localized template key (see i18n/content.ts TASKS); absent for tasks the user typed */
  tpl?: string
  due: number
  done: boolean
  /** days ago it was completed */
  doneDaysAgo?: number
}

/** Email and Activity are the CRM-facing names for the stored message / timeline records. */
export type Email = EmailMessage
export type Activity = TimelineEvent
export type ActivityKind = 'call' | 'email' | 'meeting'

export type HealthStatus = 'healthy' | 'cooling' | 'risk'

/** The commercial side of a client: one open deal per client. */
export interface Deal {
  value: number
  stage: Stage
  wonMonth?: number
}

export interface Client extends Deal {
  id: string
  name: string
  first: string
  role: string
  company: string
  initial: string
  email: string
  hue: number // avatar & planet base hue, degrees
  palette: number // index into planet palettes
  /** base interest level 0..100 (the displayed engagement blends this with health, see lib/health) */
  engagement: number
  lastContactDays: number
  nextTask: string
  nextTaskDue: string
  taskKey: string
  dueIn: number
  project: string
  /** Spanish project name when it isn't in the translation table */
  projectEs?: string
  tasks: Task[]
  emails: EmailMessage[]
  notes: Note[]
  timeline: TimelineEvent[]
  files: FileItem[]
  tags: string[]
  country: string
  city: string
  lat: number
  lng: number
  // time machine
  created: number
  history: StageStep[]
  seed: number
}
