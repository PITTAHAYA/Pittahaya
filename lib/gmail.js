// Gmail de Juan dentro de PITTA: leer la bandeja, enlazar cada correo con su cliente,
// clasificarlo por reglas (gratis) y responder SOLO cuando Juan aprueba.
// Env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET. Token guardado en crm_settings('gmail').
const crypto = require('crypto');

const SCOPES = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.freebusy openid email';
const redirectUri = () => (process.env.PUBLIC_BASE_URL || 'https://www.pittahaya.com') + '/api/crm?action=gmail-callback';
const secret = () => process.env.GMAIL_STATE_SECRET || process.env.SUPABASE_SERVICE_KEY || 'x';
const configured = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

// state firmado: el callback no lleva sesión, así que la firma prueba que lo inició Juan (10 min).
function signState() { const t = String(Date.now()); return t + '.' + crypto.createHmac('sha256', secret()).update(t).digest('hex').slice(0, 32); }
function checkState(s) {
  const [t, h] = String(s || '').split('.');
  if (!t || !h || Date.now() - Number(t) > 10 * 60e3) return false;
  const want = crypto.createHmac('sha256', secret()).update(t).digest('hex').slice(0, 32);
  return h.length === want.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(want));
}

function authUrl() {
  const p = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES, access_type: 'offline', prompt: 'consent', state: signState() });
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + p;
}

async function getCfg(sb) { const { data } = await sb.from('crm_settings').select('value').eq('key', 'gmail').maybeSingle(); return (data && data.value) || null; }
async function setCfg(sb, value) { await sb.from('crm_settings').upsert({ key: 'gmail', value, updated_at: new Date().toISOString() }, { onConflict: 'key' }); }

async function exchange(sb, code) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(), grant_type: 'authorization_code' }) });
  const j = await r.json();
  if (!j.refresh_token) throw new Error(j.error_description || j.error || 'Google no devolvió permiso offline');
  let email = null;
  try { email = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString()).email; } catch (e) {}
  await setCfg(sb, { refresh_token: j.refresh_token, email, scope: j.scope || '', connected_at: new Date().toISOString() });
  return email;
}

async function accessToken(sb) {
  const cfg = await getCfg(sb);
  if (!cfg || !cfg.refresh_token) return null;
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ refresh_token: cfg.refresh_token, client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET, grant_type: 'refresh_token' }) });
  const j = await r.json();
  if (!j.access_token) { if (j.error === 'invalid_grant') await setCfg(sb, { ...cfg, refresh_token: null, revoked: true }); return null; }
  return { token: j.access_token, email: cfg.email, scope: cfg.scope || '' };
}

const g = (tok, path, init) => fetch('https://gmail.googleapis.com/gmail/v1/users/me/' + path, { ...(init || {}), headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' } }).then(async (r) => { if (!r.ok) throw new Error('gmail ' + r.status); return r.json(); });
const hdr = (m, n) => ((m.payload && m.payload.headers) || []).find((h) => h.name.toLowerCase() === n)?.value || '';
const addr = (s) => (String(s).match(/<([^>]+)>/) || [null, s])[1].trim().toLowerCase();

// Clasificación por reglas: cero costo, explicable.
function classify(m, lead) {
  const t = (m.subject + ' ' + m.snippet).toLowerCase();
  if (/no-?reply|notification|newsletter|unsubscribe|mailer-daemon/.test(m.from_email + ' ' + t) && !lead) return 'aviso';
  if (/factura|pago|transfer|invoice|payment|deposit|recibo|comprobante/.test(t)) return 'pago';
  if (/reuni[oó]n|llamada|agenda|meeting|call|calendar|zoom|meet\b/.test(t)) return 'reunion';
  if (lead) return 'cliente';
  if (/cotizaci[oó]n|precio|presupuesto|quote|pricing|propuesta|web|p[aá]gina|proyecto|servicio|interesad/.test(t)) return 'posible-lead';
  return 'otro';
}

async function inbox(sb, opts = {}) {
  const at = await accessToken(sb);
  if (!at) return { connected: false, configured: configured() };
  const list = await g(at.token, 'messages?maxResults=' + (opts.max || 30) + '&q=' + encodeURIComponent('in:inbox newer_than:14d -category:promotions -category:social'));
  const ids = (list.messages || []).map((x) => x.id);
  const msgs = await Promise.all(ids.map((id) => g(at.token, `messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID&metadataHeaders=Auto-Submitted&metadataHeaders=X-Autoreply&metadataHeaders=X-Autorespond&metadataHeaders=Precedence&metadataHeaders=X-Failed-Recipients`).catch(() => null)));
  const { data: leads } = await sb.from('leads').select('id,name,email,company,status');
  const byEmail = new Map((leads || []).filter((l) => l.email).map((l) => [String(l.email).toLowerCase(), l]));
  const out = [];
  for (const m of msgs.filter(Boolean)) {
    const from = hdr(m, 'from'), e = addr(from);
    if (at.email && e === at.email.toLowerCase()) continue;
    const lead = byEmail.get(e) || null;
    const it = { id: m.id, thread: m.threadId, from, from_email: e, subject: hdr(m, 'subject'), snippet: m.snippet || '', date: new Date(Number(m.internalDate)).toISOString(), unread: (m.labelIds || []).includes('UNREAD'), msgid: hdr(m, 'message-id'), lead: lead && { id: lead.id, name: lead.name, company: lead.company, status: lead.status } };
    it.kind = classify(it, lead);
    out.push(it);
  }
  // Las respuestas de clientes quedan en su ficha (una sola vez por correo).
  const linked = out.filter((x) => x.lead);
  if (linked.length) {
    const tags = linked.map((x) => `[gmail:${x.id}]`);
    const { data: have } = await sb.from('lead_notes').select('content').in('lead_id', [...new Set(linked.map((x) => x.lead.id))]).like('content', '📩%');
    const seen = new Set((have || []).map((n) => (n.content.match(/\[gmail:([^\]]+)\]/) || [])[1]));
    const rows = linked.filter((x) => !seen.has(x.id)).map((x) => ({ lead_id: x.lead.id, author: 'Gmail', content: `📩 Respuesta de ${x.from}\nAsunto: ${x.subject}\n\n${x.snippet} [gmail:${x.id}]` }));
    if (rows.length) await sb.from('lead_notes').insert(rows);
    const g = require('./closer-guard.js'), fresh = new Set(rows.map((r) => r.content.match(/\[gmail:([^\]]+)\]/)[1]));
    for (const m of msgs.filter((x) => x && fresh.has(x.id))) {
      const it = linked.find((x) => x.id === m.id);
      const full = (leads || []).find((l) => l.id === it.lead.id);
      await g.onIncoming({ id: full.id, email: full.email }, m).catch((e) => console.error('guard_incoming', e.message));
    }
    void tags;
  }
  return { connected: true, email: at.email, messages: out };
}

// Firma de Gmail de Juan (foto, enlaces). La API no la agrega sola: la leemos de
// la configuración de la cuenta (permiso gmail.readonly) y la pegamos al final.
let SIG = { at: 0, html: '' };
async function signature(tok) {
  if (Date.now() - SIG.at < 30 * 60000) return SIG.html;
  try {
    const r = await g(tok, 'settings/sendAs');
    const list = r.sendAs || [];
    const s = list.find((x) => x.isDefault) || list.find((x) => x.isPrimary) || list[0];
    SIG = { at: Date.now(), html: (s && s.signature) || '' };
  } catch { SIG = { at: Date.now() - 25 * 60000, html: SIG.html } } // reintenta en 5 min
  return SIG.html;
}
const sigText = (h) => String(h || '').replace(/<br\s*\/?>(?!\n)/gi, '\n').replace(/<\/(p|div|tr)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

// Responder en el mismo hilo desde la cuenta real de Juan. Solo se llama cuando Juan pulsa Enviar.
async function reply(sb, { id, body }) {
  const at = await accessToken(sb);
  if (!at) throw new Error('Gmail no conectado');
  const m = await g(at.token, `messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Message-ID&metadataHeaders=Reply-To`);
  const to = hdr(m, 'reply-to') || hdr(m, 'from'), subj = hdr(m, 'subject'), mid = hdr(m, 'message-id');
  const sig = await signature(at.token);
  const text = String(body).slice(0, 8000), esc = (v) => v.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const bd = 'pz' + Date.now().toString(36), b64 = (d) => Buffer.from(d).toString('base64');
  const subjLine = /^re:/i.test(subj) ? subj : 'Re: ' + subj;
  const raw = [`To: ${to}`, `Subject: ${/[^\x20-\x7e]/.test(subjLine) ? `=?UTF-8?B?${b64(subjLine)}?=` : subjLine}`, mid ? `In-Reply-To: ${mid}` : '', mid ? `References: ${mid}` : '', 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${bd}"`].filter(Boolean)
    .concat(['', `--${bd}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(text + (sig ? '\n\n--\n' + sigText(sig) : '')),
      `--${bd}`, 'Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', b64(`<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a">${esc(text).replace(/\n/g, '<br>')}</div>${sig ? `<br><div class="gmail_signature">${sig}</div>` : ''}`), `--${bd}--`, '']).join('\r\n');
  await g(at.token, 'messages/send', { method: 'POST', body: JSON.stringify({ raw: Buffer.from(raw).toString('base64url'), threadId: m.threadId }) });
  return { to: addr(to), subject: subj };
}

module.exports = { accessToken, configured, authUrl, checkState, exchange, inbox, reply, getCfg, setCfg, signature, sigText };
