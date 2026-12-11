// Reserva pública: muestra horas libres reales (Google Calendar + CRM) y confirma la reunión.
(function () {
  const $ = (id) => document.getElementById(id);
  let data = null, day = null, time = null;
  const fmtDay = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('es-EC', o);
  const empty = (msg) => { $('days').innerHTML = '<span class="bk-dim">' + msg + '</span>'; $('slots').innerHTML = ''; };

  fetch('/api/calendar?action=slots').then((r) => r.json()).then((j) => {
    data = j;
    if (!j.days || !j.days.length) return empty('No hay horarios libres en los próximos días. Escríbenos a hola@pittahaya.com.');
    $('tzNote').textContent = '· hora de Ecuador (GMT-5)';
    $('days').innerHTML = '';
    j.days.forEach((d, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'bk-day';
      b.innerHTML = '<small>' + fmtDay(d.date, { weekday: 'short' }) + '</small><b>' + d.date.slice(8) + '</b><small>' + fmtDay(d.date, { month: 'short' }) + '</small>';
      b.onclick = () => pickDay(d, b); $('days').appendChild(b);
      if (i === 0) pickDay(d, b);
    });
  }).catch(() => empty('No pude cargar los horarios. Recarga la página.'));

  function pickDay(d, btn) {
    day = d.date; time = null;
    document.querySelectorAll('.bk-day').forEach((x) => x.classList.toggle('on', x === btn));
    $('slots').innerHTML = '';
    d.slots.forEach((s) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'bk-slot'; b.textContent = s; b.onclick = () => pickTime(s, b); $('slots').appendChild(b); });
  }
  function pickTime(s, btn) {
    time = s;
    document.querySelectorAll('.bk-slot').forEach((x) => x.classList.toggle('on', x === btn));
    $('chosen').textContent = fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + s;
    $('step2').hidden = false; $('step2').scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => $('step2').elements.name.focus(), 400);
  }
  $('change').onclick = () => { $('step2').hidden = true; window.scrollTo({ top: 0, behavior: 'smooth' }); };

  $('step2').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, body = Object.fromEntries(new FormData(f)); body.date = day; body.time = time;
    if (!body.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) { $('err').textContent = 'Escribe tu nombre y un correo válido.'; return; }
    $('send').disabled = true; $('send').textContent = 'Reservando…'; $('err').textContent = '';
    try {
      const r = await fetch('/api/calendar?action=book', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'No se pudo reservar');
      $('step1').hidden = true; f.hidden = true; $('done').hidden = false;
      $('doneText').innerHTML = 'Te esperamos el <b>' + fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' }) + ' a las ' + time + '</b> (hora de Ecuador).<br>' +
        (j.invited ? 'Te llegó la invitación a <b>' + body.email.replace(/[<>&]/g, '') + '</b>' + (j.meet ? ' con el enlace de Google Meet.' : '.') : 'Juan te confirmará por correo con el enlace de la llamada.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      $('err').textContent = err.message; $('send').disabled = false; $('send').textContent = 'Confirmar reunión';
      if (/ocupar/.test(err.message)) setTimeout(() => location.reload(), 1800);
    }
  });
})();
