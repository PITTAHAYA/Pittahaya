// Entrada de leads para el agente de voz con IA (recepcionista).
// Servidor a servidor: el agente envía un POST con
//   Authorization: Bearer <VOICE_AGENT_SECRET>
// Guarda el lead en la misma tabla `leads` del CRM y envía los mismos correos
// que el formulario web. No usa Turnstile: la clave secreta reemplaza esa
// verificación, así que nunca debe exponerse en el navegador.
const { timingSafeEqual } = require("crypto");
const {
  cleanText, cleanMessage, isEmail, sendJson, getClientIp, parseBody,
  insertLead, sendAdminNotification, sendLeadConfirmation, responseHeaders, buildConsent, detectCountry
} = require("./submit-lead.js")._shared;

const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 30;
const hits = new Map();
const MAX_FAILS = 10;
const fails = new Map();

const tooMany = (map, key, max) => {
  const now = Date.now();
  const list = (map.get(key) || []).filter((t) => now - t < WINDOW_MS);
  list.push(now);
  map.set(key, list);
  return list.length > max;
};

// Limpia la clave: espacios, saltos de línea y comillas que se cuelan al pegarla.
const clean = (v) => String(v || "").trim().replace(/^["']|["']$/g, "").trim();

const secretOk = (req) => {
  const secret = clean(process.env.VOICE_AGENT_SECRET);
  if (secret.length < 24) return false; // sin clave fuerte configurada, se rechaza todo
  const h = req.headers || {};
  // Acepta "Authorization: Bearer <clave>", "Authorization: <clave>",
  // "X-API-Key: <clave>" o "X-Voice-Secret: <clave>".
  // Los espacios "raros" (espacio fino, invisible, no separable) llegan como
  // bytes no ASCII: se convierten en separador y se toma la última palabra.
  const lastToken = (v) => String(v || "").replace(/[^\x21-\x7E]+/g, " ").trim().split(" ").pop();
  const candidates = [
    lastToken(h.authorization),
    clean(h.authorization).replace(/^Bearer\s+/i, ""),
    clean(h["x-api-key"]),
    clean(h["x-voice-secret"])
  ];
  const b = Buffer.from(secret);
  return candidates.some((given) => {
    const a = Buffer.from(clean(given));
    return a.length === b.length && timingSafeEqual(a, b);
  });
};

const PRIORITIES = ["hot", "warm", "cold"];
const { norm } = require("../lib/voice-when.js");
const {
  sb, addNote, findLead, nameScore, crmLink, telegram, sendMail, scheduleMeeting
} = require("../lib/lead-core.js");

const isCancelIntent = (raw, body) => {
  const fields = [body.action, raw.name, body.call_reason, body.next_action, body.intent].map((v) => norm(v)).join(" ");
  if (/cancel|anular|reprogram|reschedul/.test(fields)) return true;
  const text = norm(`${body.summary || ""} ${body.message || ""}`);
  return /(cancel(ar|o|a|led|ation)|anular|reprogramar|reschedule)\b.*(reunion|cita|meeting|appointment|llamada)|(reunion|cita|meeting|appointment).*(cancel|anul)/.test(text)
    && !/(agend|book|schedul)(o|ar|ed)? (una|a) (nueva|new)/.test(text);
};

// ===== Cancelar (o reprogramar) =====
const handleCancel = async (res, body) => {
  const phone = cleanText(body.phone, 40);
  const email = cleanText(body.email, 200);
  const name = cleanText(body.name || body.caller_name, 100);
  if (!phone && !isEmail(email) && !name) return sendJson(res, 422, { ok: false, error: "phone_email_or_name_required" });

  const reason = cleanText(body.reason || body.cancel_reason, 300);
  const newTime = cleanText(body.new_time || body.reschedule_time || (/reprogram|reschedul/.test(norm(body.next_action)) ? body.preferred_time : ""), 120);

  const match = await findLead({ phone, email, name });
  let lead = match && match.lead;
  let created = false;
  if (!lead) {
    const saved = await insertLead({
      name: name || "Cliente (cancelación)", email: isEmail(email) ? email : "", phone: phone || null,
      company: cleanText(body.company, 200) || "—", service: "Llamada IA", plan: "Llamada IA",
      message: "Llamó para cancelar una reunión, pero no estaba registrado en el CRM.",
      source_page: "voice-agent (llamada IA)", source_demo: cleanText(body.call_id, 200) || null,
      status: "contacted", priority: "cold", ip_address: null, user_agent: "pittahaya-voice-agent",
      utm_source: "voice-agent", utm_medium: "phone", utm_campaign: null
    });
    lead = { id: saved && saved.id, name, email, phone, company: cleanText(body.company, 200) };
    created = true;
  }
  if (!lead || !lead.id) return sendJson(res, 500, { ok: false, error: "save_failed" });

  const tasks = await sb(`lead_tasks?select=id,title,completed,due_date&lead_id=eq.${encodeURIComponent(lead.id)}&completed=eq.false`);
  const meetings = (tasks || []).filter((t) => /reuni[oó]n|meeting|📅/i.test(t.title) && !/^❌/.test(t.title));
  const now = new Date().toISOString();
  for (const t of meetings) {
    await sb(`lead_tasks?id=eq.${encodeURIComponent(t.id)}`, {
      method: "PATCH", prefer: "return=minimal",
      body: { title: `❌ Cancelada — ${t.title.replace(/^📅\s*/, "")}`.slice(0, 300), completed: true, completed_at: now }
    });
  }
  const meetingLabel = meetings.map((t) => t.title.replace(/^📅\s*(Reuni[oó]n|Meeting)?:?\s*/i, "").replace(/\s*\(dijo:.*\)$/, "")).join(", ");

  let next = null;
  if (newTime) next = await scheduleMeeting(lead.id, newTime);
  else await sb(`leads?id=eq.${encodeURIComponent(lead.id)}`, { method: "PATCH", prefer: "return=minimal", body: { next_followup: null } }).catch(() => {});

  const note = [
    newTime ? "🔁 Reunión reprogramada por llamada (Recepcionista IA)" : "❌ Reunión cancelada por llamada (Recepcionista IA)",
    meetingLabel ? `Reunión: ${meetingLabel}` : "No tenía una reunión pendiente registrada.",
    reason && `Motivo: ${reason}`,
    next ? `Nueva fecha: ${next.label}` : "No pidió nueva fecha.",
    match && match.by === "phone" && match.nameMismatch && `⚠️ Llamó desde el número de ${lead.name} pero dijo llamarse ${name}.`,
    created && "El cliente no estaba en el CRM; se creó su ficha."
  ].filter(Boolean).join("\n");
  await addNote(lead.id, note);

  const title = newTime ? "🔁 Reunión reprogramada" : "❌ Reunión cancelada";
  const who = lead.name || name || phone;
  await Promise.allSettled([
    sendMail(`${title} — ${who}`, newTime ? "#1d4ed8" : "#b91c1c", `${title} por llamada`,
      [["Cliente", lead.name || name], ["Empresa", lead.company], ["Teléfono", lead.phone || phone], ["Correo", lead.email],
       ["Reunión", meetingLabel], ["Motivo", reason], ["Nueva fecha", next && next.label]], lead.id),
    telegram(`${title}\n👤 ${who}${lead.company && lead.company !== "—" ? " · " + lead.company : ""}\n📞 ${lead.phone || phone || "—"}` +
      `${meetingLabel ? `\n📅 Era: ${meetingLabel}` : ""}${reason ? `\n💬 Motivo: ${reason}` : ""}${next ? `\n🆕 Nueva: ${next.label}` : ""}\n\n${crmLink(lead.id)}`)
  ]);
  return sendJson(res, 200, { ok: true, id: lead.id, found: !created, matched_by: match ? match.by : null, cancelled: meetings.length, rescheduled: Boolean(next) });
};

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
  }

  const ip = getClientIp(req);
  if (tooMany(hits, ip, MAX_PER_WINDOW)) {
    return sendJson(res, 429, { ok: false, error: "rate_limited" });
  }
  if (!secretOk(req)) {
    if (tooMany(fails, ip, MAX_FAILS)) return sendJson(res, 429, { ok: false, error: "rate_limited" });
    return sendJson(res, 401, { ok: false, error: "unauthorized" });
  }

  let raw;
  try {
    raw = await parseBody(req);
  } catch {
    return sendJson(res, 400, { ok: false, error: "invalid_body" });
  }
  // Retell envía { name, args: {...}, call: {...} }; también aceptamos campos sueltos.
  raw = raw || {};
  const call = typeof raw.call === "object" && raw.call ? raw.call : {};
  const body = typeof raw.args === "object" && raw.args ? { ...raw.args } : { ...raw };
  if (!body.call_id) body.call_id = call.call_id;
  if (!body.phone) body.phone = call.from_number;
  if (!body.transcript && typeof call.transcript === "string") body.transcript = call.transcript;
  if (typeof body.privacy_consent === "string") body.privacy_consent = /^(true|yes|s[ií])$/i.test(body.privacy_consent);
  if (typeof body.send_confirmation === "string") body.send_confirmation = !/^(false|no)$/i.test(body.send_confirmation);
  try { body.action = body.action || new URL(req.url, "http://x").searchParams.get("action") || ""; } catch {}

  try {
    if (isCancelIntent(raw, body)) return await handleCancel(res, body);
  } catch (error) {
    console.error("Voice cancel failed", { code: error.message, details: error.details });
    return sendJson(res, 500, { ok: false, error: "cancel_failed" });
  }

  const name = cleanText(body.name || body.caller_name, 100);
  const phone = cleanText(body.phone, 40);
  const email = cleanText(body.email, 200);
  if (!name || (!phone && !isEmail(email))) {
    return sendJson(res, 422, { ok: false, error: "name_and_phone_or_email_required" });
  }

  const lang = String(body.language || "es").toLowerCase().startsWith("en") ? "en" : "es";
  const extra = [body.preferred_time && `Horario preferido: ${body.preferred_time}`, body.next_action && `Siguiente paso: ${body.next_action}`].filter(Boolean).join("\n");
  const summary = cleanMessage([body.summary || body.message, extra].filter(Boolean).join("\n"));
  const transcript = cleanMessage(body.transcript);
  const message = [summary, transcript && `— Transcripción —\n${transcript}`].filter(Boolean).join("\n\n").slice(0, 2000)
    || (lang === "en" ? "Lead from AI phone call" : "Lead de llamada con IA");
  const service = cleanText(body.service || body.project_type, 120) || (lang === "en" ? "AI phone call" : "Llamada IA");
  const priority = PRIORITIES.includes(body.priority) ? body.priority : "warm";
  const wantsMeeting = /meeting|reuni|cita|appointment/i.test(`${body.next_action || ""} ${body.call_reason || ""}`) || Boolean(body.preferred_time);

  try {
    // ¿Ya es cliente? Entonces se suma a su ficha en vez de crear otro lead.
    const match = await findLead({ phone, email, name }).catch(() => null);
    if (match && !(match.by === "phone" && match.nameMismatch)) {
      const lead = match.lead;
      await addNote(lead.id, ["📞 Nueva llamada (Recepcionista IA)", summary].filter(Boolean).join("\n"));
      const fill = {};
      if (!lead.email && isEmail(email)) fill.email = email;
      if ((!lead.company || lead.company === "—") && body.company) fill.company = cleanText(body.company, 200);
      if (lead.status === "lost") fill.status = "contacted";
      if (Object.keys(fill).length) await sb(`leads?id=eq.${encodeURIComponent(lead.id)}`, { method: "PATCH", prefer: "return=minimal", body: fill }).catch(() => {});
      const mtg = wantsMeeting ? await scheduleMeeting(lead.id, body.preferred_time) : null;
      await Promise.allSettled([
        sendMail(`📞 Volvió a llamar — ${lead.name}`, "#111827", "📞 Cliente existente volvió a llamar",
          [["Cliente", lead.name], ["Empresa", lead.company], ["Teléfono", lead.phone || phone], ["Resumen", summary], ["Reunión", mtg && mtg.label]], lead.id),
        telegram(`📞 ${lead.name} volvió a llamar${mtg ? `\n📅 Reunión: ${mtg.label}` : ""}\n${summary ? "💬 " + summary.slice(0, 500) + "\n" : ""}\n${crmLink(lead.id)}`)
      ]);
      return sendJson(res, 200, { ok: true, id: lead.id, existing: true, meeting: mtg ? mtg.label : null });
    }

    const lead = {
      name,
      email: isEmail(email) ? email : "",
      phone: phone || null,
      company: cleanText(body.company, 200) || "—",
      service,
      plan: service,
      message,
      // El /en/ hace que la confirmación al cliente salga en inglés.
      source_page: lang === "en" ? "voice-agent /en/ (llamada IA)" : "voice-agent (llamada IA)",
      source_demo: cleanText(body.call_id, 200) || null,
      status: "new",
      priority,
      ip_address: ip,
      user_agent: "pittahaya-voice-agent",
      utm_source: "voice-agent",
      utm_medium: "phone",
      utm_campaign: null,
      // Consentimiento solo si el agente lo pidió explícitamente en la llamada.
      country: detectCountry({ phone, lang }) || "ec",
      ...buildConsent({ accepted: body.privacy_consent === true, source: body.web_call ? "web_call" : "voice_agent", lang, ip: null, userAgent: "pittahaya-voice-agent" })
    };
    const saved = await insertLead(lead);
    const id = (saved && saved.id) || null;
    const mtg = id && wantsMeeting ? await scheduleMeeting(id, body.preferred_time).catch(() => null) : null;
    await Promise.allSettled([
      sendAdminNotification(lead, id),
      body.send_confirmation === false ? Promise.resolve() : sendLeadConfirmation(lead),
      telegram(`🆕 Nuevo lead por llamada\n👤 ${name}${lead.company !== "—" ? " · " + lead.company : ""}\n📞 ${phone || "—"}${lead.email ? "\n✉️ " + lead.email : ""}\n🧩 ${service}` +
        `${mtg ? `\n📅 Reunión: ${mtg.label}` : ""}${summary ? "\n💬 " + summary.slice(0, 500) : ""}\n\n${crmLink(id)}`)
    ]);
    return sendJson(res, 200, { ok: true, id, existing: false, meeting: mtg ? mtg.label : null });
  } catch (error) {
    console.error("Voice lead failed", { code: error.message, status: error.status, details: error.details });
    return sendJson(res, 500, { ok: false, error: "save_failed" });
  }
};

module.exports._test = { findLead, isCancelIntent, nameScore };
