// Google Calendar de Juan (módulo 5). Usa el mismo token que Gmail (lib/gmail.js).
// Hora del negocio: Vancouver (con horario de verano). Todo se guarda como instante exacto
// y cada pantalla lo muestra en la hora local de quien mira.
const { accessToken } = require('./gmail.js');
const TZ = process.env.BUSINESS_TZ || 'America/Vancouver';

// B.C. dejó de cambiar la hora: desde el 1-nov-2026 Vancouver es UTC−7 fijo todo el año.
// Muchos servidores/navegadores aún tienen datos viejos (UTC−8 en invierno), así que no confiamos en ellos.
const BC_FIXED_FROM = Date.parse('2026-11-01T09:00:00Z');
const effTz = (tz, ms) => (tz === 'America/Vancouver' && ms >= BC_FIXED_FROM - 864e5 ? 'Etc/GMT+7' : tz);
/** Minutos que la zona está adelantada respecto a UTC en ese instante (Vancouver = -420). */
function tzOffset(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: effTz(tz, ms), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000) / 60e3;
}
/** Fecha + hora de pared en una zona → instante UTC (ms). */
function localToUtc(date, h, m, tz = TZ) {
  const guess = Date.parse(`${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
  let t = guess - tzOffset(tz, guess) * 60e3;
  t = guess - tzOffset(tz, t) * 60e3; // segunda pasada: cruces de horario de verano
  return t;
}
/** Instante → fecha y HH:MM de pared en una zona. */
function wall(ms, tz = TZ) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: effTz(tz, ms), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${String(+p.hour % 24).padStart(2, '0')}:${p.minute}`, dow: new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`).getUTCDay() };
}
// Zonas que escriben la recepcionista, el chat y PITTA en los títulos ("10:00 ECT", "3:30 PM PT"…)
const ZONES = { ECT: 'America/Guayaquil', ET: 'America/Toronto', EST: 'America/Toronto', EDT: 'America/Toronto', CT: 'America/Winnipeg', CST: 'America/Winnipeg', CDT: 'America/Winnipeg', MT: 'America/Edmonton', MST: 'America/Edmonton', MDT: 'America/Edmonton', PT: 'America/Vancouver', PST: 'America/Vancouver', PDT: 'America/Vancouver' };
/** Título de reunión ("📅 … · 13:00 PT") + fecha → instante. Sin zona = hora de Vancouver. */
function titleInstant(title, date) {
  const m = /·\s*(\d{1,2}):(\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?|am|pm)?\s*([A-Z]{2,4})?/i.exec(title || '');
  if (!m || !date) return null;
  let h = Number(m[1]); const ap = (m[3] || '').toLowerCase().replace(/[^ap]/g, '');
  if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0;
  return localToUtc(String(date).slice(0, 10), h, Number(m[2]), ZONES[(m[4] || '').toUpperCase()] || TZ);
}
const BASE = 'https://www.googleapis.com/calendar/v3';

async function tok(sb) {
  const at = await accessToken(sb);
  if (!at) return null;
  if (at.scope && !/calendar\.events/.test(at.scope)) return { needsReconnect: true };
  return at;
}
const call = (t, path, init) => fetch(BASE + path, { ...(init || {}), headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' } })
  .then(async (r) => { if (!r.ok) { const e = new Error('gcal ' + r.status); e.status = r.status; throw e; } return r.status === 204 ? null : r.json(); });

/** Intervalos ocupados [{start,end}] en ISO. Vacío si Google no está conectado. */
async function busy(sb, fromISO, toISO) {
  const at = await tok(sb); if (!at || at.needsReconnect) return [];
  const r = await call(at.token, '/freeBusy', { method: 'POST', body: JSON.stringify({ timeMin: fromISO, timeMax: toISO, timeZone: TZ, items: [{ id: 'primary' }] }) });
  return ((r.calendars && r.calendars.primary && r.calendars.primary.busy) || []);
}

/** Crea el evento. attendee solo cuando el cliente lo pidió (reserva pública): Google le manda la invitación. */
async function createEvent(sb, { summary, description, startMs, minutes = 30, attendee, meet = true, taskId }) {
  const at = await tok(sb); if (!at || at.needsReconnect) return null;
  const start = new Date(startMs).toISOString(), end = new Date(startMs + minutes * 60e3).toISOString();
  const body = {
    summary, description, start: { dateTime: start, timeZone: TZ }, end: { dateTime: end, timeZone: TZ },
    attendees: attendee ? [{ email: attendee }] : undefined,
    reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 30 }] },
    extendedProperties: { private: { pitta: '1', task: taskId ? String(taskId) : '' } },
    conferenceData: meet ? { createRequest: { requestId: 'pitta-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8), conferenceSolutionKey: { type: 'hangoutsMeet' } } } : undefined,
  };
  const r = await call(at.token, `/calendars/primary/events?conferenceDataVersion=1&sendUpdates=${attendee ? 'all' : 'none'}`, { method: 'POST', body: JSON.stringify(body) });
  return { id: r.id, link: r.htmlLink, meet: r.hangoutLink || null };
}

/** Eventos de Google de los próximos días que NO creó PITTA (los de PITTA ya están en el CRM). */
async function upcoming(sb, days = 14) {
  const at = await tok(sb);
  if (!at) return { connected: false, events: [] };
  if (at.needsReconnect) return { connected: true, needsReconnect: true, events: [] };
  const from = new Date(Date.now() - 12 * 36e5).toISOString(), to = new Date(Date.now() + days * 864e5).toISOString();
  const r = await call(at.token, `/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=100&timeMin=${encodeURIComponent(from)}&timeMax=${encodeURIComponent(to)}`);
  const events = (r.items || []).filter((e) => e.status !== 'cancelled' && !(e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.pitta)).map((e) => {
    // start = instante exacto (o solo fecha si es de todo el día); el navegador lo pasa a la hora local.
    return { id: e.id, title: e.summary || '(sin título)', start: e.start.dateTime ? new Date(e.start.dateTime).toISOString() : null, date: e.start.date || null, link: e.htmlLink, meet: e.hangoutLink || null,
      attendees: (e.attendees || []).map((a) => String(a.email || '').toLowerCase()).filter((x) => x && x !== String(at.email || '').toLowerCase()) };
  });
  return { connected: true, events };
}

module.exports = { TZ, ZONES, tzOffset, localToUtc, wall, titleInstant, busy, createEvent, upcoming };
