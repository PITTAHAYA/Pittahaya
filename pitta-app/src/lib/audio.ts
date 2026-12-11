import { LIVE } from '../live/bridge'
import { Howl, Howler } from 'howler'
import { time } from './time'

/**
 * All sound design is synthesized at boot with OfflineAudioContext, encoded to WAV
 * and played through Howler — no audio files to ship or license.
 */
type SoundName = 'tick' | 'hover' | 'click' | 'whoosh' | 'whooshSoft' | 'chime' | 'supernova' | 'bass' | 'rise' | 'sparkle' | 'type' | 'boot' | 'shatter'

const SR = 44100
const sounds: Partial<Record<SoundName, Howl>> = {}
let drone: Howl | null = null
let ready = false

function encodeWav(buf: AudioBuffer) {
  const ch = buf.numberOfChannels
  const len = buf.length * ch * 2 + 44
  const out = new DataView(new ArrayBuffer(len))
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)))
  w(0, 'RIFF'); out.setUint32(4, len - 8, true); w(8, 'WAVE'); w(12, 'fmt ')
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true)
  out.setUint32(24, SR, true); out.setUint32(28, SR * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true)
  w(36, 'data'); out.setUint32(40, len - 44, true)
  const data = Array.from({ length: ch }, (_, i) => buf.getChannelData(i))
  let o = 44
  for (let i = 0; i < buf.length; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]))
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true)
      o += 2
    }
  return URL.createObjectURL(new Blob([out], { type: 'audio/wav' }))
}

async function render(seconds: number, build: (ctx: OfflineAudioContext, out: AudioNode) => void) {
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * seconds), SR)
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -10
  comp.connect(ctx.destination)
  build(ctx, comp)
  return encodeWav(await ctx.startRendering())
}

function noise(ctx: BaseAudioContext, seconds: number) {
  const b = ctx.createBuffer(1, Math.ceil(SR * seconds), SR)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  const s = ctx.createBufferSource()
  s.buffer = b
  return s
}

function tone(ctx: BaseAudioContext, out: AudioNode, f: number, t0: number, dur: number, gain: number, type: OscillatorType = 'sine', fEnd?: number) {
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(f, t0)
  if (fEnd) o.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur)
  g.gain.setValueAtTime(0, t0)
  g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.01, dur * 0.1))
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g).connect(out)
  o.start(t0)
  o.stop(t0 + dur + 0.05)
}

function sweep(ctx: BaseAudioContext, out: AudioNode, dur: number, f0: number, f1: number, f2: number, gain: number) {
  const n = noise(ctx, dur)
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.Q.value = 1.4
  bp.frequency.setValueAtTime(f0, 0)
  bp.frequency.exponentialRampToValueAtTime(f1, dur * 0.45)
  bp.frequency.exponentialRampToValueAtTime(f2, dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, 0)
  g.gain.linearRampToValueAtTime(gain, dur * 0.4)
  g.gain.exponentialRampToValueAtTime(0.0001, dur)
  n.connect(bp).connect(g).connect(out)
  n.start()
}

const recipes: Record<SoundName, [number, (ctx: OfflineAudioContext, out: AudioNode) => void, number]> = {
  tick: [0.08, (c, o) => tone(c, o, 2600, 0, 0.05, 0.25), 0.25],
  hover: [0.08, (c, o) => tone(c, o, 1900, 0, 0.04, 0.18), 0.18],
  click: [0.12, (c, o) => { tone(c, o, 1200, 0, 0.06, 0.3, 'triangle', 600); tone(c, o, 3200, 0, 0.03, 0.08) }, 0.35],
  type: [0.04, (c, o) => tone(c, o, 3400 + Math.random() * 400, 0, 0.02, 0.1, 'triangle'), 0.12],
  whoosh: [1.1, (c, o) => sweep(c, o, 1.1, 250, 2600, 380, 0.7), 0.45],
  whooshSoft: [0.7, (c, o) => sweep(c, o, 0.7, 500, 1800, 700, 0.4), 0.3],
  rise: [1.6, (c, o) => { sweep(c, o, 1.6, 120, 900, 3000, 0.4); tone(c, o, 110, 0, 1.6, 0.25, 'sine', 220) }, 0.35],
  chime: [2.4, (c, o) => {
    ;[1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
      tone(c, o, f, i * 0.07, 2.2 - i * 0.2, 0.22 - i * 0.03)
      tone(c, o, f * 2.76, i * 0.07, 0.6, 0.04)
    })
  }, 0.5],
  sparkle: [1.2, (c, o) => { for (let i = 0; i < 9; i++) tone(c, o, 2200 + Math.random() * 2600, i * 0.08, 0.35, 0.06) }, 0.35],
  supernova: [3.2, (c, o) => {
    tone(c, o, 70, 0, 2.6, 0.9, 'sine', 28)
    tone(c, o, 140, 0, 0.9, 0.35, 'triangle', 40)
    const n = noise(c, 2.4)
    const lp = c.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(9000, 0)
    lp.frequency.exponentialRampToValueAtTime(200, 2.2)
    const g = c.createGain()
    g.gain.setValueAtTime(0.8, 0)
    g.gain.exponentialRampToValueAtTime(0.0001, 2.4)
    n.connect(lp).connect(g).connect(o)
    n.start()
    for (let i = 0; i < 14; i++) tone(c, o, 1800 + Math.random() * 3000, 0.25 + i * 0.12, 0.6, 0.05)
  }, 0.8],
  bass: [2.0, (c, o) => {
    tone(c, o, 55, 0, 1.9, 0.9, 'sine', 24)
    tone(c, o, 110, 0, 1.2, 0.25, 'sawtooth', 30)
    sweep(c, o, 1.4, 2000, 400, 60, 0.25)
  }, 0.75],
  boot: [1.4, (c, o) => { tone(c, o, 880, 0, 1.3, 0.2); tone(c, o, 1320, 0.05, 1.1, 0.08) }, 0.35],
  shatter: [2.2, (c, o) => {
    sweep(c, o, 2.0, 3000, 700, 120, 0.55)
    tone(c, o, 60, 0, 1.8, 0.5, 'sine', 30)
    for (let i = 0; i < 18; i++) tone(c, o, 2800 + Math.random() * 3500, Math.random() * 0.5, 0.25, 0.04)
  }, 0.6],
}

async function renderDrone() {
  // 8s seamless loop: every frequency completes an integer number of cycles
  return render(8, (ctx, out) => {
    const master = ctx.createGain()
    master.gain.value = 0.5
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 900
    master.connect(lp).connect(out)
    ;[[55, 0.32], [55.25, 0.22], [82.5, 0.16], [110, 0.12], [164.75, 0.05], [220.125, 0.03]].forEach(([f, g]) => {
      const o = ctx.createOscillator()
      o.frequency.value = f
      const gn = ctx.createGain()
      gn.gain.value = g
      const lfo = ctx.createOscillator()
      lfo.frequency.value = 0.125 * (1 + (f % 3))
      const lg = ctx.createGain()
      lg.gain.value = g * 0.5
      lfo.connect(lg).connect(gn.gain)
      o.connect(gn).connect(master)
      o.start(0)
      lfo.start(0)
    })
  })
}

export async function initAudio() {
  if (ready) return
  ready = true
  await Promise.all(
    (Object.keys(recipes) as SoundName[]).map(async (k) => {
      const [dur, fn, vol] = recipes[k]
      const src = await render(dur, fn)
      sounds[k] = new Howl({ src: [src], format: ['wav'], volume: vol, pool: 8 })
    }),
  )
  drone = new Howl({ src: [await renderDrone()], format: ['wav'], loop: true, volume: 0 })
}

let lastPlay: Record<string, number> = {}

/** Browsers keep audio locked until the first click/key; sounds requested before that are dropped, not queued. */
const audioRunning = () => Howler.ctx?.state === 'running'

export function play(name: SoundName, opts: { rate?: number; volume?: number; throttle?: number } = {}) {
  const s = sounds[name]
  // Howler would otherwise queue every locked sound and fire them all at once on the first click
  if (!s || !audioRunning()) return
  const now = performance.now()
  if (opts.throttle && now - (lastPlay[name] ?? 0) < opts.throttle) return
  lastPlay[name] = now
  const id = s.play()
  s.rate((opts.rate ?? 1) * (time.scale < 1 ? 0.8 : 1), id)
  if (opts.volume !== undefined) s.volume(opts.volume, id)
}

let droneWanted = false

export function startDrone() {
  if (LIVE) return
  droneWanted = true
  if (!drone || drone.playing() || !audioRunning()) return
  drone.play()
  drone.fade(0, 0.35, 3000)
}

// once the first gesture unlocks audio, bring in the ambient drone if the galaxy is already up
if (typeof window !== 'undefined') {
  const unlock = () => {
    Howler.ctx?.resume?.()
    setTimeout(() => {
      if (!audioRunning()) return
      window.removeEventListener('pointerdown', unlock)
      window.removeEventListener('keydown', unlock)
      if (droneWanted) startDrone()
    }, 120)
  }
  window.addEventListener('pointerdown', unlock)
  window.addEventListener('keydown', unlock)
}

export function setMuted(m: boolean) {
  Howler.mute(m)
}
