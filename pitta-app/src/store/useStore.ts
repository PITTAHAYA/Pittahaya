import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { ActivityKind, Client, EmailMessage, Stage, Task } from '../data/types'
import { HQ, NOW_MONTH, slugify, USER } from '../data/clients'
import { NO_FILTERS, type Filters } from '../lib/filters'
import { removeSimIndex, sim } from '../lib/sim'
import { deleteRemote } from '../live/sync'

export type View = 'galaxy' | 'pipeline' | 'world' | 'focus'
export type PanelTab = 'overview' | 'timeline' | 'tasks' | 'emails' | 'notes' | 'files'
export type Modal = null | { kind: 'create' } | { kind: 'edit'; id: string } | { kind: 'delete'; id: string } | { kind: 'help' }

export interface Toast {
  id: number
  text: string
  tone?: 'gold' | 'pink' | 'cyan' | 'red'
}

export interface ClientInput {
  name: string
  company: string
  role: string
  email: string
  city: string
  country: string
  lat: number
  lng: number
  value: number
  stage: Stage
  project: string
}

interface State {
  // persisted CRM data
  clients: Client[]
  tasksDone: string[]
  // UI
  view: View
  booting: boolean
  bootRun: number
  selectedId: string | null
  panelTab: PanelTab
  hoverId: string | null
  muted: boolean
  /** interface + CRM content language */
  lang: 'en' | 'es'
  paletteOpen: boolean
  highlightRisk: boolean
  composeFor: string | null
  composeRun: number
  toasts: Toast[]
  assets: Record<string, boolean>
  filters: Filters
  /** clients fading out before removal */
  pendingDelete: string[]
  modal: Modal
  /** show the small "AI mode" badge in the composer */
  showAiMode: boolean

  set: (p: Partial<State>) => void
  moveStage: (id: string, stage: Stage) => void
  addEmail: (id: string, msg: Omit<EmailMessage, 'id'>) => void
  addNote: (id: string, text: string) => void
  completeTask: (id: string) => void
  updateClient: (id: string, patch: Partial<ClientInput>) => void
  createClient: (input: ClientInput) => string
  deleteClient: (id: string) => void
  logActivity: (id: string, kind: ActivityKind, note: string) => void
  addTask: (id: string, title: string, due: number) => void
  toggleTask: (id: string, taskId: string) => void
  setFilters: (f: Partial<Filters>) => void
  toast: (text: string, tone?: Toast['tone']) => void
}

/** Bump when the persisted shape changes: older saves are reset to the seed instead of breaking. */
export const DATA_VERSION = 7
let toastId = 1
let uidN = 0
const uid = (p: string) => `${p}${Date.now().toString(36)}${(uidN++).toString(36)}`

const STAGE_TITLE: Record<Stage, string> = { lead: 'Lead', qualified: 'Qualified', proposal: 'Proposal', negotiation: 'Negotiation', won: 'Won', lost: 'Lost' }

/** Patch one client by id. */
const patch = (clients: Client[], id: string, fn: (c: Client) => Client) => clients.map((c) => (c.id === id ? fn(c) : c))

/** Keep the legacy "next task" fields in sync with the task list (used by Today and the overview). */
function syncNext(c: Client): Client {
  const open = c.tasks.filter((t) => !t.done).sort((a, b) => a.due - b.due)[0]
  if (!open) return { ...c, nextTask: '—', taskKey: '', dueIn: 0 }
  return { ...c, nextTask: open.title, taskKey: open.tpl ?? '', dueIn: open.due }
}

function warmPlanet(clients: Client[], id: string) {
  const i = clients.findIndex((c) => c.id === id)
  if (i >= 0) sim.warm[i] = 1
}

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      clients: [],
      tasksDone: [],
      view: 'galaxy',
      booting: true,
      bootRun: 0,
      selectedId: null,
      panelTab: 'overview',
      hoverId: null,
      muted: false,
      lang: typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('es') ? 'es' : 'en',
      paletteOpen: false,
      highlightRisk: false,
      composeFor: null,
      composeRun: 0,
      toasts: [],
      assets: {},
      filters: NO_FILTERS,
      pendingDelete: [],
      modal: null,
      showAiMode: true,

      set: (p) => set(p),

      moveStage: (id, stage) =>
        set((s) => ({
          clients: s.clients.map((c) => {
            if (c.id !== id || c.stage === stage) return c
            const kind = stage === 'won' ? 'won' : 'stage'
            return {
              ...c,
              stage,
              lastContactDays: stage === 'lost' ? c.lastContactDays : 0,
              engagement: stage === 'won' ? Math.max(c.engagement, 95) : c.engagement,
              wonMonth: stage === 'won' ? NOW_MONTH - 0.01 : c.wonMonth,
              history: [...c.history.filter((h) => h.month < NOW_MONTH - 0.05), { month: NOW_MONTH - 0.04, stage }],
              timeline: [
                { id: uid('t'), tpl: 'moved', p: { stage }, kind, title: stage === 'won' ? 'Contract signed' : `Moved to ${STAGE_TITLE[stage]}`, detail: `Updated by ${USER.first}`, daysAgo: 0 },
                ...c.timeline,
              ],
            } as Client
          }),
        })),

      addEmail: (id, msg) => {
        set((s) => ({
          clients: patch(s.clients, id, (c) => {
            // a follow-up resolves the oldest overdue task
            const overdue = c.tasks.filter((t) => !t.done && t.due < 0).sort((a, b) => a.due - b.due)[0]
            return syncNext({
              ...c,
              lastContactDays: 0,
              engagement: Math.min(100, c.engagement + 4),
              emails: [...c.emails, { ...msg, id: uid('e') }],
              tasks: overdue ? c.tasks.map((t) => (t.id === overdue.id ? { ...t, done: true, doneDaysAgo: 0 } : t)) : c.tasks,
              timeline: [{ id: uid('t'), tpl: 'followUp', p: { email: msg.tpl ?? '' }, kind: 'email', title: 'Follow-up sent', detail: msg.subject, daysAgo: 0 }, ...c.timeline],
            })
          }),
        }))
        warmPlanet(get().clients, id)
      },

      addNote: (id, text) =>
        set((s) => ({
          clients: patch(s.clients, id, (c) => ({
            ...c,
            notes: [{ id: uid('n'), text, daysAgo: 0, author: USER.name }, ...c.notes],
            timeline: [{ id: uid('t'), tpl: 'noteAdded', p: { text: text.slice(0, 60) }, kind: 'note', title: 'Note added', detail: text.slice(0, 60), daysAgo: 0 }, ...c.timeline],
          })),
        })),

      completeTask: (id) => {
        set((s) => ({
          tasksDone: [...s.tasksDone, id],
          clients: patch(s.clients, id, (c) => {
            const open = c.tasks.filter((t) => !t.done).sort((a, b) => a.due - b.due)[0]
            return syncNext({
              ...c,
              lastContactDays: 0,
              tasks: c.tasks.map((t) => (t.id === open?.id ? { ...t, done: true, doneDaysAgo: 0 } : t)),
              timeline: [{ id: uid('t'), tpl: 'taskDone', p: { task: c.taskKey, taskText: c.nextTask }, kind: 'call', title: `Done: ${c.nextTask}`, detail: 'Completed from Today focus', daysAgo: 0 }, ...c.timeline],
            })
          }),
        }))
        warmPlanet(get().clients, id)
      },

      updateClient: (id, p) =>
        set((s) => ({
          clients: patch(s.clients, id, (c) => {
            const next: Client = { ...c, ...p }
            if (p.name) {
              next.first = p.name.trim().split(/\s+/)[0]
            }
            if (p.company) next.initial = p.company.trim()[0]?.toUpperCase() ?? c.initial
            if (p.project && p.project !== c.project) next.projectEs = p.project
            return next
          }),
        })),

      createClient: (input) => {
        const s = get()
        let id = slugify(input.name) || 'client'
        while (s.clients.some((c) => c.id === id)) id = `${id}-${(uidN++).toString(36)}`
        const first = input.name.trim().split(/\s+/)[0]
        const now = NOW_MONTH
        const client: Client = {
          id,
          name: input.name.trim(),
          first,
          role: input.role.trim() || 'Contact',
          company: input.company.trim(),
          initial: input.company.trim()[0]?.toUpperCase() ?? '•',
          email: input.email.trim(),
          hue: (s.clients.length * 47 + 330) % 360,
          palette: s.clients.length % 6,
          value: input.value,
          stage: input.stage,
          engagement: 60,
          lastContactDays: 0,
          nextTask: '—',
          nextTaskDue: '',
          taskKey: '',
          dueIn: 0,
          project: input.project.trim(),
          projectEs: input.project.trim(),
          tasks: [],
          emails: [],
          notes: [],
          timeline: [{ id: uid('t'), kind: 'note', title: 'Client created', detail: `Added by ${USER.first}`, daysAgo: 0, tpl: 'created' }],
          files: [],
          tags: [],
          country: input.country,
          city: input.city.trim(),
          lat: input.lat,
          lng: input.lng,
          created: now - 0.02,
          history: [{ month: now - 0.02, stage: input.stage }],
          wonMonth: input.stage === 'won' ? now - 0.01 : undefined,
          seed: (s.clients.length * 13.37) % 100,
        }
        const i = s.clients.length
        sim.ringR[i] = -1
        sim.vis[i] = 0
        sim.scaleOverride[i] = 1
        sim.override[i].active = 0
        set({ clients: [...s.clients, client] })
        return id
      },

      deleteClient: (id) => {
        const s = get()
        if (s.pendingDelete.includes(id)) return
        deleteRemote(id)
        set({ pendingDelete: [...s.pendingDelete, id], selectedId: s.selectedId === id ? null : s.selectedId, composeFor: s.composeFor === id ? null : s.composeFor })
        // let the planet fade out, then remove it for good
        setTimeout(() => {
          const st = get()
          const i = st.clients.findIndex((c) => c.id === id)
          if (i >= 0) {
            removeSimIndex(i)
            set({ clients: st.clients.filter((c) => c.id !== id), tasksDone: st.tasksDone.filter((x) => x !== id) })
          }
          set({ pendingDelete: get().pendingDelete.filter((x) => x !== id) })
        }, 950)
      },

      logActivity: (id, kind, note) => {
        const title = { call: 'Call logged', email: 'Email logged', meeting: 'Meeting logged' }[kind]
        set((s) => ({
          clients: patch(s.clients, id, (c) => ({
            ...c,
            lastContactDays: 0,
            engagement: Math.min(100, c.engagement + 3),
            timeline: [{ id: uid('t'), tpl: 'logged', p: { kind, text: note.slice(0, 80) }, kind, title, detail: note.slice(0, 80), daysAgo: 0 }, ...c.timeline],
          })),
        }))
        warmPlanet(get().clients, id)
      },

      addTask: (id, title, due) =>
        set((s) => ({
          clients: patch(s.clients, id, (c) => syncNext({ ...c, tasks: [...c.tasks, { id: uid('k'), title: title.trim(), due, done: false } as Task] })),
        })),

      toggleTask: (id, taskId) => {
        set((s) => ({
          clients: patch(s.clients, id, (c) =>
            syncNext({ ...c, tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, done: !t.done, doneDaysAgo: t.done ? undefined : 0 } : t)) }),
          ),
        }))
      },

      setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f } })),

      toast: (text, tone) => {
        const t = { id: toastId++, text, tone }
        set((s) => ({ toasts: [...s.toasts.slice(-2), t] }))
        setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== t.id) })), 3800)
      },
    }),
    {
      name: 'pitta-live',
      version: DATA_VERSION,
      storage: createJSONStorage(() => {
        // storage can be unavailable (private mode, blocked site data): fall back to memory
        try {
          const k = '__nebula_probe__'
          localStorage.setItem(k, '1')
          localStorage.removeItem(k)
          return localStorage
        } catch {
          const mem = new Map<string, string>()
          return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) }
        }
      }),
      partialize: (s) => ({ muted: s.muted, lang: s.lang, showAiMode: s.showAiMode }),
      // esquemas viejos (incluida la demo): solo se conservan idioma y sonido
      migrate: (old) => {
        const o = (old ?? {}) as Partial<State>
        return { muted: !!o.muted, lang: o.lang ?? 'es', showAiMode: o.showAiMode } as unknown as State
      },
    },
  ),
)

export const getState = () => useStore.getState()
export const clientIndex = (id: string) => getState().clients.findIndex((c) => c.id === id)
export { HQ }
