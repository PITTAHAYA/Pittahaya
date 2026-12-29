import { useCallback, useEffect, useState } from 'react'
import { escape, setView, toggleFullscreen } from './lib/actions'
import { ErrorBoundary, Modals } from './ui/CrmUI'
import { probeAssets } from './lib/assets'
import { loadLiveClients } from './live/bridge'
import { startSync } from './live/sync'
import { PowerSwitch } from './live/Power'
import { PittaLayer } from './pz/Layer'
import { PittaPresence } from './pz/Presence'
import { loadFiscal } from './live/fiscal'
import { resetSim } from './lib/sim'
import { initAudio, play, setMuted } from './lib/audio'
import { Scene } from './three/Scene'
import { useStore } from './store/useStore'
import { toggleLang } from './i18n'
import { Boot, bootControl } from './ui/Boot'
import { ClientPanel } from './ui/ClientPanel'
import { CommandPalette } from './ui/CommandPalette'
import { Cursor } from './ui/Cursor'
import { HUD } from './ui/HUD'
import { ScreenFX } from './ui/ScreenFX'
import { Tooltip } from './ui/Tooltip'

async function loadFonts() {
  await Promise.all(
    ['400 100px "Instrument Serif"', '400 16px "Inter Tight"', '600 16px "Inter Tight"', '400 16px "JetBrains Mono"'].map((f) => document.fonts.load(f).catch(() => undefined)),
  )
}

export default function App() {
  const [fonts, setFonts] = useState(false)
  const [probed, setProbed] = useState(false)
  const [sceneReady, setSceneReady] = useState(false)
  const onReady = useCallback(() => setSceneReady(true), [])

  useEffect(() => {
    loadFonts().then(() => setFonts(true))
    const live = loadLiveClients().then((clients) => { resetSim(); useStore.setState({ clients, tasksDone: [] }); startSync(); loadFiscal().catch(() => {}); setInterval(() => loadFiscal().catch(() => {}), 60000); if (localStorage.getItem('pitta-sound') !== '1') { setMuted(true); useStore.setState({ muted: true }) } }).catch((e) => useStore.getState().toast('⚠ ' + String(e?.message || e).slice(0, 80), 'red'))
    live.finally(() => probeAssets().finally(() => setProbed(true)))
    initAudio().then(() => setMuted(useStore.getState().muted))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState()
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !!target?.isContentEditable
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (s.booting) return
        s.set({ paletteOpen: !s.paletteOpen })
        play('whooshSoft', { rate: 1.6, volume: 0.2 })
        return
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (s.modal) {
        if (k === 'escape') s.set({ modal: null })
        return
      }
      // Shift+R: recarga los datos reales
      if (k === 'r' && e.shiftKey) return location.reload()
      if (k === 'f') return toggleFullscreen()
      if (k === '$') return import('./pz/data').then((d) => d.useP.setState({ view: 'finance' }))
      if (k === 'm') {
        setMuted(!s.muted)
        s.set({ muted: !s.muted })
        localStorage.setItem('pitta-sound', s.muted ? '1' : '0')
        return
      }
      if (k === 'l') return toggleLang()
      if (s.booting) {
        if (k === ' ' || k === 'enter' || k === 'escape') {
          e.preventDefault()
          bootControl.skip()
        }
        return
      }
      if (k === 'escape') return escape()
      if (s.paletteOpen) return
      if (e.key === '?') {
        e.preventDefault()
        return s.set({ modal: { kind: 'help' } })
      }
      if (k === 'p') return setView('pipeline')
      if (k === 'w') return setView('world')
      if (k === 't') return setView('focus')
      // G toggles galaxy ↔ globe (from any other mode it returns to the galaxy)
      if (k === 'g') return setView(s.view === 'galaxy' ? 'world' : 'galaxy')
      if (k === 'n') {
        // keep the key from landing in the form's first field once it takes focus
        e.preventDefault()
        return s.set({ modal: { kind: 'create' } })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ready = fonts && probed && sceneReady
  return (
    <div className="app live">
      {fonts && (
        <ErrorBoundary name="scene" fallback="scene">
          <Scene onReady={onReady} />
        </ErrorBoundary>
      )}
      <ErrorBoundary name="hud">
        <HUD />
        <PowerSwitch />
        <PittaLayer />
        <PittaPresence />
      </ErrorBoundary>
      <Tooltip />
      <ErrorBoundary name="panel">
        <ClientPanel />
      </ErrorBoundary>
      <Modals />
      <ScreenFX />
      <Boot ready={ready} />
      <CommandPalette />
      <Cursor />
    </div>
  )
}
