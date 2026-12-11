# NEBULA — a cinematic CRM by PITTAHAYA

A working CRM for **Aurelia Studios** (fictional design studio, HQ Vancouver) rendered as a living galaxy: real data model, health scoring, CRUD, AI follow-ups and a simulated clock. Built as a showcase to be screen-recorded at 1920×1080 / 2560×1440 and cut into Instagram videos.

**Easiest:** double-click **`Start NEBULA.command`** in this folder. It installs dependencies the first time, builds the optimized version, starts it at http://localhost:4173 and opens Chrome. Keep the Terminal window open while you record; close it to stop.

Or from a terminal:

```bash
npm install
npm run dev        # development server at http://localhost:5173
npm run build      # production build in dist/
npm run preview    # serve the production build at http://localhost:4173 (smoothest for recording)
```

Stack: Vite · React 18 · TypeScript · three.js via @react-three/fiber + drei + postprocessing (Bloom, ChromaticAberration, DepthOfField, Vignette, Noise, plus a custom warp pass for gravitational lensing and the supernova shockwave) · GSAP (Flip) · Framer Motion · Lenis · Howler · Zustand (persisted to localStorage).

## CRM layer (data, health, AI)

- **Data**: one Zustand store (`src/store/useStore.ts`, schema `DATA_VERSION = 6`, persisted to localStorage; older or corrupt saves reset to the seed). 36 deterministic clients (`src/data/clients.ts`): Ecuador, Canada, USA, Mexico, Spain, Colombia, UK. Featured: **Marco Salazar — Andes Coffee Export (Guayaquil)**, $185K proposal, 11 days silent, proposal unanswered.
- **App clock**: `src/lib/clock.ts` (`appNow()`); **+1 day / +7 days** in the filter bar (or `]` / `}`) age every contact, task, email and activity.
- **Health**: `src/lib/health.ts`, a pure `healthScore` 0–100 (silence weighted by stage, overdue tasks, unanswered emails, deal value, activity trend). Healthy ≥ 70, Cooling 40–69, At risk < 40. Cooling planets dim and drift; at-risk planets pulse red.
- **Galaxy**: size = deal value (log), glow = engagement (interest × health), orbit = stage, halo = health. **AI Alerts** card: Need attention (risk × value, with reasons), Top value, Ready.
- **Client card**: edit, delete (confirm + fade), tasks, log call / email / meeting, notes, AI follow-up.
- **Filters** (country + health) drive the galaxy, the globe and every list at once.
- **AI follow-up**: `server/followup.ts` is a Vite middleware (`/api/followup`) that streams from the Anthropic API. Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY` (optional `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`). The key is read server-side only. Without a key, offline, on error or after 8 s with no first token, the composer switches to the local generator (`src/lib/followup.ts`) with the same streaming feel.
- **Tests**: `npm test` (Vitest: health, KPIs, filters, fallback writer) and `npm run test:e2e` (Playwright: main flow, CRUD + persistence, 20-cycle leak check).

## Keyboard shortcuts

| Key | Action |
|---|---|
| **⌘K** / Ctrl+K | Command palette (fuzzy search + natural phrases) |
| **P** | Pipeline mode: the galaxy flattens into stage rings, so you can drag planets |
| **W** | World view: the galaxy dust morphs into a globe |
| **T** | Today: focus mode with the 5 most important tasks |
| **G** | Galaxy ↔ globe (from any other mode: back to the galaxy) |
| **Shift+R** | Reset demo: exact initial state, no reload |
| **N** | New client |
| **]** / **}** | +1 day / +7 days (simulated clock) |
| **?** | Shortcut help |
| **R** | Recording mode: hides clutter, boosts bloom, hides the system cursor |
| **F** | True fullscreen (Fullscreen API) |
| **V** | **30-second Reel**: an Instagram-ready walkthrough of the best moments, with captions |
| **C** | Turn the Reel captions on or off (before or during a take) |
| **D** | Demo Autopilot: start or stop the ~45 s full tour |
| **S** | Slow motion 0.5× (GSAP, WebGL clock, typing and audio) |
| **M** | Mute or unmute |
| **L** | English ↔ Español (same as the **EN · ES** button in the top bar) |
| **Esc** | Back out: palette → panel → time machine → mode → galaxy |
| **Space** | Skip the intro (during the boot sequence) |

Mouse: drag to rotate, scroll to zoom, click or double-click a planet to dolly in. In Pipeline mode, drag a planet across rings, into the gold core (**Won → supernova**) or into the void on the right (**Lost → black hole**). Click the NEBULA logo to replay the intro.

### Palette phrases
`close marco` (fly in, then pull the deal into the core), `open hiroshi`, `show at risk`, `revenue`, `world`, `pipeline`, `today`, `time machine`, `autopilot`, `end card`, `reset demo`, plus any client, company or city name. While you type, the camera starts flying to the matched client.

Spanish phrases work too, in either language: `cerrar marco`, `abrir hiroshi`, `ver en riesgo`, `ingresos`, `mundo`, `hoy`, `máquina del tiempo` (accents optional), `idioma`.

## Español / English

One click on **EN · ES** in the top bar (or **L**, or `idioma` in ⌘K) switches the whole demo: interface, the CRM content (roles, projects, tasks, emails, notes, timeline, AI insights and drafts, dates, cities and countries), toasts and the Reel captions. The choice is saved, so a reload keeps the language. If nothing is saved yet, it follows the browser language. To record the Spanish Reel: press **L**, then **V**.

## Recording workflow

1. Open in Chrome at full resolution and press **F** (fullscreen), then **R** (recording mode).
2. Press **V** for the 30-second Reel, or **D** for the full Autopilot tour. It resets the demo data first, so every take is identical. Press **D** or **Esc** to abort.
3. For B-roll, press **S** and drive it yourself. For extra takes, run `reset demo` from ⌘K.
4. Audio is generated in the browser. It plays once the page has had a key press or click (pressing F, R or D counts).

## 30-second Reel (V)

A scripted take that looks like a person using the CRM: the cursor moves along natural curved paths, overshoots and settles, hesitates before each click, and hovers so client cards pop. It resets the demo data, switches to Recording mode for a clean frame and pins every beat to a clock, so every take is identical. Press **V** again or **Esc** to stop it. Captions (big, bold, the key word in pink) are on by default because most Reels are watched muted; press **C** to hide them if you'll add your own text.

| t | Shot | Caption |
|---|---|---|
| 0.0 s | Particle burst → NEBULA wordmark → shatter → fly into the galaxy (hook) | — |
| 3.5 s | Cursor drifts in and hovers a $410K deal; its card pops | Every client is a **planet**. |
| 5.6 s | Click Marco Bellini → cinematic dolly, client panel slides in | — |
| 6.8 s | The AI insight types itself out | AI spots deals going **cold**. |
| 8.6 s | Click Draft → the follow-up email writes itself → Send | …and writes the follow-up **for you**. |
| 13.7 s | Pipeline mode: the galaxy flattens into stage rings | — |
| 15.2 s | Drag Marco's planet through the rings into the core | Drag a deal into the **core**… |
| 16.9 s | SUPERNOVA: shockwave, gold rain, +$320,000 flies into revenue | …and watch it **close**. |
| 19.9 s | World view: the galaxy morphs into a globe, arcs fly from Vancouver | Your whole pipeline, **worldwide**. |
| 23.9 s | Back to the galaxy, then the time machine rewinds to January and back | Rewind your **entire year**. |
| 28.4 s | End card: Built by PITTAHAYA | — |

## Autopilot timeline (~46 s)

| t | Shot |
|---|---|
| 0.0 s | Boot: pink seed pulses, bursts into the **NEBULA** particle wordmark, which shatters as the camera flies into the galaxy. Line types out: "Good morning, Valentina. 3 deals are ready to close." |
| 5.0 s | Ghost cursor glides over Al Noor Perfumery and Benoit Haute Horlogerie (hover cards, magnetic ring) |
| 7.5 s | Click **Marco Bellini**: 1.2 s expo dolly with depth-of-field rack focus, glass panel slides in, moons orbit |
| 10 s | AI Insight types out, then **Draft**: the email streams into the composer, then **Send** |
| 20 s | Close panel, then **Pipeline**: the galaxy tilts top-down into 5 stage rings |
| 23.5 s | Marco's planet is dragged through the rings (lensing, light trail, ring glow) into the core: **SUPERNOVA** (flash, shockwave, gold rain, +$320,000 flies into Revenue, chime, shake) |
| 30 s | **World view**: particles morph into a dotted globe, light pillars rise, arcs fly from Vancouver HQ, hover a pillar |
| 35 s | Back to the galaxy, then the **Revenue Time Machine** scrubs back to January and forward to today |
| 41.5 s | End card: "Built by PITTAHAYA · pittahaya.com" |

## What's in the CRM

- **36 clients** (`src/data/clients.ts`) with company, role, value ($5K–$420K), stage, engagement, last contact, next task, 3–5 email thread, notes, timeline, files, tags, country and city coordinates, plus stage history for the time machine.
- **Galaxy:** planet size = deal value, glow = engagement, orbit ring = stage (outer Lead → inner Negotiation, gold inner orbit = Won). Clients with no contact in 14+ days dim, drift and pulse red.
- **Client panel:** Overview (AI insight, stats, "Close this deal"), Timeline (also shown as moons orbiting the planet; hover them), Emails (thread + AI composer that streams the draft; sending it warms the planet), Notes (add notes, persisted), Files (preview + copy share link).
- **HUD:** revenue this month (gold, rolls on every change), win rate, deals at risk (click for the at-risk view), live pulse sparkline, ready-to-close list, pipeline value on the core.
- **Today:** five floating 3D glass task cards. Marking one done dissolves it into particles that stream into the core.
- All data persists in localStorage. Use `reset demo` in ⌘K to restore it.

## Media assets

Generation prompts for every asset are in **[ASSETS.md](ASSETS.md)** (batch #1). Drop the files in and refresh: the app probes for them on load and falls back to procedural visuals when a file is missing. Then run `npm run optimize-media` (needs ffmpeg) to compress them.

| # | File | Dimensions | Used in | Fallback today |
|---|---|---|---|---|
| 01 | `public/media/nebula-intro.mp4` | 1920×1080, 6 s (delivered, Hailuo 2.3) | Cold open before the particle boot | Particle boot only |
| 02 | `public/media/space-loop.mp4` | 1920×1080, 6 s ping-ponged to 11.75 s (delivered, Hailuo 2.3) | Far backdrop in every view, black-crushed under the nebula | Procedural fbm nebula + starfield |
| 03 | `public/media/planets/planet-01…06.webp` | 2048×1024 equirectangular | Planet surfaces (tinted per client) | Procedural noise bands |
| 04 | `public/media/avatars/<client-id>.webp` | 1024×1024 | Hover cards, panel, Today cards, palette | Gradient orb + initials |
| 05 | `public/media/pittahaya-endcard.mp4` | 2560×1440, 4–5 s (skipped by choice) | End card | Particle "PITTAHAYA" wordmark (kept) |
| 06 | `public/media/pittahaya-logo.png` | 1024×1024, transparent | End card beside the URL | Text only |
| 07 | `public/media/lens-dirt.webp` | 2560×1440 (delivered) | Not used: tested on the supernova flash, but it washes the frame in grey haze | — |

## Performance notes

- Planets, atmospheres, risk markers, moons and globe pillars are each a single instanced draw. The globe arcs are merged into one geometry.
- The scene always renders at the screen's full pixel density (Retina = 2×, capped at 2); only particle density adapts to FPS, so the image never goes soft. For an ultra-crisp capture, open `http://localhost:5173/?dpr=3` to supersample.
- The procedural nebula is baked once into a 4096×2048 texture at load instead of being computed per pixel every frame (≈2.7× faster at Retina).
- A sanitize pass at the start of post-processing replaces any invalid (NaN/Inf) pixels before bloom, so a single bad pixel from a GPU driver can never black out the frame.
- All shaders are compiled up front (`gl.compile`) and every scene object stays mounted, so the first camera move never hitches.
- Per-frame state lives outside React (`src/lib/sim.ts`, `src/lib/fx.ts`), so 60 fps updates never re-render the UI.

## Project map

```
src/
  data/        clients (40, seeded), types
  i18n/        EN/ES interface strings, localized CRM content + scripted AI copy, language toggle
  store/       zustand store (persisted CRM data + UI state)
  lib/         actions (view changes, supernova, black hole, close flow), director (camera moves),
               fx/sim (per-frame shared state), audio (synthesized → Howler), geo, metrics, time (slow-mo)
  three/       Scene, CameraRig, Planets, Core/Rings/LostVoid, GalaxyDust (galaxy ↔ globe morph),
               Globe, Moons, BootParticles, FX3D (shockwave/burst/stream), FocusCards, Effects, Interaction
  ui/          HUD, ClientPanel, CommandPalette, TimeMachine, Boot, EndCard, Cursor, ScreenFX, Tooltip…
  autopilot/   scripted ghost-cursor tour
```
