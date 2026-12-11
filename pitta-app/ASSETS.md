# NEBULA — Asset Request · Batch #1

> **Status:** ASSET 01 and 02 are delivered (Minimax Hailuo 2.3, 1080p, 6 s each; the loop is ping-ponged to 11.75 s by `npm run optimize-media`). ASSET 05 is skipped, because AI video garbles the lettering, so the particle end card stays. Assets 03, 04, 06 and 07 are images to generate yourself.

Everything below already has a **procedural fallback** running in the app (labelled "TEMP · procedural fallback" in the bottom-right corner, hidden in Recording mode). Drop a file at the listed path and refresh: the app detects it automatically and swaps it in. Then run `npm run optimize-media` to compress it.

Shared style for every asset: deep-space black `#05060A`, nebula magenta `#FF2E7E`, dragonfruit pink `#FF4FA3`, electric cyan `#3DF5FF`, warm gold `#FFC56B`. Cinematic, high-end, no text unless stated, no watermarks.

---

## ASSET 01 — Cold-open video (logo forming from cosmic dust)
- **File:** `public/media/nebula-intro.mp4`
- **Used:** Plays full-screen before the particle boot sequence (section 1), then hands off seamlessly to it.
- **Spec:** 2560×1440 (16:9), 24 or 30 fps, **4–5 s**, H.264, no audio, **no loop**
- **Critical hand-off:** the **last 0.5 s must be pure black with a single small glowing pink point dead-centre**. The live particle sequence starts from that exact point.
- **Prompt:**
  > Cinematic macro shot in deep space, pure black background #05060A. Fine cosmic dust in magenta #FF2E7E, dragonfruit pink #FF4FA3 and faint cyan #3DF5FF drifts in slow motion, swirling inward like a tiny galaxy being born. The dust condenses toward the exact centre of frame into one intensely bright pink point of light, with soft volumetric glow and subtle lens bloom. In the final half-second everything else fades to pure black, leaving only that single glowing pink point centred. Elegant, luxurious, minimal, shallow depth of field, anamorphic feel, no text, no logo, no stars in the foreground. 16:9, 5 seconds.

## ASSET 02 — Looping deep-space background
- **File:** `public/media/space-loop.mp4`
- **Used:** Far backdrop behind the 3D galaxy in every view (layered under the procedural nebula and starfield).
- **Spec:** 2560×1440 (16:9), 30 fps, **12 s, seamless loop** (first and last frame identical), H.264, no audio
- **Prompt:**
  > Extremely dark, slow-drifting deep-space nebula backdrop for a luxury interface. Mostly black #05060A with soft, wispy clouds of magenta #FF2E7E and dragonfruit pink #FF4FA3, a hint of electric cyan #3DF5FF at the edges. Very low contrast, very slow movement (barely perceptible drift), no bright stars, no planets, no foreground objects, nothing in the centre third of the frame that competes for attention. Seamless loop, 12 seconds, 16:9, cinematic grain.

## ASSET 03 — Planet surface textures (×6)
- **Files:** `public/media/planets/planet-01.webp` … `planet-06.webp`
- **Used:** Surfaces of the 40 client planets (sections 2–4). Textures are tinted per client, so keep them rich but not over-saturated. All six must exist before they're used.
- **Spec:** **2048×1024 (2:1 equirectangular)**, seamless left↔right edge, no visible poles pinching, no lighting baked in (flat albedo), WebP or PNG
- **Prompts (one each):**
  1. `planet-01` > Equirectangular gas giant texture, flowing horizontal bands of deep magenta and dusty rose with soft storm swirls, flat albedo, no lighting, seamless horizontally, 2:1.
  2. `planet-02` > Equirectangular icy planet texture, pale cyan and white fractured ice sheets with thin glowing teal cracks, flat albedo, seamless horizontally, 2:1.
  3. `planet-03` > Equirectangular desert planet texture, warm gold and amber dunes with dark copper canyons, flat albedo, seamless horizontally, 2:1.
  4. `planet-04` > Equirectangular coral planet texture, dragonfruit pink and soft peach organic patterns like marble and coral reefs, flat albedo, seamless horizontally, 2:1.
  5. `planet-05` > Equirectangular violet storm planet, swirling purple and indigo clouds with a large elegant vortex, flat albedo, seamless horizontally, 2:1.
  6. `planet-06` > Equirectangular ocean planet texture, deep teal oceans with scattered dark emerald islands and soft cloud wisps, flat albedo, seamless horizontally, 2:1.

## ASSET 04 — Client avatar portraits (×40, optional)
- **Files:** `public/media/avatars/<id>.webp` (names below)
- **Used:** Hover cards, the client panel header, Today cards, command palette, "Ready to close" list. Missing portraits keep the gradient-orb avatar, so you can deliver any subset.
- **Spec:** **1024×1024 (1:1)**, head-and-shoulders, centred face, WebP
- **Template prompt** (swap in the details from the table):
  > Editorial portrait of [NAME], [ROLE] of [COMPANY] from [CITY], luxury fashion-magazine style, head and shoulders, softly lit against a dark background #05060A with a subtle magenta-pink rim light and a faint cyan kicker light, calm confident expression, refined wardrobe, shallow depth of field, photographic realism, square 1:1.

| File | Name | Role, company | City |
|---|---|---|---|
| `marco-bellini.webp` | Marco Bellini | CEO, Bellini Hospitality Group | Florence, Italy |
| `amara-okafor.webp` | Amara Okafor | Founder, Lumen Residences | Lagos, Nigeria |
| `sofia-lindqvist.webp` | Sofia Lindqvist | Creative Director, Nordhaus Atelier | Stockholm, Sweden |
| `hiroshi-tanaka.webp` | Hiroshi Tanaka | Managing Director, Kaze Watches | Tokyo, Japan |
| `isabela-duarte.webp` | Isabela Duarte | Owner, Duarte Joias | São Paulo, Brazil |
| `liam-o-connell.webp` | Liam O'Connell | VP Brand, Harbor & Vale Hotels | Dublin, Ireland |
| `chloe-marchand.webp` | Chloé Marchand | Brand Director, Maison Verlaine | Paris, France |
| `rafael-mendoza.webp` | Rafael Mendoza | Co-founder, Casa Ámbar Tequila | Mexico City, Mexico |
| `noor-al-haddad.webp` | Noor Al-Haddad | Chairwoman, Al Noor Perfumery | Dubai, UAE |
| `ethan-brooks.webp` | Ethan Brooks | Head of Marketing, Brooks & Rowe Yachts | Miami, USA |
| `mei-lin-zhao.webp` | Mei Lin Zhao | COO, Jade Pavilion Resorts | Singapore, Singapore |
| `lukas-brandt.webp` | Lukas Brandt | Design Lead, Brandt Automobile Design | Munich, Germany |
| `ana-ferreira.webp` | Ana Ferreira | Winemaker, Solar do Douro Wines | Porto, Portugal |
| `kwame-mensah.webp` | Kwame Mensah | Curator, Asante Gallery | Accra, Ghana |
| `olivia-hart.webp` | Olivia Hart | CEO, Hartwell Skincare | London, UK |
| `mateo-rossi.webp` | Mateo Rossi | Owner, Rossi Ceramiche | Sassuolo, Italy |
| `priya-raman.webp` | Priya Raman | Founder, Saffron & Silk | Mumbai, India |
| `jonas-weber.webp` | Jonas Weber | General Manager, Alpenglühen Spa | Zurich, Switzerland |
| `camila-reyes.webp` | Camila Reyes | Principal, Reyes Arquitectura | Bogotá, Colombia |
| `daniel-kim.webp` | Daniel Kim | Director of Design, Seoul Atelier Mobility | Seoul, South Korea |
| `elena-petrova.webp` | Elena Petrova | Executive Director, Petrova Ballet Foundation | Sofia, Bulgaria |
| `grace-whitfield.webp` | Grace Whitfield | Managing Partner, Whitfield Estates | Sydney, Australia |
| `youssef-benali.webp` | Youssef Benali | Founder, Riad Zellige Hotels | Marrakech, Morocco |
| `astrid-nilsen.webp` | Astrid Nilsen | Studio Lead, Fjord Light Studio | Oslo, Norway |
| `gabriel-costa.webp` | Gabriel Costa | Founder, Costa Verde Surf Co. | Rio de Janeiro, Brazil |
| `hannah-goldberg.webp` | Hannah Goldberg | President, Goldberg & Lane Jewelers | New York, USA |
| `tomas-alvarez.webp` | Tomás Alvarez | Owner, Viña Alvarez | Santiago, Chile |
| `leila-haddad.webp` | Leila Haddad | Principal Designer, Cedar & Gold Interiors | Beirut, Lebanon |
| `william-chen.webp` | William Chen | Principal, Chen Capital Family Office | Vancouver, Canada |
| `freya-larsen.webp` | Freya Larsen | CEO, Larsen Audio | Copenhagen, Denmark |
| `arjun-mehta.webp` | Arjun Mehta | Director, Mehta Heritage Hotels | Jaipur, India |
| `charlotte-dubois.webp` | Charlotte Dubois | Head of Brand, Dubois Champagne | Reims, France |
| `kenji-watanabe.webp` | Kenji Watanabe | Master Smith, Watanabe Knives | Osaka, Japan |
| `zara-ahmed.webp` | Zara Ahmed | Designer, Zara Ahmed Couture | Lahore, Pakistan |
| `nikos-papadakis.webp` | Nikos Papadakis | Owner, Aegean Blue Villas | Athens, Greece |
| `valeria-montes.webp` | Valeria Montes | Gallerist, Montes Galería | Buenos Aires, Argentina |
| `sebastian-hoffmann.webp` | Sebastian Hoffmann | CEO, Hoffmann Pianos | Vienna, Austria |
| `aiko-mori.webp` | Aiko Mori | Owner, Mori Tea House | Kyoto, Japan |
| `julian-ashford.webp` | Julian Ashford | Founder, Ashford Motor Club | Los Angeles, USA |
| `ines-benoit.webp` | Inès Benoit | CEO, Benoit Haute Horlogerie | Geneva, Switzerland |

## ASSET 05 — End-card video
- **File:** `public/media/pittahaya-endcard.mp4`
- **Used:** End card at the end of Demo Autopilot (replaces the particle "Built by PITTAHAYA" card).
- **Spec:** 2560×1440 (16:9), 30 fps, **4–5 s**, H.264, no audio, ends on a held frame (no loop)
- **Prompt:**
  > Elegant end card on deep black #05060A: thousands of glowing dragonfruit-pink #FF4FA3 particles stream in from the edges and assemble into the word "PITTAHAYA" in a refined high-contrast serif typeface, centred. Above it, small spaced capitals "BUILT BY" fade in; below, "pittahaya.com" in warm gold #FFC56B fades in. Soft magenta bloom, subtle film grain, slow and luxurious, final 1.5 s held still. 16:9.

## ASSET 06 — PITTAHAYA logo mark
- **File:** `public/media/pittahaya-logo.png`
- **Used:** Next to "pittahaya.com" on the particle end card.
- **Spec:** 1024×1024, **transparent background**, PNG. Provide your real logo if you have one; otherwise:
  > Minimal logo mark inspired by a dragonfruit (pitahaya) cross-section, geometric and elegant, dragonfruit pink #FF4FA3 with tiny gold #FFC56B seed accents, flat vector style, transparent background.

## ASSET 07 — Lens dirt texture (optional polish)
- **File:** `public/media/lens-dirt.webp`
- **Used:** Not used. It was tested as a flash overlay on the supernova but washed the frame in grey haze, which conflicts with the crisp look.
- **Spec:** 2560×1440 (16:9), pure black background, WebP
- **Prompt:**
  > Cinematic camera lens dirt overlay, soft bokeh smudges, faint fingerprints and dust specks in neutral white-grey on a pure black background, sparse, concentrated toward the edges, centre mostly clean, 16:9.
