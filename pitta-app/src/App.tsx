import { useCallback, useEffect, useState } from 'react'
import { startAutopilot, startReel, stopAutopilot } from './autopilot/autopilot'
import { escape, resetDemoAll, setView, toggleFullscreen, toggleRecording, toggleSlowmo } from './lib/actions'
import { advance, ErrorBoundary, Modals } from './ui/CrmUI'
import { probeAssets } from './lib/assets'
import { LIVE, loadLiveClients } from './live/bridge'
import { startSync } from './live/sync'
import { PowerSwitch } from './live/Power'
import { PittaLayer } from './pz/Layer'
import { PittaPresence } from './pz/Presence'
import { loadFiscal, useFiscal } from './live/fiscal'
import { resetSim } from './lib/sim'
import { initAudio, play, setMuted } from './lib/audio'
import { Scene } from './three/Scene'
import { useStore } from './store/useStore'
import { toggleLang, tr } from './i18n'
import { Boot, bootControl } from './ui/Boot'
import { ClientPanel } from './ui/ClientPanel'
import { Captions } from './ui/Captions'
import { CommandPalette } from './ui/CommandPalette'
import { Cursor } from './ui/Cursor'
import { EndCard } from './ui/EndCard'
import { FilePreview } from './ui/FilePreview'
import { HUD } from './ui/HUD'
import { ScreenFX } from './ui/ScreenFX'
import { TimeMachine } from './ui/TimeMachine'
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
  const recording = useStore((s) => s.recording)
  const autopilot = useStore((s) => s.autopilot)
  const onReady = useCallback(() => setSceneReady(true), [])

  useEffect(() => {
    loadFonts().then(() => setFonts(true))
    const live = LIVE
      ? loadLiveClients().then((clients) => { resetSim(); useStore.setState({ clients, tasksDone: [], simDays: 0 }); startSync(); loadFiscal().catch(() => {}); setInterval(() => loadFiscal().catch(() => {}), 60000); if (localStorage.getItem('pitta-sound') !== '1') { setMuted(true); useStore.setState({ muted: true }) } }).catch((e) => useStore.getState().toast('⚠ ' + String(e?.message || e).slice(0, 80), 'red'))
      : Promise.resolve()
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
        if (s.booting || s.autopilot) return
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
      // Shift+R: restore the exact initial demo state, without reloading
      if (k === 'r' && e.shiftKey) return LIVE ? location.reload() : resetDemoAll()
      // keys that always work (also during the boot and autopilot)
      if (k === 'r' && !LIVE) return toggleRecording()
      if (k === 'f') return toggleFullscreen()
      if (k === 's' && !LIVE) return toggleSlowmo()
      if (k === '$' && LIVE) return import('./pz/data').then((d) => d.useP.setState({ view: 'finance' }))
      if (k === 'm') {
        setMuted(!s.muted)
        s.set({ muted: !s.muted })
        if (LIVE) localStorage.setItem('pitta-sound', s.muted ? '1' : '0')
        return
      }
      if (k === 'd' && !LIVE) return startAutopilot()
      if (k === 'v' && !LIVE) return startReel()
      if (k === 'l') return toggleLang()
      if (k === 'c' && !LIVE) {
        s.set({ captions: !s.captions })
        s.toast(s.captions ? tr().captionsOff : tr().captionsOn, 'cyan')
        return
      }
      if (s.autopilot) {
        if (k === 'escape') stopAutopilot()
        return
      }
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
      if (e.key === ']') return advance(1)
      if (e.key === '}') return advance(7)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const ready = fonts && probed && sceneReady
  return (
    <div className={`app ${LIVE ? 'live' : ''} ${recording ? 'is-recording' : ''} ${autopilot ? 'is-autopilot' : ''}`}>
      {fonts && (
        <ErrorBoundary name="scene" fallback="scene">
          <Scene onReady={onReady} />
        </ErrorBoundary>
      )}
      <ErrorBoundary name="hud">
        <HUD />
        <PowerSwitch />
        {LIVE && <PittaLayer />}
        {LIVE && <PittaPresence />}
      </ErrorBoundary>
      {!LIVE && <TimeMachine />}
      <Tooltip />
      <ErrorBoundary name="panel">
        <ClientPanel />
      </ErrorBoundary>
      <Modals />
      <ScreenFX />
      <Captions />
      <Boot ready={ready} />
      <CommandPalette />
      <FilePreview />
      <EndCard />
      <Cursor />
    </div>
  )
}
