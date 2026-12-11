// api/calendar.js
// ============================================================
// Calendario privado (.ics) con las reuniones del CRM. Se suscribe UNA vez
// en el iPhone/Android/Google Calendar y las reuniones que agenda PITTA, la
// recepcionista IA o el chat aparecen solas (con aviso 30 min antes).
// Seguridad: token secreto derivado de la clave del servidor (o CALENDAR_TOKEN),
// comparado en tiempo constante. Solo lectura.
// ============================================================
const crypto = require("crypto");
const { sb } = require("../lib/lead-core.js");

function calendarToken() {
  const seed = process.env.CALENDAR_TOKEN || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return crypto.createHash("sha256").update("pittahaya-calendar:" + seed).digest("hex").slice(0, 40);
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Zonas que escribe la recepcionista ("10:00 ECT", "3:30 PM PT"…)
const ZONES = { ECT: "America/Guayaquil", ET: "America/Toronto", EST: "America/Toronto", EDT: "America/Toronto", CT: "America/Winnipeg", CST: "America/Winnipeg", CDT: "America/Winnipeg", MT: "America/Edmonton", MST: "America/Edmonton", MDT: "America/Edmonton", PT: "America/Vancouver", PST: "America/Vancouver", PDT: "America/Vancouver" };
const esc = (t) => String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = (line) => line.length <= 74 ? line : line.match(/.{1,73}/g).join("\r\n ");

function timeFromTitle(title) {
  const m = /·\s*(\d{1,2}):(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?|am|pm)?\s*([A-Z]{2,4})?/i.exec(title || "");
  if (!m) return null;
  let h = Number(m[1]); const min = Number(m[2]); const ap = (m[3] || "").toLowerCase().replace(/[^ap]/g, "");
  if (ap === "p" && h < 12) h += 12; if (ap === "a" && h === 12) h = 0;
  return { h, min, tz: ZONES[(m[4] || "").toUpperCase()] || (process.env.BUSINESS_TZ || "America/Vancouver") };
}

// ============================================================
// Reservas públicas (módulo 5): /api/calendar?action=slots | book
// Horas libres = horario de Juan − Google Calendar − reuniones del CRM.
// ============================================================
const { addNote, addTask, findLead, makeLimiter, telegram, sendMail } = require("../lib/lead-core.js");
const gcal = require("../lib/gcal.js");
// Horario de Juan en HORA DE VANCOUVER. Se muestra a cada visitante en su propia hora.
const DEF = { days: [1, 2, 3, 4, 5], start: "09:00", end: "17:00", slot: 30, noticeH: 12, horizonD: 21 };
const bookLimit = makeLimiter(60 * 60e3, 4), slotLimit = makeLimiter(60e3, 30);
const ipOf = (req) => String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "?";
const supa = { from: (t) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: ((await sb(`${t}?select=value&key=eq.gmail&limit=1`)) || [])[0] || null }) }) }) }) };
const toMin = (hm) => { const [h, m] = String(hm).split(":").map(Number); return h * 60 + (m || 0); };

async function cfg() { try { const r = await sb("crm_settings?select=value&key=eq.booking&limit=1"); return { ...DEF, ...((r && r[0] && r[0].value) || {}) }; } catch { return DEF; } }

/** Lista de inicios libres (ISO UTC). El navegador los agrupa por día en la hora local del visitante. */
async function freeSlots() {
  const c = await cfg(), now = Date.now();
  if (c.enabled === false) return { businessTz: gcal.TZ, minutes: c.slot, slots: [], closed: true };
  const from = new Date(now).toISOString(), to = new Date(now + (c.horizonD + 1) * 864e5).toISOString();
  const busy = [];
  try { (await gcal.busy(supa, from, to)).forEach((b) => busy.push([Date.parse(b.start), Date.parse(b.end)])); } catch (e) { console.error("booking_busy", e.message); }
  try {
    const t = await sb(`lead_tasks?select=title,due_date,completed&title=like.${encodeURIComponent("📅*")}&due_date=gte.${new Date(now - 864e5).toISOString().slice(0, 10)}&limit=500`) || [];
    for (const x of t) { if (x.completed) continue; const st = gcal.titleInstant(x.title, x.due_date); if (st) busy.push([st, st + 60 * 60e3]); }
  } catch (e) { console.error("booking_crm", e.message); }
  const slots = [];
  for (let d = 0; d <= c.horizonD; d++) {
    const w = gcal.wall(now + d * 864e5, gcal.TZ);
    if (!c.days.includes(w.dow)) continue;
    for (let m = toMin(c.start); m + c.slot <= toMin(c.end); m += c.slot) {
      const st = gcal.localToUtc(w.date, Math.floor(m / 60), m % 60, gcal.TZ), en = st + c.slot * 60e3;
      if (st < now + c.noticeH * 36e5) continue;
      if (busy.some(([a, b]) => st < b && en > a)) continue;
      slots.push(new Date(st).toISOString());
    }
  }
  return { businessTz: gcal.TZ, minutes: c.slot, slots: [...new Set(slots)] };
}

async function book(req, res) {
  const b = req.body || {};
  if (b.website) return res.status(200).json({ ok: true }); // honeypot
  if (bookLimit(ipOf(req))) return res.status(429).json({ error: "Demasiados intentos. Intenta en una hora." });
  if ((await cfg()).enabled === false) return res.status(409).json({ error: "Las reservas están pausadas por ahora." });
  const name = String(b.name || "").trim().slice(0, 100), email = String(b.email || "").trim().toLowerCase().slice(0, 160);
  const phone = String(b.phone || "").replace(/[^\d+ ()-]/g, "").slice(0, 30), company = String(b.company || "").trim().slice(0, 120), msg = String(b.message || "").trim().slice(0, 1000);
  const startMs = Date.parse(String(b.start || "")), clientTz = /^[A-Za-z_]+\/[A-Za-z_\/-]+$/.test(String(b.tz || "")) ? String(b.tz) : null;
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || !Number.isFinite(startMs)) return res.status(400).json({ error: "Revisa nombre, correo y horario." });
  const free = await freeSlots();
  if (!free.slots.includes(new Date(startMs).toISOString())) return res.status(409).json({ error: "Ese horario se acaba de ocupar. Elige otro." });
  const biz = gcal.wall(startMs, gcal.TZ), cli = clientTz ? gcal.wall(startMs, clientTz) : null;
  const date = biz.date, time = biz.hm;
  let lead = (await findLead({ email, name, phone }).catch(() => null))?.lead;
  if (!lead) {
    const { insertLead } = require("./submit-lead.js");
    const saved = await insertLead({ name, email, phone: phone || null, company: company || "—", service: "Reunión reservada", plan: "Reserva online", message: msg || `Reservó una reunión para ${date} ${time} (hora Vancouver).`,
      source_page: "pittahaya.com/reservar", source_demo: null, status: "new", priority: "warm", ip_address: null, user_agent: String(req.headers["user-agent"] || "").slice(0, 300), utm_source: "reservar", utm_medium: "booking", utm_campaign: null });
    lead = saved && saved.id ? { id: saved.id, name, email } : null;
  }
  if (!lead) return res.status(500).json({ error: "No pude guardar tu reserva. Escríbenos a hola@pittahaya.com." });
  const task = await addTask(lead.id, `📅 Reunión (reservada online) · ${time} PT`, date);
  let ev = null;
  try { ev = await gcal.createEvent(supa, { summary: `Pittahaya × ${name}${company ? " (" + company + ")" : ""}`, description: [msg && "Tema: " + msg, phone && "Tel: " + phone, "Reservado en pittahaya.com/reservar"].filter(Boolean).join("\n"), startMs, minutes: free.minutes, attendee: email, taskId: task && task[0] && task[0].id }); } catch (e) { console.error("booking_event", e.message); }
  await addNote(lead.id, `📅 Reservó en línea: ${date} ${time} (hora Vancouver)${cli ? ` · para el cliente ${cli.hm} (${clientTz})` : ""}${msg ? "\nTema: " + msg : ""}${ev && ev.meet ? "\nMeet: " + ev.meet : ""}`, "Reservas").catch(() => {});
  telegram(`📅 <b>Nueva reserva</b>\n${name}${company ? " · " + company : ""}\n${date} ${time} (Vancouver)\n${email}`).catch(() => {});
  sendMail("📅 Nueva reserva · " + name, "#ff2e7e", "Nueva reunión reservada en línea", [["Cliente", name], ["Empresa", company], ["Correo", email], ["Teléfono", phone], ["Cuándo", `${date} · ${time} (hora Vancouver)${cli ? " · cliente: " + cli.hm + " " + clientTz : ""}`], ["Tema", msg], ["Meet", ev && ev.meet]], lead.id).catch(() => {});
  return res.status(200).json({ ok: true, start: new Date(startMs).toISOString(), minutes: free.minutes, meet: ev && ev.meet, invited: !!ev });
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const action = req.query && req.query.action;
  if (action === "slots" && req.method === "GET") { if (slotLimit(ipOf(req))) return res.status(429).json({ error: "Espera un momento." }); try { return res.status(200).json(await freeSlots()); } catch (e) { console.error("slots", e.message); return res.status(500).json({ error: "No pude cargar horarios." }); } }
  if (action === "book" && req.method === "POST") { try { return await book(req, res); } catch (e) { console.error("book", e.message); return res.status(500).json({ error: "No pude guardar tu reserva." }); } }
  const token = String((req.query && req.query.token) || "");
  if (!token || !safeEq(token, calendarToken())) return res.status(401).send("Unauthorized");

  let tasks = [], leads = [];
  try {
    const since = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    tasks = await sb(`lead_tasks?select=id,lead_id,title,due_date,completed&title=like.${encodeURIComponent("📅*")}&due_date=gte.${since}&order=due_date.asc&limit=500`) || [];
    const ids = [...new Set(tasks.map(t => t.lead_id))];
    if (ids.length) leads = await sb(`leads?select=id,name,company,phone,email&id=in.(${ids.join(",")})`) || [];
  } catch (e) {
    console.error("calendar_feed", e.message);
  }
  const byId = Object.fromEntries(leads.map(l => [l.id, l]));
  const host = req.headers["x-forwarded-host"] || req.headers.host || "www.pittahaya.com";
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pittahaya//PITTA CRM//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Pittahaya · Reuniones", "X-WR-TIMEZONE:America/Vancouver", "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M"];
  for (const t of tasks) {
    if (!t.due_date) continue;
    const l = byId[t.lead_id] || {};
    const d = t.due_date.replace(/-/g, "");
    const at = gcal.titleInstant(t.title, t.due_date); // instante exacto: no depende de los datos de zona del teléfono
    const what = (t.title || "").replace(/^📅\s*(Reunión|Meeting)?:?\s*/i, "");
    lines.push("BEGIN:VEVENT", `UID:${t.id}@pittahaya.com`, `DTSTAMP:${stamp}`);
    if (at) {
      const z = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
      lines.push(`DTSTART:${z(at)}`, `DTEND:${z(at + 60 * 60e3)}`);
    } else {
      const next = new Date(t.due_date + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
      lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, "")}`);
    }
    lines.push(fold(`SUMMARY:${esc("Pittahaya · " + (l.name || "Cliente") + (l.company && l.company !== "—" ? " (" + l.company + ")" : ""))}`),
      fold(`DESCRIPTION:${esc([what, l.phone && "Tel: " + l.phone, l.email && "Email: " + l.email, `CRM: https://${host}/crm/pitta/?client=${t.lead_id}`].filter(Boolean).join("\n"))}`),
      `URL:https://${host}/crm/pitta/?client=${t.lead_id}`,
      `STATUS:${t.completed ? "CANCELLED" : "CONFIRMED"}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reunión en 30 minutos", "TRIGGER:-PT30M", "END:VALARM",
      "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="pittahaya.ics"');
  return res.status(200).send(lines.join("\r\n"));
};
