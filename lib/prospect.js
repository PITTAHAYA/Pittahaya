// lib/prospect.js
// ============================================================
// CAPTURA → PROSPECTO
// Juan sube una captura (Instagram, Google Maps, una web…). PITTA:
//   1. Lee la captura con Claude (sólo lo que se VE; nada inventado).
//   2. Busca un correo PÚBLICO y gratis: el visible en la captura, o el que
//      el propio negocio publica en su web (inicio / contacto). Guarda la fuente.
//      Nunca adivina correos (nada de info@dominio "probable").
//   3. Crea el lead (sin duplicar) con la fuente en una nota y en su memoria.
//   4. Escribe el primer mensaje con el cerebro del closer. Con correo queda
//      "por aprobar" (no se envía solo). Sin correo, queda para Instagram/WhatsApp
//      a mano.
// ============================================================
const dns = require("dns").promises;
const net = require("net");
const { sb } = require("./lead-core.js");
const brain = require("./closer-brain.js");

const S = (v, n = 300) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi;
const VALID_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Direcciones que aparecen en webs pero no son del negocio
const JUNK = /(sentry|wixpress|example\.|domain\.com|email\.com|yourmail|tucorreo|\.(png|jpe?g|gif|webp|svg)$|@2x|noreply|no-reply|godaddy|cloudflare|wordpress|squarespace|shopify\.com$)/i;

const READ_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["is_business", "business_name", "person_name", "industry", "city", "country", "website", "instagram", "phone", "email_visible", "what_they_sell", "web_presence", "link_page_service", "gaps", "cost_of_staying_same", "pitch_angle", "observation", "language", "notes"],
  properties: {
    is_business: { type: "boolean", description: "true only if the screenshot shows a business or professional that could buy a website or AI receptionist" },
    business_name: { type: "string" }, person_name: { type: "string", description: "owner/contact name only if visible" },
    industry: { type: "string" }, city: { type: "string" },
    country: { type: "string", enum: ["ec", "ca", "other", ""] },
    website: { type: "string", description: "domain or URL exactly as visible, else empty" },
    instagram: { type: "string", description: "@handle exactly as visible, else empty" },
    phone: { type: "string", description: "phone/WhatsApp exactly as visible, else empty" },
    email_visible: { type: "string", description: "email ONLY if literally visible in the image, else empty. Never guess." },
    what_they_sell: { type: "string" },
    web_presence: { type: "string", enum: ["own_website", "link_page", "social_only", "unknown"], description: "own_website = a real site on their own domain. link_page = only a rented link-in-bio / button page (linktr.ee, beacons, *.bio, ecu.bio, taplink, a 'Bienvenido a X App' button menu…) — this is NOT a website. social_only = only Instagram/Facebook/WhatsApp." },
    link_page_service: { type: "string", description: "domain of the link page if web_presence is link_page (e.g. ecu.bio), else empty" },
    gaps: { type: "array", items: { type: "string" }, description: "Up to 4 concrete, visible gaps that cost them clients, most important first, in the business's language. Think like a web+local-SEO consultant: no own website (a link page or Instagram does not rank on Google or Maps), customers searching 'burgers in <city>' cannot find them, orders/bookings only by DM or a third-party app that takes commission, no menu/prices on a page Google can read, several locations with no page per location, no reviews visible, etc. Only what the screenshots support." },
    cost_of_staying_same: { type: "string", description: "One sentence: what keeps happening if nothing changes (e.g. 'pagan una mensualidad por una página de botones que Google no muestra, y quien busca hamburguesas en Baños encuentra a la competencia'). In their language." },
    pitch_angle: { type: "string", description: "For Juanfer only, in Spanish: what Pittahaya should offer THIS business and why (e.g. own website with menu, locations and direct ordering, built to appear on Google and Maps, replacing the monthly link page). One or two sentences." },
    observation: { type: "string", description: "The ONE strongest gap, phrased as a concrete, true observation about their online presence seen in the screenshot that matters for getting clients (e.g. no website link in bio, bookings only by DM, no prices). Empty if nothing clear." },
    language: { type: "string", enum: ["es", "en"] },
    notes: { type: "string", description: "Anything else useful that is visible (followers, reviews, hours). Short." }
  }
};

/** 1. Leer las capturas (1 a 3 del mismo negocio). images = [base64 sin prefijo]. */
async function readShot(images, mediaType) {
  const system = "You analyse screenshots for Pittahaya, which builds custom websites that bring clients (made to be found on Google and Google Maps, with direct booking/ordering) and AI receptionists. You think like a sharp sales consultant: find WHY this business is losing clients online and what Pittahaya can fix. Key judgment: a link-in-bio or button page (linktr.ee, *.bio, ecu.bio, beacons, taplink, 'app' menus of buttons) is NOT a website — it is rented, it does not rank on Google, and people searching for what they sell in their city do not find them; if they pay a monthly fee for it, say so. Report contact facts ONLY as visible (never guess emails, names, phones or domains); the analysis fields are your professional judgment, grounded in what you see.";
  const user = images.map((data) => ({ type: "image", source: { type: "base64", media_type: mediaType, data } }));
  user.push({ type: "text", text: images.length > 1 ? `These ${images.length} screenshots are of the SAME business (e.g. profile, contact info, website). Combine what is visible in all of them into one prospect.` : "Extract the prospect from this screenshot." });
  return brain.callClaude({ model: brain.MODEL(), system, user, schema: READ_SCHEMA, maxTokens: 5000, effort: "medium" });
}

// ── 2. Correo público (web del propio negocio) ───────────────
function normUrl(u) {
  let s = S(u, 300); if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try { const x = new URL(s); if (!/^https?:$/.test(x.protocol)) return null; x.hash = ""; return x; } catch { return null; }
}
function privateIp(ip) {
  if (net.isIPv4(ip)) { const [a, b] = ip.split(".").map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127); }
  const v = ip.toLowerCase(); return v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
}
// Evita que una captura haga que el servidor visite direcciones internas.
async function safeHost(host) {
  if (!host || /^(localhost|.*\.local|.*\.internal)$/i.test(host) || net.isIP(host)) return false;
  try { const r = await dns.lookup(host, { all: true }); return r.length > 0 && r.every((a) => !privateIp(a.address)); } catch { return false; }
}
async function fetchText(url) {
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(url, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; PittahayaCRM/1.0)", accept: "text/html" } });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location"); if (!loc) return null;
      const next = new URL(loc, url); if (!(await safeHost(next.hostname))) return null;
      const r2 = await fetch(next, { redirect: "manual", signal: ctrl.signal, headers: { "user-agent": "Mozilla/5.0 (compatible; PittahayaCRM/1.0)" } });
      return r2.ok ? { url: next.href, text: (await r2.text()).slice(0, 400000) } : null;
    }
    if (!r.ok || !/html|text/i.test(r.headers.get("content-type") || "")) return null;
    return { url, text: (await r.text()).slice(0, 400000) };
  } catch { return null; } finally { clearTimeout(t); }
}
function emailsIn(html, siteHost) {
  const decoded = html.replace(/&#64;|&commat;|%40/gi, "@").replace(/\s*\[\s*at\s*\]\s*/gi, "@");
  const mailto = [...decoded.matchAll(/mailto:([^"'?>\s]+)/gi)].map((m) => decodeURIComponent(m[1]));
  const all = [...mailto, ...(decoded.replace(/<[^>]+>/g, " ").match(EMAIL_RE) || [])]
    .map((e) => e.toLowerCase().replace(/[.,;:]+$/, "")).filter((e) => VALID_EMAIL.test(e) && !JUNK.test(e));
  const base = (siteHost || "").replace(/^www\./, "");
  const uniq = [...new Set(all)];
  // Prioridad: del mismo dominio de la web; luego, uno de correo personal publicado en ESA web
  return uniq.sort((a, b) => (b.endsWith("@" + base) ? 1 : 0) - (a.endsWith("@" + base) ? 1 : 0));
}
/** → { email, source } o { email:'', tried:[urls] } */
async function findPublicEmail(website) {
  const u = normUrl(website); if (!u) return { email: "", tried: [] };
  if (/(instagram|facebook|tiktok|linktr\.ee|wa\.me|whatsapp|google\.)/i.test(u.hostname)) return { email: "", tried: [] };
  if (!(await safeHost(u.hostname))) return { email: "", tried: [], why: "dirección no permitida" };
  const paths = ["", "/contacto", "/contact", "/contact-us", "/contactanos"];
  const tried = [];
  for (const p of paths) {
    const url = new URL(p || "/", u.origin).href; tried.push(url);
    const page = await fetchText(url); if (!page) continue;
    const found = emailsIn(page.text, u.hostname);
    if (found.length) return { email: found[0], source: page.url };
  }
  return { email: "", tried };
}

// ── 3. Crear el lead sin duplicar ────────────────────────────
async function findExisting({ email, instagram, name }) {
  const v = (x) => '"' + String(x).replace(/["\\,()*]/g, "") + '"';
  const q = [];
  if (email) q.push(`email.ilike.${v(email)}`);
  const handle = String(instagram || "").toLowerCase().replace(/[^a-z0-9._]/g, "");
  if (handle.length > 2) q.push(`social.ilike.*${handle}*`);
  if (name) q.push(`company.ilike.${v(name)}`);
  if (!q.length) return null;
  const r = await sb(`leads?or=(${encodeURIComponent(q.join(","))})&select=id,name,email,company,status&limit=1`).catch(() => []);
  return (r && r[0]) || null;
}

/**
 * Todo el flujo. AI apagada → no hace nada (devuelve {error:'ai_off'}).
 * → { ok, lead, created, read, email:{email,source}|{email:'',tried}, draft, pendingId }
 */
async function fromScreenshot({ image, images, mediaType }) {
  images = (images && images.length ? images : [image]).filter(Boolean).slice(0, 3);
  if (!process.env.LLM_API_KEY) return { error: "no_key" };
  const { pittaEnabled, setSetting } = require("./pitta-agent.js");
  if (!(await pittaEnabled())) return { error: "ai_off" };
  if (!/^image\/(png|jpeg|webp|gif)$/.test(mediaType || "")) return { error: "formato" };
  const shot = await readShot(images, mediaType);
  if (!shot.json) return { error: shot.error || "no_leido" };
  const r = shot.json;
  if (!r.is_business || !(r.business_name || r.person_name)) return { ok: false, read: r, error: "no_es_negocio" };

  // Correo: visible en la captura (fuente = la captura) o publicado en su web.
  let mail = { email: "", tried: [] };
  const vis = S(r.email_visible, 200).toLowerCase();
  if (VALID_EMAIL.test(vis) && !JUNK.test(vis)) mail = { email: vis, source: "visible en la captura" };
  else if (r.website) mail = await findPublicEmail(r.website);

  const name = S(r.person_name || r.business_name, 100);
  const company = S(r.business_name, 200);
  const instagram = S(r.instagram, 60);
  const social = [instagram && `instagram: ${instagram}`, r.website && `web: ${S(r.website, 200)}`].filter(Boolean).join(" · ");
  const existing = await findExisting({ email: mail.email, instagram, name: company });
  let lead = existing, created = false;
  if (!lead) {
    const row = {
      name, email: mail.email || "", phone: S(r.phone, 40), company, service: S(r.what_they_sell, 120),
      message: "", source_page: "screenshot", source_demo: "pitta-prospect", status: "new", priority: "cold",
      country: r.country === "ca" ? "ca" : r.country === "ec" ? "ec" : null, social,
      ip_address: "0.0.0.0", user_agent: "PITTA captura"
    };
    let ins = await sb("leads", { method: "POST", prefer: "return=representation", body: row }).catch((e) => ({ error: e }));
    if (ins && ins.error) { const core = { ...row }; delete core.social; delete core.country; ins = await sb("leads", { method: "POST", prefer: "return=representation", body: core }); }
    lead = Array.isArray(ins) ? ins[0] : ins; created = true;
    const src = mail.email ? `Correo: ${mail.email} (fuente: ${mail.source})` : `Sin correo público${mail.tried && mail.tried.length ? ` (revisé ${mail.tried.length} páginas de su web)` : ""}. Contactar por ${instagram ? "Instagram " + instagram : r.phone ? "WhatsApp " + S(r.phone, 40) : "su red social"}.`;
    await sb("lead_notes", { method: "POST", prefer: "return=minimal", body: { lead_id: lead.id, author: "PITTA", content: `Prospecto creado desde una captura.\n${[r.industry, r.city].filter(Boolean).join(" · ")}\n${src}${r.gaps && r.gaps.length ? `\nLo que les cuesta clientes:\n${r.gaps.slice(0, 4).map((g) => "• " + S(g, 200)).join("\n")}` : r.observation ? `\nObservación: ${S(r.observation, 300)}` : ""}${r.cost_of_staying_same ? `\nSi no cambia: ${S(r.cost_of_staying_same, 300)}` : ""}${r.pitch_angle ? `\nQué ofrecerle: ${S(r.pitch_angle, 300)}` : ""}${r.notes ? `\nVisible: ${S(r.notes, 300)}` : ""}` } }).catch(() => {});
    await setSetting("pitta:mem:" + lead.id, {
      wants: "", worries: "", cost_of_staying_same: S(r.cost_of_staying_same, 300), objections: [], pending: "first contact (we found them; they did not contact us)",
      next_step: { what: "", date: "" }, facts: [r.observation, ...(r.gaps || []).slice(0, 4), r.web_presence === "link_page" && `No own website: only a link page${r.link_page_service ? " (" + r.link_page_service + ")" : ""}`, r.pitch_angle && "Offer angle: " + r.pitch_angle, r.what_they_sell && "Sells: " + r.what_they_sell, r.city && "City: " + r.city, mail.email && `Email source: ${mail.source}`].filter(Boolean).map((x) => S(x, 200)),
      language: r.language || "", address: "", budget: "", decision_maker: "", temperature: "cold", updated: new Date().toISOString()
    }).catch(() => {});
  }

  // 4. Primer mensaje (nunca se envía solo)
  const channel = mail.email ? "email" : "instagram";
  const draft = await brain.writeMessage({ lead: { ...lead, social }, purpose: "cold", channel, lang: r.language, reasons: [r.observation, ...(r.gaps || []).slice(0, 3), r.cost_of_staying_same && "Cost of staying the same: " + r.cost_of_staying_same, r.pitch_angle && "What we would offer (say it in ONE concrete sentence, no price): " + r.pitch_angle].filter(Boolean) }).catch(() => null);
  // Versión para Instagram (se copia y se manda a mano; Meta no permite DMs en frío por API).
  const igDraft = channel === "email" && instagram ? await brain.writeMessage({ lead: { ...lead, social }, purpose: "cold", channel: "instagram", lang: r.language, reasons: [r.observation, ...(r.gaps || []).slice(0, 2), r.pitch_angle && "What we would offer (one concrete line, no price): " + r.pitch_angle].filter(Boolean) }).catch(() => null) : null;
  let pendingId = null;
  if (draft && !draft.error && !draft.skip && draft.lint && draft.lint.ok && mail.email && !existing) {
    pendingId = require("crypto").randomBytes(6).toString("hex");
    await setSetting("pitta:pending:" + pendingId, { type: "first", lead_id: lead.id, n: 0, to: mail.email, name: lead.name, subject: draft.subject, body: draft.body, why: draft.why || "primer contacto desde captura", created: new Date().toISOString() });
  }
  return { ok: true, created, lead: { id: lead.id, name: lead.name, company: lead.company, email: lead.email || mail.email }, read: r, email: mail, channel, draft: draft && !draft.error ? { subject: draft.subject, body: draft.body, why: draft.why, skip: draft.skip, skip_reason: draft.skip_reason, lint: draft.lint } : null, instagram_dm: channel === "instagram" ? (draft && !draft.error && !draft.skip ? draft.body : "") : (igDraft && !igDraft.error && !igDraft.skip ? igDraft.body : ""), pendingId };
}

module.exports = { fromScreenshot, findPublicEmail, emailsIn, readShot, READ_SCHEMA };
