// Google Calendar de Juan (módulo 5). Usa el mismo token que Gmail (lib/gmail.js).
// Ecuador no tiene horario de verano: America/Guayaquil = UTC-5 siempre.
const { accessToken } = require('./gmail.js');
const TZ = 'America/Guayaquil', OFFSET = '-05:00';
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
async function createEvent(sb, { summary, description, date, time, minutes = 30, attendee, meet = true, taskId }) {
  const at = await tok(sb); if (!at || at.needsReconnect) return null;
  const start = `${date}T${time}:00${OFFSET}`, end = new Date(Date.parse(start) + minutes * 60e3).toISOString();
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
    const s = e.start.dateTime || e.start.date;
    const local = e.start.dateTime ? new Date(Date.parse(s) - 5 * 36e5).toISOString() : s + 'T00:00:00';
    return { id: e.id, title: e.summary || '(sin título)', date: local.slice(0, 10), time: e.start.dateTime ? local.slice(11, 16) : null, link: e.htmlLink, meet: e.hangoutLink || null,
      attendees: (e.attendees || []).map((a) => String(a.email || '').toLowerCase()).filter((x) => x && x !== String(at.email || '').toLowerCase()) };
  });
  return { connected: true, events };
}

module.exports = { TZ, OFFSET, busy, createEvent, upcoming };
