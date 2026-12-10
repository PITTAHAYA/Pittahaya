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
  return { h, min, tz: ZONES[(m[4] || "").toUpperCase()] || "America/Guayaquil" };
}

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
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
    "X-WR-CALNAME:Pittahaya · Reuniones", "X-WR-TIMEZONE:America/Guayaquil", "REFRESH-INTERVAL;VALUE=DURATION:PT15M", "X-PUBLISHED-TTL:PT15M"];
  for (const t of tasks) {
    if (!t.due_date) continue;
    const l = byId[t.lead_id] || {};
    const d = t.due_date.replace(/-/g, "");
    const tm = timeFromTitle(t.title);
    const what = (t.title || "").replace(/^📅\s*(Reunión|Meeting)?:?\s*/i, "");
    lines.push("BEGIN:VEVENT", `UID:${t.id}@pittahaya.com`, `DTSTAMP:${stamp}`);
    if (tm) {
      const hh = String(tm.h).padStart(2, "0"), mm = String(tm.min).padStart(2, "0");
      const endH = String((tm.h + 1) % 24).padStart(2, "0");
      lines.push(`DTSTART;TZID=${tm.tz}:${d}T${hh}${mm}00`, `DTEND;TZID=${tm.tz}:${d}T${endH}${mm}00`);
    } else {
      const next = new Date(t.due_date + "T12:00:00Z"); next.setUTCDate(next.getUTCDate() + 1);
      lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next.toISOString().slice(0, 10).replace(/-/g, "")}`);
    }
    lines.push(fold(`SUMMARY:${esc("Pittahaya · " + (l.name || "Cliente") + (l.company && l.company !== "—" ? " (" + l.company + ")" : ""))}`),
      fold(`DESCRIPTION:${esc([what, l.phone && "Tel: " + l.phone, l.email && "Email: " + l.email, `CRM: https://${host}/crm/lead.html?id=${t.lead_id}`].filter(Boolean).join("\n"))}`),
      `URL:https://${host}/crm/lead.html?id=${t.lead_id}`,
      `STATUS:${t.completed ? "CANCELLED" : "CONFIRMED"}`,
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reunión en 30 minutos", "TRIGGER:-PT30M", "END:VALARM",
      "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'inline; filename="pittahaya.ics"');
  return res.status(200).send(lines.join("\r\n"));
};
