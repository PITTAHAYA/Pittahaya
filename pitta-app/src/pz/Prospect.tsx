import { useEffect, useRef, useState } from 'react'
import { api, loadAll, openClient, toast } from './data'

/** Reduce la captura (máx. 1600 px, JPEG) para que suba rápido y gaste poco. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url })
    const k = Math.min(1, 1280 / Math.max(img.width, img.height))
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.78)
  } finally { URL.revokeObjectURL(url) }
}

type Result = {
  ok: boolean; error?: string; created?: boolean; instagram_dm?: string; channel?: 'email' | 'instagram'; pendingId?: string | null
  lead?: { id: string; name: string; company: string; email: string }
  read?: { business_name: string; person_name: string; industry: string; city: string; instagram: string; website: string; phone: string; observation: string; web_presence?: string; link_page_service?: string; gaps?: string[]; cost_of_staying_same?: string; pitch_angle?: string }
  email?: { email: string; source?: string; tried?: string[] }
  draft?: { subject: string; body: string; why: string; skip: boolean; skip_reason: string; lint?: { ok: boolean; issues: string[] } } | null
}

/** Captura → prospecto: lee la imagen, busca un correo público, crea el lead y deja el primer mensaje listo para aprobar. */
/** DM para Instagram: Meta no deja mandar mensajes en frío por API, así que se copia y se abre el chat. */
export function IgDM({ text, handle }: { text: string; handle?: string }) {
  const [t, setT] = useState(text)
  const h = String(handle || '').replace(/^@/, '').replace(/[^\w.]/g, '')
  return (
    <div className="pz-igdm">
      <div className="pz-cap">DM para Instagram · cópialo y mándalo tú</div>
      <textarea value={t} onChange={(e) => setT(e.target.value)} rows={4} />
      <div className="pz-inline">
        <button type="button" className="pz-btn" onClick={() => navigator.clipboard.writeText(t).then(() => toast('DM copiado'))}>Copiar DM</button>
        {h && <a className="pz-btn gold" href={`https://ig.me/m/${h}`} target="_blank" rel="noopener" onClick={() => navigator.clipboard.writeText(t).catch(() => {})}>Copiar y abrir chat de @{h}</a>}
      </div>
    </div>
  )
}

export function ProspectShot({ done }: { done: () => void }) {
  const [shots, setShots] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [r, setR] = useState<Result | null>(null)
  const [body, setBody] = useState('')
  const pick = useRef<HTMLInputElement>(null)

  const take = async (fs?: FileList | File[] | null) => { const list = [...(fs || [])].filter((f) => f.type.startsWith('image/')); if (!list.length) return; setR(null); const add = await Promise.all(list.map(shrink)); setShots((s) => s.concat(add).slice(0, 3)) }
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => { take(e.clipboardData?.files || null) }
    window.addEventListener('paste', onPaste); return () => window.removeEventListener('paste', onPaste)
  }, [])

  const read = async () => {
    if (!shots.length || busy) return
    setBusy(true)
    try {
      const out: Result = await api({ action: 'pitta-prospect' }, 'POST', { images: shots, mediaType: 'image/jpeg' })
      setR(out); setBody(out.draft?.body || '')
      if (out.ok) loadAll()
    } catch (e) { setR({ ok: false, error: String((e as Error).message || e) }) }
    setBusy(false)
  }
  const decide = async (yes: boolean) => {
    if (!r?.pendingId) return
    try {
      const out = await api({ action: 'pitta-approve' }, 'POST', { id: r.pendingId, approve: yes, ...(yes && body !== r.draft?.body ? { body } : {}) })
      toast(yes ? (out.ok ? '✉ Enviado desde tu Gmail' : out.text || 'No se envió') : 'Borrador descartado', yes && !out.ok ? 'err' : 'ok')
      loadAll(); done()
    } catch (e) { toast(String((e as Error).message || e), 'err') }
  }
  const copy = () => navigator.clipboard.writeText(body).then(() => toast('Copiado: pégalo en Instagram o WhatsApp'))

  return (
    <div className="pz-modal" onClick={done}>
      <div className="pz-sheet center pz-shot" onClick={(e) => e.stopPropagation()}>
        <h3 className="serif">Prospecto desde una captura</h3>
        {!r?.ok && (
          <>
            {!!shots.length && <div className="pz-shots">{shots.map((s, i) => <div key={i} className="pz-thumb"><img src={s} alt="" /><button type="button" aria-label="Quitar" onClick={() => setShots(shots.filter((_, j) => j !== i))}>×</button></div>)}</div>}
            {shots.length < 3 && <button type="button" className="pz-drop" onClick={() => pick.current?.click()}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files) }}>
              <span>{shots.length ? `Agrega otra captura del mismo negocio (${shots.length}/3), por ejemplo su contacto o su web` : 'Arrastra, pega (⌘V) o elige hasta 3 capturas del mismo negocio: perfil, contacto, web'}</span>
            </button>}
          </>
        )}
        <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { take(e.target.files); e.target.value = '' }} />
        {r && !r.ok && <p className="pink">{r.error}</p>}
        {r?.ok && r.lead && (
          <div className="pz-shot-out">
            <div className="pz-cap">{r.created ? 'Lead creado' : 'Ya estaba en tu CRM'}</div>
            <button type="button" className="pz-link" onClick={() => { openClient(r.lead!.id); done() }}><b>{r.lead.name}</b>{r.lead.company && r.lead.company !== r.lead.name ? ` · ${r.lead.company}` : ''}</button>
            <small className="pz-dim">{[r.read?.industry, r.read?.city, r.read?.instagram, r.read?.website].filter(Boolean).join(' · ')}</small>
            <p>{r.email?.email ? <>✉ <b>{r.email.email}</b> <span className="pz-dim">· fuente: {r.email.source}</span></> : <span className="pz-dim">Sin correo público{r.email?.tried?.length ? ` (revisé ${r.email.tried.length} páginas de su web)` : ''}. Escríbele por {r.read?.instagram ? 'Instagram' : 'WhatsApp'}.</span>}</p>
            {(r.read?.gaps?.length || r.read?.observation) && (
              <div className="pz-analysis">
                <div className="pz-cap">{r.read?.web_presence === 'link_page' ? `Sin web propia · solo una página de enlaces${r.read.link_page_service ? ` (${r.read.link_page_service})` : ''}` : r.read?.web_presence === 'social_only' ? 'Sin web · solo redes' : 'Lo que les cuesta clientes'}</div>
                <ul>{(r.read?.gaps?.length ? r.read.gaps : [r.read!.observation]).map((g, i) => <li key={i}>{g}</li>)}</ul>
                {r.read?.cost_of_staying_same && <p className="pz-dim">Si no cambia: {r.read.cost_of_staying_same}</p>}
                {r.read?.pitch_angle && <p><b>Qué ofrecerle:</b> {r.read.pitch_angle}</p>}
              </div>
            )}
            {r.draft && !r.draft.skip ? (
              <>
                <div className="pz-cap">{r.channel === 'email' ? 'Primer correo · por aprobar' : 'Primer mensaje · para enviar a mano'}</div>
                {r.channel === 'email' && <b>{r.draft.subject}</b>}
                <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={7} />
                {r.draft.why && <small className="pz-dim">{r.draft.why}</small>}
                {r.draft.lint && !r.draft.lint.ok && <small className="pink">Revisa: {r.draft.lint.issues.join(' · ')}</small>}
              </>
            ) : r.draft?.skip ? <p className="pz-dim">PITTA no propuso mensaje: {r.draft.skip_reason}</p> : null}
            {r.channel === 'email' && r.instagram_dm && <IgDM text={r.instagram_dm} handle={r.read?.instagram} />}
          </div>
        )}
        <div className="pz-inline">
          <button type="button" className="pz-btn" onClick={() => (r?.pendingId ? decide(false) : done())}>{r?.pendingId ? 'Descartar borrador' : 'Cerrar'}</button>
          {!r?.ok && <button type="button" className="pz-btn gold" disabled={!shots.length || busy} onClick={read}>{busy ? 'Leyendo…' : shots.length > 1 ? `Leer ${shots.length} capturas` : 'Leer captura'}</button>}
          {r?.ok && r.pendingId && <button type="button" className="pz-btn gold" onClick={() => decide(true)}>Aprobar y enviar</button>}
          {r?.ok && !r.pendingId && body && <button type="button" className="pz-btn gold" onClick={copy}>Copiar mensaje</button>}
        </div>
      </div>
    </div>
  )
}
