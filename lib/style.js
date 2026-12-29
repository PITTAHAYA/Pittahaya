// lib/style.js
// ============================================================
// TU ESTILO — muestras reales de cómo escribe Juanfer, sacadas de su Gmail
// enviado. PITTA sólo propone candidatos; el cerebro del closer usa ÚNICAMENTE
// los que Juan aprueba (crm_settings 'pitta:style' { candidates, approved }).
// No gasta IA. Lectura con el permiso gmail.readonly que ya existe.
// ============================================================
const g = require("./closer-guard.js");

const KEY = "pitta:style";
const words = (t) => (String(t).match(/[\p{L}\p{N}']+/gu) || []).length;
const hdr = (m, n) => ((m.payload && m.payload.headers) || []).find((h) => h.name.toLowerCase() === n)?.value || "";
const b64 = (s) => Buffer.from(String(s || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

function plainText(part) {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body && part.body.data) return b64(part.body.data);
  for (const p of part.parts || []) { const t = plainText(p); if (t) return t; }
  return "";
}
/** Quita la parte citada, firmas automáticas y espacios de más. */
function clean(text) {
  const out = [];
  for (const line of String(text).replace(/\r/g, "").split("\n")) {
    if (/^>/.test(line)) break;
    if (/^(On .+ wrote:|El .+ escribi[oó]:|-----Original Message-----|De: .+|From: .+|Enviado desde mi |Sent from my )/i.test(line.trim())) break;
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
/** ¿Sirve como muestra de estilo? Correos reales a clientes, cortos, escritos por él. */
function usable(m, body, selfEmail) {
  const to = hdr(m, "to").toLowerCase(), subj = hdr(m, "subject");
  if (!body || words(body) < 20 || words(body) > 260) return false;
  if (selfEmail && to.includes(selfEmail)) return false;                    // a sí mismo
  if (/darse de baja|unsubscribe|\[PRUEBA/i.test(body + subj)) return false; // enviados por PITTA o pruebas
  if (/(invoice|factura n|receipt|recibo|calendar|invitaci[oó]n:|accepted:|aceptado:)/i.test(subj)) return false;
  if (/noreply|no-reply|notifications?@|support@|billing@/.test(to)) return false;
  return true;
}

async function get() { return g.getSetting(KEY, { candidates: [], approved: [], rejected: [] }); }

/** Busca hasta `max` candidatos nuevos en Enviados (último año). */
async function refresh({ max = 12 } = {}) {
  const at = await gmailAccess();
  if (!at) return { error: "Gmail no está conectado" };
  const st = await get();
  const known = new Set([...st.candidates, ...st.approved].map((x) => x.id).concat(st.rejected || []));
  const list = await gm(at.token, `messages?q=${encodeURIComponent("in:sent newer_than:365d -in:chats")}&maxResults=60`).catch(() => null);
  if (!list) return { error: "No pude leer tu Gmail enviado" };
  const self = String(at.email || "").toLowerCase();
  const found = [];
  for (const { id } of list.messages || []) {
    if (found.length >= max) break;
    if (known.has(id)) continue;
    const m = await gm(at.token, `messages/${id}?format=full`).catch(() => null);
    if (!m) continue;
    const body = clean(plainText(m.payload));
    if (!usable(m, body, self)) continue;
    found.push({ id, to: hdr(m, "to").replace(/<[^>]+>/, "").trim().slice(0, 80), subject: hdr(m, "subject").slice(0, 160), date: new Date(Number(m.internalDate)).toISOString().slice(0, 10), body: body.slice(0, 1500) });
  }
  st.candidates = found.concat(st.candidates).slice(0, 30);
  await g.setSetting(KEY, st);
  return { ok: true, added: found.length, ...st };
}

/** approve | reject | remove (quitar un aprobado). */
async function decide(id, what) {
  const st = await get();
  const c = st.candidates.find((x) => x.id === id);
  st.candidates = st.candidates.filter((x) => x.id !== id);
  if (what === "approve" && c) st.approved = [{ ...c, approvedAt: new Date().toISOString() }].concat(st.approved).slice(0, 12);
  if (what === "reject") st.rejected = [id].concat(st.rejected || []).slice(0, 300);
  if (what === "remove") { st.approved = st.approved.filter((x) => x.id !== id); st.rejected = [id].concat(st.rejected || []).slice(0, 300); }
  await g.setSetting(KEY, st);
  return { ok: true, ...st };
}

// ── Gmail (mismo token que usa el guardián) ──────────────────
async function gmailAccess() {
  const { createClient } = require("@supabase/supabase-js");
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/(?:rest|auth)\/v1$/, "");
  const sbc = createClient(url, process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
  const gml = require("./gmail.js");
  const at = await gml.accessToken(sbc).catch(() => null); // { token, email }
  return at && at.token ? at : null;
}
const gm = (tok, path) => fetch("https://gmail.googleapis.com/gmail/v1/users/me/" + path, { headers: { Authorization: "Bearer " + tok } })
  .then(async (r) => { if (!r.ok) throw new Error("gmail " + r.status); return r.json(); });

module.exports = { get, refresh, decide, clean, usable, plainText };
