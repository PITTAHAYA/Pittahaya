import { AnimatePresence, motion } from 'framer-motion'
import { play } from '../lib/audio'
import { useStore } from '../store/useStore'
import { useLang, useT } from '../i18n'
import { cx } from '../i18n/content'

/** Lightweight preview for a client file. */
export function FilePreview() {
  const fp = useStore((s) => s.filePreview)
  const client = useStore((s) => s.clients.find((c) => c.id === fp?.clientId))
  const file = client?.files.find((f) => f.id === fp?.fileId)
  const set = useStore((s) => s.set)
  const toast = useStore((s) => s.toast)
  const t = useT()
  const lang = useLang()
  return (
    <AnimatePresence>
      {fp && client && file && (
        <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, pointerEvents: 'none' }} onMouseDown={(e) => e.target === e.currentTarget && set({ filePreview: null })}>
          <motion.div className="file-modal glass" initial={{ scale: 0.92, y: 30, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} transition={{ type: 'spring', stiffness: 220, damping: 22 }}>
            <div className="file-art" style={{ ['--h' as string]: client.hue }}>
              <div className="file-art-title serif">{client.company}</div>
              <div className="file-art-sub">{cx.projectTitle(client, lang)}</div>
              <div className="file-art-kind mono">{file.kind.toUpperCase()}</div>
            </div>
            <div className="file-modal-meta">
              <div>
                <div className="file-modal-name">{file.name}</div>
                <div className="dim mono">
                  {file.size} · {t.sharedWith(client.first)}
                </div>
              </div>
              <div className="file-modal-actions">
                <button
                  className="btn-primary"
                  data-magnetic
                  onClick={() => {
                    navigator.clipboard?.writeText(`https://aurelia.studio/share/${client.id}/${file.id}`).catch(() => undefined)
                    play('chime', { volume: 0.15, rate: 1.6 })
                    toast(t.linkCopied, 'cyan')
                  }}
                >
                  {t.copyLink}
                </button>
                <button className="btn-ghost" data-magnetic onClick={() => set({ filePreview: null })}>
                  {t.close}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
