// Reserva pública de Pittahaya. Los horarios llegan como instantes exactos (UTC) y se
// muestran en la hora local del visitante (detectada, cambiable). ES/EN según el navegador.
(function () {
  const $ = (id) => document.getElementById(id);
  const EN = /^en/i.test(navigator.language || '');
  const T = EN ? {
    eyebrow: 'A call with Juan', title: 'Let’s talk about your <br><em>next step</em>', dur: '30 minutes', yourtime: 'Your time', loading: 'Finding open times…',
    back: 'Change time', formTitle: 'Your details', name: 'Name', email: 'Email', company: 'Company', topic: 'What would you like to achieve?', confirm: 'Confirm call',
    doneTitle: 'See you soon', addGoogle: 'Add to Google Calendar', addIcs: 'Apple / Outlook (.ics)', none: 'No open times this month.', pickDay: 'Pick a day',
    times: (d) => 'Times · ' + d, invited: (e, meet) => 'The invitation was sent to ' + e + (meet ? ' with the Google Meet link.' : '.'), later: 'Juan will confirm by email with the call link.',
    badEmail: 'Please enter your name and a valid email.', sending: 'Booking…', fail: 'Could not load times. Please refresh.', allFull: 'No open times in the coming weeks. Write to hola@pittahaya.com.'
  } : {
    eyebrow: 'Llamada con Juan', title: 'Hablemos de tu <br><em>próximo paso</em>', dur: '30 minutos', yourtime: 'Tu hora', loading: 'Buscando horarios libres…',
    back: 'Cambiar horario', formTitle: 'Tus datos', name: 'Nombre', email: 'Correo', company: 'Empresa', topic: '¿Qué te gustaría lograr?', confirm: 'Confirmar llamada',
    doneTitle: 'Nos vemos pronto', addGoogle: 'Añadir a Google Calendar', addIcs: 'Apple / Outlook (.ics)', none: 'Sin horarios libres este mes.', pickDay: 'Elige un día',
    times: (d) => 'Horarios · ' + d, invited: (e, meet) => 'La invitación llegó a ' + e + (meet ? ' con el enlace de Google Meet.' : '.'), later: 'Juan te confirmará por correo con el enlace de la llamada.',
    badEmail: 'Escribe tu nombre y un correo válido.', sending: 'Reservando…', fail: 'No pude cargar los horarios. Recarga la página.', allFull: 'No hay horarios libres en las próximas semanas. Escríbenos a hola@pittahaya.com.'
  };
  const LOC = EN ? 'en-CA' : 'es-EC';
  document.documentElement.lang = EN ? 'en' : 'es';
  document.querySelectorAll('[data-t]').forEach((el) => { const v = T[el.dataset.t]; if (typeof v === 'string') el.innerHTML = v; });

  // Zona horaria del visitante (cambiable). Lista corta con las zonas de nuestros clientes + la detectada.
  let tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Vancouver';
  const ZONES = ['America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Toronto', 'America/Halifax', 'America/Guayaquil', 'America/Bogota', 'America/Lima', 'America/Mexico_City', 'America/New_York', 'America/Los_Angeles', 'Europe/Madrid'];
  if (!ZONES.includes(tz)) ZONES.unshift(tz);
  const offLabel = (z) => { try { const p = new Intl.DateTimeFormat('en-US', { timeZone: z === 'America/Vancouver' ? 'Etc/GMT+7' : z, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((x) => x.type === 'timeZoneName'); return p ? p.value.replace('GMT', 'GMT') : ''; } catch { return ''; } };
  $('tz').innerHTML = ZONES.map((z) => `<option value="${z}"${z === tz ? ' selected' : ''}>${z.split('/').pop().replace(/_/g, ' ')} (${offLabel(z)})</option>`).join('');
  $('tz').onchange = (e) => { tz = e.target.value; render(); if (chosen) showSummary(); };

  // B.C. dejó de cambiar la hora: Vancouver = UTC−7 fijo desde nov-2026 (los navegadores viejos dirían UTC−8).
  const BC = Date.parse('2026-11-01T09:00:00Z') - 864e5;
  const ez = (ms) => (tz === 'America/Vancouver' && ms >= BC ? 'Etc/GMT+7' : tz);
  const ymd = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: ez(ms), year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; };
  const fmtTime = (ms) => new Date(ms).toLocaleTimeString(LOC, { timeZone: ez(ms), hour: 'numeric', minute: '2-digit' });
  const fmtDate = (ms, o) => new Date(ms).toLocaleDateString(LOC, { timeZone: ez(ms), ...o });

  let slots = [], minutes = 30, view = null, day = null, chosen = null;
  // Encabezado de días de la semana (lunes primero)
  $('dow').innerHTML = [1, 2, 3, 4, 5, 6, 0].map((d) => `<span>${new Date(Date.UTC(2024, 0, 7 + d)).toLocaleDateString(LOC, { weekday: 'short', timeZone: 'UTC' }).replace('.', '')}</span>`).join('');

  fetch('/api/calendar?action=slots').then((r) => r.json()).then((j) => {
    slots = (j.slots || []).map((s) => Date.parse(s)); minutes = j.minutes || 30;
    if (!slots.length) { $('grid').innerHTML = `<span class="loading">${T.allFull}</span>`; return; }
    const first = ymd(slots[0]); view = first.slice(0, 7); day = first; render();
  }).catch(() => { $('grid').innerHTML = `<span class="loading">${T.fail}</span>`; });

  function byDay() { const m = {}; slots.forEach((s) => { (m[ymd(s)] = m[ymd(s)] || []).push(s); }); return m; }
  function render() {
    if (!view) return;
    const map = byDay(), months = [...new Set(Object.keys(map).map((d) => d.slice(0, 7)))].sort();
    if (!months.includes(view)) view = months[0];
    if (!map[day]) day = Object.keys(map).sort().find((d) => d.startsWith(view));
    const [Y, M] = view.split('-').map(Number), first = new Date(Date.UTC(Y, M - 1, 1)), lead = (first.getUTCDay() + 6) % 7, n = new Date(Date.UTC(Y, M, 0)).getUTCDate();
    $('month').textContent = first.toLocaleDateString(LOC, { month: 'long', year: 'numeric', timeZone: 'UTC' });
    $('prev').disabled = months.indexOf(view) <= 0; $('next').disabled = months.indexOf(view) >= months.length - 1;
    const today = ymd(Date.now());
    let h = '<span></span>'.repeat(lead);
    for (let d = 1; d <= n; d++) {
      const key = `${view}-${String(d).padStart(2, '0')}`, open = !!map[key];
      h += `<button type="button" class="day${open ? ' open' : ''}${key === day ? ' on' : ''}${key === today ? ' today' : ''}" ${open ? `data-d="${key}"` : 'disabled'}>${d}</button>`;
    }
    $('grid').innerHTML = h;
    $('grid').querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => { day = b.dataset.d; render(); }));
    const list = (map[day] || []).sort((a, b) => a - b);
    $('slotsTitle').textContent = day ? T.times(fmtDate(list[0] || Date.parse(day + 'T12:00:00Z'), { weekday: 'long', day: 'numeric', month: 'long' })) : T.pickDay;
    $('slots').innerHTML = list.map((s, i) => `<button type="button" class="slot" style="animation-delay:${i * 25}ms" data-s="${s}">${fmtTime(s)}</button>`).join('') || `<span class="dim">${T.none}</span>`;
    $('slots').querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => pick(+b.dataset.s)));
  }
  $('prev').onclick = () => { const ms = [...new Set(Object.keys(byDay()).map((d) => d.slice(0, 7)))].sort(); view = ms[ms.indexOf(view) - 1]; day = null; render(); };
  $('next').onclick = () => { const ms = [...new Set(Object.keys(byDay()).map((d) => d.slice(0, 7)))].sort(); view = ms[ms.indexOf(view) + 1]; day = null; render(); };

  function showSummary() {
    $('summary').hidden = false;
    $('summary').innerHTML = `<b>${fmtDate(chosen, { weekday: 'long', day: 'numeric', month: 'long' })}</b><small>${fmtTime(chosen)} – ${fmtTime(chosen + minutes * 60e3)} · ${tz.split('/').pop().replace(/_/g, ' ')}</small>`;
  }
  function pick(s) {
    chosen = s; showSummary();
    $('pick').hidden = true; $('form').hidden = false;
    setTimeout(() => $('form').elements.name.focus(), 350);
    if (innerWidth < 860) $('summary').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  $('back').onclick = () => { $('form').hidden = true; $('pick').hidden = false; $('summary').hidden = true; chosen = null; };

  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, body = Object.fromEntries(new FormData(f));
    if (!body.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) { $('err').textContent = T.badEmail; return; }
    body.start = new Date(chosen).toISOString(); body.tz = tz;
    $('send').disabled = true; $('send').textContent = T.sending; $('err').textContent = '';
    try {
      const r = await fetch('/api/calendar?action=book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.error || 'Error'), { code: r.status });
      f.hidden = true; $('done').hidden = false;
      $('doneWhen').textContent = `${fmtDate(chosen, { weekday: 'long', day: 'numeric', month: 'long' })} · ${fmtTime(chosen)}`;
      $('doneNote').textContent = j.invited ? T.invited(body.email, j.meet) : T.later;
      const s = new Date(chosen), en = new Date(chosen + minutes * 60e3), z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
      const title = 'Pittahaya × ' + body.name, det = j.meet ? 'Google Meet: ' + j.meet : 'pittahaya.com';
      $('gcalLink').href = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${z(s)}/${z(en)}&details=${encodeURIComponent(det)}`;
      const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Pittahaya//Reservas//ES', 'BEGIN:VEVENT', 'UID:' + z(s) + '@pittahaya.com', 'DTSTAMP:' + z(new Date()), 'DTSTART:' + z(s), 'DTEND:' + z(en), 'SUMMARY:' + title, 'DESCRIPTION:' + det, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
      $('icsLink').href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    } catch (err) {
      $('err').textContent = err.message; $('send').disabled = false; $('send').textContent = T.confirm;
      if (err.code === 409) setTimeout(() => location.reload(), 1800);
    }
  });
})();
