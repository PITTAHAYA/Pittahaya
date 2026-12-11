// Lógica compartida por las entradas de leads de agentes con IA
// (api/voice-lead.js = recepcionista por teléfono, api/agent-lead.js = chatbot).
// Supabase REST, búsqueda de clientes existentes, notas/tareas, agenda de
// reuniones y avisos al dueño (correo + Telegram).
const { timingSafeEqual } = require("crypto");
const { cleanText, isEmail } = require("../api/submit-lead.js")._shared;
const { parseWhen, norm } = require("./voice-when.js");

const BUSINESS_TZ = process.env.BUSINESS_TZ || "America/Vancouver";

// ===== Clave secreta servidor a servidor =====
// Limpia la clave: espacios, saltos de línea y comillas que se cuelan al pegarla.
const cleanSecret = (v) => String(v || "").trim().replace(/^["']|["']$/g, "").trim();
const safeEqual = (given, secret) => {
  const a = Buffer.from(cleanSecret(given)), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
};

// ===== Límite simple por IP (por instancia) =====
const makeLimiter = (windowMs, max) => {
  const map = new Map();
  return (key) => {
    const now = Date.now();
    const list = (map.get(key) || []).filter((t) => now - t < windowMs);
    list.push(now);
    map.set(key, list);
    return list.length > max;
  };
};

// ===== Supabase REST mínimo (misma clave de servicio que insertLead) =====
const sbBase = () => String(process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
const sbKey = () => process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const sb = async (path, opts = {}) => {
  const r = await fetch(`${sbBase()}/rest/v1/${path}`, {
    method: opts.method || "GET",
    headers: {
      apikey: sbKey(), Authorization: `Bearer ${sbKey()}`, "Content-Type": "application/json",
      Prefer: opts.prefer || "return=representation"
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const text = await r.text();
  if (!r.ok) { const e = new Error("supabase_" + r.status); e.details = text.slice(0, 300); throw e; }
  try { return JSON.parse(text || "null"); } catch { return null; }
};
const addNote = (leadId, content, author = "Recepcionista IA") =>
  sb("lead_notes", { method: "POST", body: { lead_id: leadId, content: String(content).slice(0, 2000), author } });
const addTask = (leadId, title, due) =>
  sb("lead_tasks", { method: "POST", body: { lead_id: leadId, title: String(title).slice(0, 300), due_date: due || null } });
const patchLead = (leadId, body) =>
  sb(`leads?id=eq.${encodeURIComponent(leadId)}`, { method: "PATCH", prefer: "return=minimal", body });

// ===== Comparar clientes: teléfono, correo y nombre =====
const digits = (v) => String(v || "").replace(/\D/g, "");
const samePhone = (a, b) => { const x = digits(a), y = digits(b); return x.length >= 7 && y.length >= 7 && x.slice(-10) === y.slice(-10); };
const nameTokens = (v) => norm(v).replace(/[^a-z\s]/g, " ").split(/\s+/).filter((w) => w.length > 1);
const nameScore = (a, b) => {
  const A = nameTokens(a), B = nameTokens(b);
  if (!A.length || !B.length) return 0;
  const shared = A.filter((w) => B.includes(w)).length;
  return shared ? (shared >= 2 || A.length === 1 || B.length === 1 ? 2 : 1) : -1; // -1 = nombres distintos
};

// Busca al cliente: correo exacto > teléfono (+ nombre para desempatar) > nombre completo.
const findLead = async ({ phone, email, name }, cols = "id,name,email,phone,company,status,created_at") => {
  if (isEmail(email)) {
    const r = await sb(`leads?select=${cols}&email=ilike.${encodeURIComponent(email)}&order=created_at.desc&limit=5`);
    if (r && r.length) return { lead: r.sort((x, y) => nameScore(name, y.name) - nameScore(name, x.name))[0], by: "email" };
  }
  const recent = (await sb(`leads?select=${cols}&order=created_at.desc&limit=1000`)) || [];
  if (digits(phone).length >= 7) {
    const byPhone = recent.filter((l) => samePhone(l.phone, phone));
    if (byPhone.length) {
      byPhone.sort((x, y) => nameScore(name, y.name) - nameScore(name, x.name));
      const best = byPhone[0];
      return { lead: best, by: "phone", nameMismatch: name ? nameScore(name, best.name) < 0 : false };
    }
  }
  if (nameTokens(name).length >= 2) {
    const byName = recent.filter((l) => nameScore(name, l.name) === 2 && nameTokens(l.name).length >= 2);
    if (byName.length === 1) return { lead: byName[0], by: "name" };
  }
  return null;
};

// ===== Avisos: correo + Telegram =====
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const crmLink = (id) => `${process.env.NEXT_PUBLIC_SITE_URL || "https://www.pittahaya.com"}/crm/pitta/?client=${encodeURIComponent(id || "")}`;

const telegram = async (text) => {
  const token = process.env.TELEGRAM_BOT_TOKEN, chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return;
  try {
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: text.slice(0, 3900), disable_web_page_preview: true })
    });
    if (!r.ok) console.warn("telegram_failed", r.status);
  } catch (e) { console.warn("telegram_error", e.message); }
};

const resend = async (payload) => {
  if (!process.env.RESEND_API_KEY) return;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!r.ok) console.warn("resend_failed", r.status, (await r.text()).slice(0, 200));
  } catch (e) { console.warn("resend_error", e.message); }
};
const ownerEmail = () => process.env.LEAD_TO_EMAIL || "jfmcorp@jfmcorporation.com";
const fromEmail = () => process.env.LEAD_FROM_EMAIL || "Pittahaya <hola@jfmcorporation.com>";

// Aviso interno al dueño con tabla de datos y botón al CRM.
const sendMail = async (subject, color, heading, rows, leadId) => {
  const row = ([k, v]) => v ? `<tr><td style="padding:6px 0;color:#6b7280;width:140px;vertical-align:top">${k}</td><td style="padding:6px 0;color:#111;font-weight:600">${esc(v)}</td></tr>` : "";
  const html = `<div style="background:#f3f4f6;padding:24px;font-family:Arial,sans-serif"><div style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden">
    <div style="background:${color};color:#fff;padding:16px 22px;font-size:17px;font-weight:700">${heading}</div>
    <div style="padding:20px 22px"><table style="width:100%;font-size:14px;border-collapse:collapse">${rows.map(row).join("")}</table>
    <a href="${crmLink(leadId)}" style="display:inline-block;margin-top:16px;background:#111;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-weight:600">Abrir en el CRM</a></div></div></div>`;
  return resend({ from: fromEmail(), to: [ownerEmail()], subject, html });
};

// ===== Reuniones =====
const fmtWhen = (w, raw, lang = "es") => {
  if (!w) return raw || (lang === "en" ? "to be confirmed" : "por confirmar");
  const d = new Date(w.date + "T12:00:00Z");
  const day = new Intl.DateTimeFormat(lang === "en" ? "en" : "es", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(d);
  return `${day}${w.time ? " · " + w.time : ""}${w.time && w.zone ? " " + w.zone : ""}`;
};

const validTz = (tz) => {
  if (!tz || typeof tz !== "string") return false;
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
};

// Crea la tarea "📅 Reunión" con fecha real y la pone como próximo seguimiento.
// Si no se entiende la hora: con `unparsedTitle` crea esa tarea en su lugar
// (sin fecha inventada); sin él, deja la reunión "por confirmar".
const scheduleMeeting = async (leadId, rawTime, { tz, unparsedTitle } = {}) => {
  const w = parseWhen(rawTime, { tz: validTz(tz) ? tz : BUSINESS_TZ });
  const raw = cleanText(rawTime, 120);
  if (!w && unparsedTitle) {
    await addTask(leadId, `${unparsedTitle}${raw}`, null);
    return { w: null, label: raw, scheduled: false };
  }
  const label = fmtWhen(w, raw);
  await addTask(leadId, `📅 Reunión: ${label}${w && rawTime ? ` (dijo: "${cleanText(rawTime, 80)}")` : ""}`, w ? w.date : null);
  if (w) await patchLead(leadId, { next_followup: w.date }).catch(() => {});
  return { w, label, scheduled: Boolean(w) };
};

module.exports = {
  BUSINESS_TZ, cleanSecret, safeEqual, makeLimiter,
  sb, addNote, addTask, patchLead,
  digits, samePhone, nameTokens, nameScore, findLead,
  esc, crmLink, telegram, resend, ownerEmail, fromEmail, sendMail,
  fmtWhen, validTz, scheduleMeeting
};
