// lib/closer-guard.js
// ============================================================
// El guardián de todo lo que PITTA envía a un cliente. Las reglas viven aquí,
// en código, no en el prompt:
//  · Todo correo sale desde el Gmail conectado de Juan (mismo hilo).
//  · Justo antes de enviar se vuelve a comprobar: baja, pausa, respuesta del
//    cliente y que ese toque no se haya enviado ya. Si no se puede comprobar,
//    NO se envía y se avisa a Juan.
//  · Una respuesta real cancela todos los follow ups de esa persona; pedir que
//    no le escriban la bloquea para siempre. Automáticos, rebotes y "fuera de
//    oficina" no cuentan como respuesta.
//  · Máximo 4 follow ups, cada vez más espaciados, y SOLO si ya hubo un primer
//    correo real y el cliente nunca respondió.
//  · Enlace de baja de un clic en cada correo + cabeceras List-Unsubscribe.
//  · Registro de qué se envió, cuándo y por qué.
// Estado en crm_settings (sin tablas nuevas):
//   autopilot            { enabled, approve }      pausa total / modo aprobar
//   pitta:suppress       { list: { email: {at,how,lead} } }
//   pitta:seq:<leadId>   { anchorAt, thread, msgid, subject, touches[], stopped }
//   pitta:sendlog        { items: [...] }  (últimos 400)
// ============================================================
const crypto = require("crypto");
const { sb, addNote, telegram, crmLink } = require("./lead-core.js");

const FU_DAYS = [3, 7, 14, 30];        // días desde el primer correo; máx. 4 toques
const DAY = 86400000;
const SITE = () => process.env.PUBLIC_BASE_URL || "https://www.pittahaya.com";
const SENDER_LINE = "Pittahaya · Vancouver, BC V5X 0H3, Canada · pittahaya.com";

// ── Ajustes ──────────────────────────────────────────────────
async function getSetting(key, fallback) {
  const r = await sb(`crm_settings?key=eq.${encodeURIComponent(key)}&select=value`);
  return (r && r[0] && r[0].value) ?? fallback;
}
async function setSetting(key, value) {
  await sb("crm_settings?on_conflict=key", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { key, value, updated_at: new Date().toISOString() } });
}
async function delSetting(key) { await sb(`crm_settings?key=eq.${encodeURIComponent(key)}`, { method: "DELETE", prefer: "return=minimal" }); }

async function autopilot() {
  const v = await getSetting("autopilot", {}).catch(() => null);
  if (v === null) return { enabled: false, approve: true, unknown: true }; // si no se puede leer, no enviar
  return { enabled: v.enabled !== false, approve: v.approve !== false };
}

// ── Lista de bajas (para siempre) ────────────────────────────
const normEmail = (e) => String(e || "").trim().toLowerCase();
async function isSuppressed(email) {
  const s = await getSetting("pitta:suppress", { list: {} });
  return !!(s.list || {})[normEmail(email)];
}
async function suppress(email, how, leadId) {
  const e = normEmail(email); if (!e) return;
  const s = await getSetting("pitta:suppress", { list: {} });
  s.list = s.list || {};
  if (!s.list[e]) s.list[e] = { at: new Date().toISOString(), how, lead: leadId || null };
  await setSetting("pitta:suppress", s);
  const leads = await sb(`leads?email=ilike.${encodeURIComponent(e)}&select=id`).catch(() => []);
  for (const l of leads || []) {
    await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: { autofollow: false } }).catch(() => {});
    await stopSeq(l.id, "baja: " + how);
    await addNote(l.id, `⛔ Se dio de baja (${how}). PITTA no volverá a escribirle.`, "PITTA").catch(() => {});
  }
  await log({ kind: "baja", to: e, why: how, lead: leadId || (leads && leads[0] && leads[0].id) || null, result: "bloqueado" });
}

// ── Enlace de baja firmado ───────────────────────────────────
const unsubSecret = () => process.env.UNSUB_SECRET || process.env.GMAIL_STATE_SECRET || process.env.SUPABASE_SERVICE_KEY || "x";
const unsubSig = (e) => crypto.createHmac("sha256", unsubSecret()).update("unsub:" + normEmail(e)).digest("hex").slice(0, 32);
function unsubUrl(email) {
  return `${SITE()}/api/crm?action=unsub&e=${Buffer.from(normEmail(email)).toString("base64url")}&t=${unsubSig(email)}`;
}
function checkUnsub(eParam, t) {
  let email = ""; try { email = Buffer.from(String(eParam || ""), "base64url").toString(); } catch { return null; }
  const want = unsubSig(email);
  if (!email || !t || String(t).length !== want.length) return null;
  return crypto.timingSafeEqual(Buffer.from(String(t)), Buffer.from(want)) ? normEmail(email) : null;
}

// ── Secuencia por cliente ────────────────────────────────────
const seqKey = (id) => "pitta:seq:" + id;
async function getSeq(id) { return getSetting(seqKey(id), null); }
async function stopSeq(id, why) {
  const s = await getSeq(id).catch(() => null); if (!s || s.stopped) return;
  s.stopped = { why, at: new Date().toISOString() };
  await setSetting(seqKey(id), s);
  // Los follow ups que esperaban aprobación ya no tienen sentido.
  const pend = await sb(`crm_settings?key=like.${encodeURIComponent("pitta:pending:%")}&select=key,value`).catch(() => []);
  for (const p of pend || []) if (p.value && p.value.type === "followup" && p.value.lead_id === id) await delSetting(p.key).catch(() => {});
}

// ── Registro ─────────────────────────────────────────────────
async function log(entry) {
  try {
    const l = await getSetting("pitta:sendlog", { items: [] });
    l.items = [{ at: new Date().toISOString(), ...entry }].concat(l.items || []).slice(0, 400);
    await setSetting("pitta:sendlog", l);
  } catch (e) { console.error("sendlog", e.message); }
}

// ── Gmail (REST directo con el token guardado) ───────────────
async function gmailToken() {
  const { createClient } = require("@supabase/supabase-js");
  const url = String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/(?:rest|auth)\/v1$/, "");
  const client = createClient(url, process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY);
  return require("./gmail.js").accessToken(client);
}
const gm = (tok, path, init) => fetch("https://gmail.googleapis.com/gmail/v1/users/me/" + path, { ...(init || {}), headers: { Authorization: "Bearer " + tok, "Content-Type": "application/json" } })
  .then(async (r) => { if (!r.ok) throw new Error("gmail " + r.status); return r.json(); });
const H = (m, n) => ((m.payload && m.payload.headers) || []).find((h) => h.name.toLowerCase() === n)?.value || "";

// Clasifica un correo entrante: real | auto | ooo | bounce, y si pide la baja.
const OOO = /(out of (the )?office|fuera de (la )?oficina|automatic reply|auto(matic)?[- ]?reply|respuesta autom[aá]tica|estoy de vacaciones|on vacation|away from (the )?office|ausente|no estar[eé] disponible)/i;
const OPTOUT = /(\bbaja\b|\bstop\b|unsubscribe|desuscrib|no me (escrib|contact|mand|envi)|no (nos|me) vuelva|deja de escrib|remove me|take me off|stop (emailing|contacting|writing)|do not (email|contact)|don'?t (email|contact)|no quiero recibir|elimin(a|en)me|sacar? de (la|su|tu) lista)/i;
function classifyIncoming(m) {
  const from = H(m, "from").toLowerCase(), subj = H(m, "subject"), text = subj + " " + (m.snippet || "");
  if (/mailer-daemon|postmaster/.test(from) || H(m, "x-failed-recipients") || /(undeliverable|delivery status notification|no se pudo entregar|mail delivery failed|returned mail)/i.test(subj)) return { kind: "bounce" };
  const auto = /auto-(replied|generated)/i.test(H(m, "auto-submitted")) || !!H(m, "x-autoreply") || !!H(m, "x-autorespond") || /^(auto_reply|bulk|junk)$/i.test(H(m, "precedence"));
  if (OOO.test(text)) return { kind: "ooo" };
  if (auto) return { kind: "auto" };
  return { kind: "real", optout: OPTOUT.test(text) };
}

// ¿Respondió desde `sinceIso`? Devuelve { ok:false } si no se puede comprobar.
async function checkReplies(email, sinceIso, at) {
  try {
    at = at || await gmailToken();
    if (!at) return { ok: false, why: "Gmail no está conectado" };
    const after = Math.floor(new Date(sinceIso).getTime() / 1000) - 60;
    const qs = [`from:${normEmail(email)} after:${after}`, `from:(mailer-daemon OR postmaster) "${normEmail(email)}" after:${after}`];
    const found = [];
    for (const q of qs) {
      const list = await gm(at.token, "messages?maxResults=15&q=" + encodeURIComponent(q + " in:anywhere"));
      for (const x of list.messages || []) {
        const m = await gm(at.token, `messages/${x.id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Auto-Submitted&metadataHeaders=X-Autoreply&metadataHeaders=X-Autorespond&metadataHeaders=Precedence&metadataHeaders=X-Failed-Recipients`);
        found.push({ id: m.id, at: new Date(Number(m.internalDate)).toISOString(), snippet: m.snippet || "", ...classifyIncoming(m) });
      }
    }
    const real = found.filter((f) => f.kind === "real");
    return { ok: true, real, bounce: found.find((f) => f.kind === "bounce") || null, ooo: found.find((f) => f.kind === "ooo") || null, optout: real.some((f) => f.optout), all: found };
  } catch (e) { return { ok: false, why: "No pude leer Gmail (" + String(e.message || e).slice(0, 60) + ")" }; }
}

// ── Construir y enviar ───────────────────────────────────────
const escH = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const b64h = (s) => /[^\x20-\x7e]/.test(s) ? `=?UTF-8?B?${Buffer.from(s).toString("base64")}?=` : s;
function buildMime({ from, to, subject, body, en, inReplyTo, references, sig }) {
  const url = unsubUrl(to);
  const foot = en ? `If you'd rather I not write again, unsubscribe here: ${url}` : `Si prefieres que no te vuelva a escribir, date de baja aquí: ${url}`;
  const { sigText } = require("./gmail.js");
  const text = `${body}${sig ? "\n\n" + sigText(sig) : ""}\n\n--\n${foot}\n${SENDER_LINE}`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px">${escH(body).replace(/\n/g, "<br>")}</div>` +
    (sig ? `<br><div class="gmail_signature">${sig}</div>` : "") +
    `<p style="margin-top:28px;font-family:Arial,sans-serif;font-size:11.5px;color:#9a9a9a">${en ? "If you'd rather I not write again," : "Si prefieres que no te vuelva a escribir,"} <a href="${url}" style="color:#9a9a9a">${en ? "unsubscribe" : "date de baja aquí"}</a>.<br>${SENDER_LINE}</p>`;
  const bd = "pz" + crypto.randomBytes(8).toString("hex");
  const head = [from ? `From: ${from}` : "", `To: ${to}`, `Subject: ${b64h(subject)}`, "MIME-Version: 1.0",
    `List-Unsubscribe: <${url}>`, "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
    inReplyTo ? `In-Reply-To: ${inReplyTo}` : "", references ? `References: ${references}` : "",
    `Content-Type: multipart/alternative; boundary="${bd}"`].filter(Boolean);
  const part = (type, data) => [`--${bd}`, `Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64", "", Buffer.from(data).toString("base64")];
  const lines = head.concat([""], part("text/plain", text), part("text/html", html), [`--${bd}--`, ""]);
  return { raw: Buffer.from(lines.join("\r\n")).toString("base64url"), text };
}

// Modo prueba: mientras PITTA_TEST_TO exista, TODO correo va a esa dirección
// (el destinatario real queda en el asunto). Así se prueba sin tocar clientes.
function testRedirect(to, subject) {
  const t = normEmail(process.env.PITTA_TEST_TO);
  return t ? { to: t, subject: `[PRUEBA → ${to}] ${subject}` } : { to, subject };
}

/**
 * Envía un correo a un cliente pasando por TODAS las reglas.
 * kind: 'first' | 'reply' | 'followup'. n = número de follow up (1..4).
 * Devuelve { ok, sent, blocked?, why }.
 */
async function sendToLead(lead, { subject, body, kind = "first", n = 0, why = "" }) {
  const email = normEmail(lead && lead.email);
  const fail = async (blocked, reason, notify) => {
    await log({ kind, n, lead: lead && lead.id, name: lead && lead.name, to: email, subject, why, result: (blocked ? "bloqueado: " : "error: ") + reason });
    if (notify) await telegram(`⚠️ PITTA no envió a ${lead && lead.name}: ${reason}. ${crmLink(lead && lead.id)}`);
    return { ok: false, sent: false, blocked, why: reason };
  };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return fail(true, "no tiene correo válido");
  if (await isSuppressed(email).catch(() => true)) return fail(true, "se dio de baja");

  const seq = (await getSeq(lead.id).catch(() => undefined));
  if (seq === undefined) return fail(true, "no pude leer su historial", true);

  if (kind === "followup") {
    const ap = await autopilot();
    if (!ap.enabled) return fail(true, ap.unknown ? "no pude leer el interruptor" : "follow ups en pausa", ap.unknown);
    if (!seq || !seq.anchorAt) return fail(true, "todavía no hubo un primer correo");
    if (seq.stopped) return fail(true, "secuencia detenida (" + seq.stopped.why + ")");
    if ((seq.touches || []).some((t) => t.n === n && t.status !== "failed")) return fail(true, `el follow up ${n} ya se envió`);
    if (["won", "lost"].includes(lead.status) || lead.autofollow === false) return fail(true, "cliente ganado, perdido o pausado");
  }

  const at = await gmailToken().catch(() => null);
  if (!at) return fail(false, "Gmail no está conectado", true);

  // Comprobación final de respuesta (justo antes de enviar).
  if (kind === "followup") {
    const r = await checkReplies(email, seq.anchorAt, at);
    if (!r.ok) return fail(false, r.why, true);
    if (r.optout) { await suppress(email, "lo pidió por correo", lead.id); return fail(true, "pidió que no le escriban"); }
    if (r.bounce) { await stopSeq(lead.id, "rebote"); return fail(true, "el correo rebotó", true); }
    if (r.real.length) { await stopSeq(lead.id, "respondió"); return fail(true, "ya respondió"); }
  }

  // Candado anti doble envío (dos corridas a la vez).
  const lockKey = `pitta:lock:${lead.id}:${kind}:${n}`;
  const lock = await getSetting(lockKey, null).catch(() => null);
  if (lock && Date.now() - new Date(lock.at).getTime() < 10 * 60000) return fail(true, "otro envío igual está en curso");
  await setSetting(lockKey, { at: new Date().toISOString() });

  const en = /\/en\//.test(lead.source_page || "") || lead.country === "ca" && !/[áéíóúñ¿¡]/i.test(body);
  const thread = seq && seq.thread, ref = seq && seq.msgid;
  const base = thread && seq.subject ? (/^re:/i.test(seq.subject) ? seq.subject : "Re: " + seq.subject) : subject;
  const dest = testRedirect(email, base), subj = base;
  try {
    const sig = await require("./gmail.js").signature(at.token).catch(() => "");
    const mime = buildMime({ to: dest.to, subject: dest.subject, body, en, inReplyTo: ref, references: ref, sig });
    const sent = await gm(at.token, "messages/send", { method: "POST", body: JSON.stringify({ raw: mime.raw, ...(thread ? { threadId: thread } : {}) }) });
    const meta = await gm(at.token, `messages/${sent.id}?format=metadata&metadataHeaders=Message-ID`).catch(() => null);
    const s = seq || {};
    if (!s.anchorAt) Object.assign(s, { anchorAt: new Date().toISOString(), thread: sent.threadId, msgid: meta ? H(meta, "message-id") : null, subject });
    s.touches = (s.touches || []).concat([{ kind, n, at: new Date().toISOString(), gmail: sent.id, subject: subj, status: "sent", body: String(body).slice(0, 1500) }]);
    await setSetting(seqKey(lead.id), s);
    await addNote(lead.id, `✉️ ${kind === "followup" ? `Follow up ${n}` : "Correo"} enviado desde Gmail${why ? ` — ${why}` : ""}\nAsunto: ${subj}\n\n${body}`, "PITTA").catch(() => {});
    await sb(`leads?id=eq.${lead.id}`, { method: "PATCH", prefer: "return=minimal", body: { last_followup_at: new Date().toISOString(), ...(kind === "followup" ? { followups_sent: n } : {}) } }).catch(() => {});
    await log({ kind, n, lead: lead.id, name: lead.name, to: email, sent_to: dest.to, subject: subj, why, result: "enviado", gmail: sent.id });
    await require("./closer-brain.js").updateMemory({ ...lead }, { type: "sent", channel: "email", text: subj + "\n" + body }).catch(() => {});
    return { ok: true, sent: true };
  } catch (e) {
    return fail(false, "Gmail rechazó el envío (" + String(e.message || e).slice(0, 60) + ")", true);
  } finally { await delSetting(lockKey).catch(() => {}); }
}

// ── Contenido de los follow ups ──────────────────────────────
// Respaldo cuando la AI está apagada o Claude falla: el cerebro del closer
// (lib/closer-brain.js) escribe la versión con la memoria del cliente. Estas
// plantillas también pasan el control de reglas.
function followupText(lead, n) {
  const en = /\/en\//.test(lead.source_page || "");
  const name = String(lead.name || "").trim().split(/\s+/)[0] || "";
  const what = lead.service || (en ? "your project" : "tu proyecto");
  const es = [
    `Hola ${name}, me quedé pensando en ${what}. ¿Qué es lo que más te urge resolver: conseguir más clientes o atender mejor a los que ya te escriben?\n\nJuanfer · Pittahaya`,
    `Hola ${name}, una idea concreta: muchos negocios pierden clientes en las horas en que nadie contesta. Una recepcionista AI responde y agenda a cualquier hora. ¿Te pasa eso a ti?\n\nJuanfer · Pittahaya`,
    `Hola ${name}, si te sirve, te muestro en 15 minutos cómo quedaría ${what} para tu negocio, sin compromiso. ¿Te queda mejor esta semana o la próxima?\n\nJuanfer · Pittahaya`,
    `Hola ${name}, no te escribo más para no llenarte la bandeja. Si en algún momento quieres retomar ${what}, respóndeme este correo y lo vemos.\n\nJuanfer · Pittahaya`
  ];
  const enT = [
    `Hi ${name}, I kept thinking about ${what}. What matters most right now: getting more clients, or handling the ones who already reach out?\n\nJuanfer · Pittahaya`,
    `Hi ${name}, one concrete idea: many businesses lose clients in the hours nobody answers. An AI receptionist replies and books at any hour. Does that happen to you?\n\nJuanfer · Pittahaya`,
    `Hi ${name}, if it helps, I can show you in 15 minutes how ${what} would look for your business, no strings attached. Does this week or next work better?\n\nJuanfer · Pittahaya`,
    `Hi ${name}, I'll stop here so I don't crowd your inbox. If you ever want to pick ${what} back up, just reply to this email.\n\nJuanfer · Pittahaya`
  ];
  return (en ? enT : es)[n - 1] || null;
}

// ── Aprender de Juan: cada corrección queda guardada (original vs. final) ──
async function learn(leadId, { original, final, subject }) {
  if (!original || !final || original.trim() === final.trim()) return;
  const e = await getSetting("pitta:edits", { items: [] });
  e.items = [{ at: new Date().toISOString(), lead: leadId, subject, original: String(original).slice(0, 3000), final: String(final).slice(0, 3000) }].concat(e.items || []).slice(0, 80);
  await setSetting("pitta:edits", e);
}

// ── Resultados: qué mensaje trajo respuesta, reunión o venta ──
// pitta:outcomes { items: [{ at, lead, name, outcome, kind, n, subject, body, days }] }
// Se liga al último correo que PITTA/Juan envió antes del resultado (máx. 30 días).
const OUTCOMES = ["reply", "meeting", "qualified", "proposal_sent", "won", "lost"];
async function recordOutcome(leadId, outcome, name = "") {
  if (!leadId || !OUTCOMES.includes(outcome)) return null;
  if (!name) name = ((await sb(`leads?id=eq.${encodeURIComponent(leadId)}&select=name`).catch(() => []))[0] || {}).name || "";
  const seq = await getSeq(leadId).catch(() => null);
  const now = Date.now();
  const last = ((seq && seq.touches) || []).filter((t) => t.status === "sent" && now - new Date(t.at) < 30 * DAY).slice(-1)[0];
  const o = await getSetting("pitta:outcomes", { items: [] });
  if ((o.items || []).some((x) => x.lead === leadId && x.outcome === outcome)) return null; // una vez por cliente y resultado
  const item = { at: new Date().toISOString(), lead: leadId, name, outcome, kind: last ? last.kind : null, n: last ? last.n : null, subject: last ? last.subject : "", body: last ? last.body || "" : "", days: last ? Math.round((now - new Date(last.at)) / DAY) : null };
  o.items = [item].concat(o.items || []).slice(0, 300);
  await setSetting("pitta:outcomes", o);
  return item;
}
/** Tasa de respuesta por toque, para Automático. */
async function outcomeStats() {
  const [o, logs] = await Promise.all([getSetting("pitta:outcomes", { items: [] }), getSetting("pitta:sendlog", { items: [] })]);
  const sent = (logs.items || []).filter((x) => x.result === "enviado");
  const key = (x) => (x.kind === "followup" ? "followup " + x.n : x.kind || "first");
  const by = {};
  for (const s of sent) { const k = key(s); (by[k] = by[k] || { sent: 0, reply: 0, meeting: 0, won: 0 }).sent++; }
  for (const x of o.items || []) { if (!x.kind) continue; const k = key(x); by[k] = by[k] || { sent: 0, reply: 0, meeting: 0, won: 0 }; if (by[k][x.outcome] !== undefined) by[k][x.outcome]++; }
  const tot = (f) => (o.items || []).filter((x) => x.outcome === f).length;
  return { by, totals: { sent: sent.length, reply: tot("reply"), meeting: tot("meeting"), won: tot("won"), lost: tot("lost") }, recent: (o.items || []).slice(0, 10).map(({ body, ...x }) => x) };
}

// Cuando la bandeja encuentra un correo de un cliente: cancela pendientes o lo da de baja.
async function onIncoming(lead, m) {
  const c = classifyIncoming(m);
  if (c.kind === "bounce") return stopSeq(lead.id, "rebote");
  if (c.kind !== "real") return;
  if (c.optout) return suppress(lead.email, "lo pidió por correo", lead.id);
  const s = await getSeq(lead.id).catch(() => null);
  if (s && !s.stopped) { await stopSeq(lead.id, "respondió"); await addNote(lead.id, "🛑 Respondió: PITTA canceló los follow ups pendientes.", "PITTA").catch(() => {}); }
  await cancelPending(lead.id, "respondió");
  await recordOutcome(lead.id, "reply", lead.name).catch(() => {});
  const full = (await sb(`leads?id=eq.${lead.id}&select=id,name,company,status,message,created_at`).catch(() => []))[0];
  if (full) await require("./closer-brain.js").updateMemory(full, { type: "reply", channel: "email", text: H(m, "subject") + "\n" + (m.snippet || "") }).catch(() => {});
}

// Un cliente respondió: ningún borrador viejo para él debe salir.
async function cancelPending(leadId, why) {
  const pend = await sb(`crm_settings?key=like.${encodeURIComponent("pitta:pending:%")}&select=key,value`).catch(() => []);
  for (const p of pend || []) if (p.value && p.value.lead_id === leadId && p.value.type === "followup") {
    await delSetting(p.key).catch(() => {});
    await log({ kind: "followup", n: p.value.n || 0, lead: leadId, name: p.value.name, to: p.value.to, subject: p.value.subject, result: "cancelado: " + why });
  }
}

// ── Motor diario ─────────────────────────────────────────────
async function runFollowups({ dryRun = false } = {}) {
  const ap = await autopilot();
  if (!ap.enabled) return { ok: true, enabled: false, results: [] };
  const seqs = await sb(`crm_settings?key=like.${encodeURIComponent("pitta:seq:%")}&select=key,value`).catch(() => null);
  if (!seqs) return { ok: false, error: "no pude leer las secuencias" };
  const results = [];
  for (const row of seqs) {
    const s = row.value || {}, id = row.key.slice("pitta:seq:".length);
    if (s.stopped || !s.anchorAt) continue;
    const done = (s.touches || []).filter((t) => t.kind === "followup" && t.status === "sent").length;
    const n = done + 1;
    if (n > FU_DAYS.length) { await stopSeq(id, "completó los 4 follow ups"); continue; }
    if (Date.now() < new Date(s.anchorAt).getTime() + FU_DAYS[n - 1] * DAY) continue;
    const lead = (await sb(`leads?id=eq.${id}&select=id,name,email,status,autofollow,source_page,country,service`).catch(() => []))[0];
    if (!lead) continue;
    // Revisión previa (barata) para no proponer follow ups a quien ya respondió.
    const r = await checkReplies(lead.email, s.anchorAt);
    if (!r.ok) { results.push({ lead: lead.name, n, result: "sin comprobar: " + r.why }); await log({ kind: "followup", n, lead: id, name: lead.name, to: lead.email, result: "bloqueado: " + r.why }); continue; }
    if (r.optout) { await suppress(lead.email, "lo pidió por correo", id); results.push({ lead: lead.name, n, result: "baja" }); continue; }
    if (r.bounce) { await stopSeq(id, "rebote"); results.push({ lead: lead.name, n, result: "rebote" }); continue; }
    if (r.real.length) { await stopSeq(id, "respondió"); await addNote(id, "🛑 Respondió: PITTA canceló los follow ups pendientes.", "PITTA").catch(() => {}); results.push({ lead: lead.name, n, result: "respondió → cancelado" }); continue; }
    const subject = s.subject || "Pittahaya";
    let why = `sin respuesta ${Math.floor((Date.now() - new Date(s.anchorAt)) / DAY)} días desde el primer correo`;
    // El cerebro escribe el follow up con la memoria del cliente; si la AI está
    // apagada o falla, se usa la plantilla (que ya cumple las reglas).
    let body = followupText(lead, n), ai = null;
    if (!dryRun) ai = await require("./closer-brain.js").writeMessage({ lead, purpose: "followup", channel: "email", n }).catch(() => null);
    if (ai && ai.skip) { await log({ kind: "followup", n, lead: id, name: lead.name, to: lead.email, result: "PITTA no lo propuso: " + (ai.skip_reason || "nada útil que añadir") }); results.push({ lead: lead.name, n, result: "omitido: " + ai.skip_reason }); continue; }
    if (ai && ai.body && ai.lint && ai.lint.ok) { body = ai.body; if (ai.why) why += " · " + ai.why; }
    if (dryRun) { results.push({ lead: lead.name, n, result: "tocaría", body }); continue; }
    if (ap.approve) {
      const pend = await sb(`crm_settings?key=like.${encodeURIComponent("pitta:pending:%")}&select=value`).catch(() => []);
      if ((pend || []).some((p) => p.value && p.value.type === "followup" && p.value.lead_id === id && p.value.n === n)) continue;
      const pid = crypto.randomBytes(6).toString("hex");
      await setSetting("pitta:pending:" + pid, { type: "followup", lead_id: id, n, to: lead.email, name: lead.name, subject, body, why, created: new Date().toISOString() });
      await log({ kind: "followup", n, lead: id, name: lead.name, to: lead.email, subject, why, result: "esperando tu aprobación" });
      await telegram(`🕊 Follow up ${n} de ${lead.name} listo para aprobar (${why}).\n\n${body}\n\n${crmLink(id)}`);
      results.push({ lead: lead.name, n, result: "por aprobar" });
    } else {
      const out = await sendToLead(lead, { subject, body, kind: "followup", n, why });
      results.push({ lead: lead.name, n, result: out.sent ? "enviado" : out.why });
    }
  }
  return { ok: true, enabled: true, approve: ap.approve, results };
}

module.exports = { recordOutcome, outcomeStats, cancelPending, learn, onIncoming, FU_DAYS, autopilot, isSuppressed, suppress, unsubUrl, checkUnsub, getSeq, stopSeq, log, checkReplies, classifyIncoming, sendToLead, followupText, runFollowups, getSetting, setSetting, delSetting };
