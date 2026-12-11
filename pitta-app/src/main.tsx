import { createRoot } from 'react-dom/client'
import App from './App'
import './index.css'
import './crm.css'

createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.DEV) {
  Promise.all([import('./lib/fx'), import('./lib/director'), import('./lib/sim'), import('./store/useStore'), import('./lib/time')]).then(([a, b, c, d, e]) => {
    ;(window as any).__nebula = { fx: a.fx, cam: b.cam, sim: c.sim, store: d.useStore, time: e.time }
  })
}

// ?test: let animations complete on wall-clock time even when a headless renderer is slow
if (new URLSearchParams(location.search).has('test')) import('gsap').then(({ gsap }) => gsap.ticker.lagSmoothing(0))
