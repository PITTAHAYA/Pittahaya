// Entrada de leads y citas del chatbot de IA (proyecto aparte:
// https://pittahaya-chatbot.vercel.app — web, WhatsApp e Instagram).
// Servidor a servidor: POST con  Authorization: Bearer <CHATBOT_LEAD_SECRET>
// Guarda/actualiza el lead en el CRM, deja el resumen como nota, agenda la
// llamada si hay hora y avisa al dueño. Nunca se expone en el navegador.
const {
  cleanText, cleanMessage, isEmail, sendJson, getClientIp, parseBody,
  insertLead, sendAdminNotification, buildConsent, detectCountry
} = require("./submit-lead.js")._shared;
const {
  cleanSecret, safeEqual, makeLimiter, addNote, patchLead, findLead, sb,
  esc, crmLink, telegram, resend, ownerEmail, fromEmail, sendMail, scheduleMeeting, validTz, fmtWhen
} = require("../lib/lead-core.js");


// País del lead del chat: el widget de pittahaya.com guarda el país real del
// visitante (por IP) para su sesión; si no hay, zona horaria / teléfono / idioma.
const chatCountry = async (body, { timezone, phone, lang }) => {
  let ipCountry = null;
  const m = /^web:([0-9a-f-]{36})$/i.exec(String(body.external_id || ""));
  if (m) {
    try {
      const rows = await sb(`crm_settings?key=eq.${encodeURIComponent("chatgeo:" + m[1].toLowerCase())}&select=value`);
      ipCountry = rows && rows[0] && rows[0].value && rows[0].value.country;
      timezone = timezone || (rows && rows[0] && rows[0].value && rows[0].value.tz);
    } catch (e) { /* sin dato de ubicación */ }
  }
  return detectCountry({ ipCountry, timezone, phone, lang }) || "ec";
};

const tooManyHits = makeLimiter(60 * 1000, 60);
const tooManyFails = makeLimiter(60 * 1000, 10);

const CHANNELS = ["whatsapp", "instagram", "web"];
const PRIORITIES = ["hot", "warm", "cold"];
const NOTE_AUTHOR = "Asistente IA (chat)";

const secretOk = (req) => {
  // Acepta también CRM_LEAD_SECRET (mismo nombre que usa el proyecto del chatbot).
  const secret = cleanSecret(process.env.CHATBOT_LEAD_SECRET || process.env.CRM_LEAD_SECRET);
  if (secret.length < 24) return false; // sin clave fuerte configurada, se rechaza todo
  const h = String((req.headers || {}).authorization || "");
  const m = h.match(/^\s*Bearer\s+(\S+)\s*$/i);
  return Boolean(m) && safeEqual(m[1], secret);
};

const str = (v, max) => (v == null ? "" : cleanText(String(v), max));
const CHANNEL_LABEL = { whatsapp: "WhatsApp", instagram: "Instagram", web: "chat de la web" };

// ===== Correo de confirmación al cliente: llamada con Juan, 30 min =====
const sendCallConfirmation = async ({ name, email, lang, when }) => {
  if (!isEmail(email)) return;
  const first = esc((name || "").trim().split(/\s+/)[0] || "");
  const en = lang === "en";
  const t = en ? {
    subject: when ? `Your call with Juan — ${when}` : "Your call with Juan — Pittahaya",
    hi: first ? `Hi ${first},` : "Hi,",
    p1: "Thanks for chatting with us. Here are the details of your call:",
    what: "30-minute call with Juan to talk about your project",
    whenLbl: "When", whenTbc: "We'll write to you shortly to confirm the time.",
    p2: "If you need to change anything, just reply to this email.",
    sign: "— Juan, Pittahaya"
  } : {
    subject: when ? `Tu llamada con Juan — ${when}` : "Tu llamada con Juan — Pittahaya",
    hi: first ? `Hola ${first}:` : "Hola:",
    p1: "Gracias por escribirnos. Estos son los detalles de tu llamada:",
    what: "Llamada de 30 minutos con Juan para hablar de tu proyecto",
    whenLbl: "Cuándo", whenTbc: "Te escribiremos en breve para confirmar la hora.",
    p2: "Si necesitas cambiar algo, responde a este correo.",
    sign: "— Juan, Pittahaya"
  };
  const html = `<div style="background:#0b0b0d;padding:32px 16px;font-family:Georgia,'Times New Roman',serif">
  <div style="max-width:520px;margin:0 auto;background:#111216;border:1px solid #2a2418;border-radius:14px;overflow:hidden;color:#f2f0ea">
    <div style="padding:26px 28px 8px;font-size:12px;letter-spacing:.22em;text-transform:uppercase;color:#e6bf74">Pittahaya</div>
    <div style="padding:6px 28px 26px;font-family:Arial,sans-serif;font-size:15px;line-height:1.65;color:#d9d6cd">
      <p style="margin:0 0 14px;color:#fff">${t.hi}</p>
      <p style="margin:0 0 18px">${t.p1}</p>
      <div style="border-left:2px solid #e6bf74;padding:4px 0 4px 16px;margin:0 0 18px">
        <div style="color:#fff;font-weight:600">${t.what}</div>
        <div style="margin-top:6px">${when ? `${t.whenLbl}: <strong style="color:#fff">${esc(when)}</strong>` : t.whenTbc}</div>
      </div>
      <p style="margin:0 0 18px">${t.p2}</p>
      <p style="margin:0;color:#e6bf74">${t.sign}</p>
    </div>
  </div></div>`;
  return resend({ from: fromEmail(), to: [email], reply_to: ownerEmail(), subject: t.subject, html });
};

module.exports = async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
  }
  const ip = getClientIp(req);
  if (tooManyHits(ip)) return sendJson(res, 429, { ok: false, error: "rate_limited" });
  if (!secretOk(req)) {
    if (tooManyFails(ip)) return sendJson(res, 429, { ok: false, error: "rate_limited" });
    return sendJson(res, 401, { ok: false, error: "unauthorized" });
  }

  let body;
  try { body = (await parseBody(req)) || {}; } catch { return sendJson(res, 400, { ok: false, error: "invalid_body" }); }
  if (typeof body !== "object" || Array.isArray(body)) return sendJson(res, 400, { ok: false, error: "invalid_body" });

  const email = str(body.email, 200).toLowerCase();
  const phone = str(body.phone, 40);
  const validEmail = isEmail(email) ? email : "";
  if (!validEmail && !phone) return sendJson(res, 400, { ok: false, error: "email_or_phone_required" });
  if (body.privacy_consent !== true) return sendJson(res, 400, { ok: false, error: "privacy_consent_required" });

  const channel = CHANNELS.includes(body.channel) ? body.channel : "web";
  const lang = String(body.language || "es").toLowerCase().startsWith("en") ? "en" : "es";
  const name = str(body.name, 100);
  const company = str(body.company, 200);
  const social = str(body.social, 300);
  const service = str(body.service, 120);
  const source = str(body.source, 300) || `chatbot-${channel}`;
  const priority = PRIORITIES.includes(body.priority) ? body.priority : "warm";
  const preferredTime = str(body.preferred_time, 120);
  const timezone = validTz(body.timezone) ? body.timezone : null;
  const summary = cleanMessage(body.summary || "");
  const transcript = cleanMessage(body.transcript || "");
  const nextAction = str(body.next_action, 300);
  const nowIso = new Date().toISOString();

  const note = [
    `💬 Conversación por ${CHANNEL_LABEL[channel]} (Asistente IA)`,
    summary && `Resumen: ${summary}`,
    nextAction && `Siguiente paso: ${nextAction}`,
    preferredTime && `Horario pedido: ${preferredTime}${timezone ? ` (${timezone})` : ""}`,
    social && `Redes: ${social}`,
    body.external_id && `ID externo: ${str(body.external_id, 200)}`,
    transcript && `— Transcripción —\n${transcript}`
  ].filter(Boolean).join("\n");

  try {
    let leadId, existing = false, lead;
    const match = await findLead({ phone, email: validEmail, name }, "id,name,email,phone,company,social,status,created_at").catch(() => null);

    if (match && !(match.by === "phone" && match.nameMismatch)) {
      // Cliente existente: solo se completan los datos que faltan (nunca se pisa con vacío).
      existing = true;
      lead = match.lead;
      leadId = lead.id;
      const empty = (v) => !v || v === "—";
      const fill = {};
      if (empty(lead.name) && name) fill.name = name;
      if (empty(lead.email) && validEmail) fill.email = validEmail;
      if (empty(lead.phone) && phone) fill.phone = phone;
      if (empty(lead.company) && company) fill.company = company;
      if (empty(lead.social) && social) fill.social = social;
      if (lead.status === "lost") fill.status = "contacted";
      if (Object.keys(fill).length) await patchLead(leadId, fill).catch((e) => console.warn("agent_lead_fill_failed", e.message));
      // Prueba de consentimiento completa; si falta una columna se avisa (no se calla).
      await patchLead(leadId, buildConsent({ accepted: true, source: "chat", lang, ip: null, userAgent: "pittahaya-chatbot-" + channel }))
        .catch((e) => console.error("[CONSENT-NOT-SAVED] chat patch:", e.message));
      lead = { ...lead, ...fill };
    } else {
      lead = {
        name: name || (lang === "en" ? "Chat lead" : "Lead del chat"),
        email: validEmail,
        phone: phone || null,
        company: company || "—",
        social: social || "",
        service: service || (lang === "en" ? "AI chat" : "Chat IA"),
        plan: service || (lang === "en" ? "AI chat" : "Chat IA"),
        message: (summary || (lang === "en" ? "Lead from AI chat" : "Lead del chat con IA")).slice(0, 2000),
        source_page: source,
        source_demo: str(body.external_id, 200) || null,
        status: "new",
        priority,
        ip_address: null,
        user_agent: "pittahaya-chatbot",
        utm_source: `chatbot-${channel}`,
        utm_medium: "chat",
        utm_campaign: null,
        country: await chatCountry(body, { timezone, phone, lang }),
        ...buildConsent({ accepted: true, source: "chat", lang, ip: null, userAgent: "pittahaya-chatbot-" + channel })
      };
      const saved = await insertLead(lead);
      leadId = saved && saved.id;
      if (!leadId) throw new Error("no_lead_id");
    }

    await addNote(leadId, note, NOTE_AUTHOR).catch((e) => console.warn("agent_lead_note_failed", e.message));

    let mtg = null;
    if (preferredTime) {
      mtg = await scheduleMeeting(leadId, preferredTime, { tz: timezone, unparsedTitle: "Confirmar hora de la llamada: " })
        .catch((e) => { console.warn("agent_lead_meeting_failed", e.message); return null; });
    }
    const meetingScheduled = Boolean(mtg && mtg.scheduled);
    const whenLabel = meetingScheduled ? mtg.label : null;

    const who = lead.name || name || phone || validEmail;
    const tg = `${existing ? "🔁 Cliente existente escribió" : "🆕 Nuevo lead"} por ${CHANNEL_LABEL[channel]}\n👤 ${who}` +
      `${lead.company && lead.company !== "—" ? " · " + lead.company : ""}\n📞 ${lead.phone || phone || "—"}` +
      `${(lead.email || validEmail) ? "\n✉️ " + (lead.email || validEmail) : ""}${social ? "\n🔗 " + social : ""}` +
      `${preferredTime ? `\n📅 ${meetingScheduled ? "Llamada: " + whenLabel : "Hora por confirmar: " + preferredTime}` : ""}` +
      `${summary ? "\n💬 " + summary.slice(0, 500) : ""}\n\n${crmLink(leadId)}`;

    await Promise.allSettled([
      existing
        ? sendMail(`💬 Volvió a escribir — ${who}`, "#111827", `💬 Cliente existente escribió por ${CHANNEL_LABEL[channel]}`,
            [["Cliente", who], ["Empresa", lead.company], ["Teléfono", lead.phone || phone], ["Correo", lead.email || validEmail],
             ["Resumen", summary], ["Llamada", meetingScheduled ? whenLabel : preferredTime && `Por confirmar: ${preferredTime}`]], leadId)
        : sendAdminNotification(lead, leadId),
      telegram(tg),
      body.send_confirmation === true && validEmail
        ? sendCallConfirmation({ name: lead.name || name, email: validEmail, lang, when: meetingScheduled ? fmtWhen(mtg.w, null, lang) : null })
        : Promise.resolve()
    ]);

    return sendJson(res, 200, { ok: true, lead_id: leadId, meeting_scheduled: meetingScheduled });
  } catch (error) {
    console.error("Agent lead failed", { code: error.message, status: error.status, details: error.details });
    return sendJson(res, 500, { ok: false, error: "save_failed" });
  }
};

module.exports._test = { secretOk, sendCallConfirmation };
