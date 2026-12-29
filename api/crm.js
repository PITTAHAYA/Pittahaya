// api/crm.js
// ============================================================
// Pittahaya CRM — Admin Data API
// All routes require a valid Supabase session token.
// Place this file at: /api/crm.js in your Vercel project.
// ============================================================

const normalizeSupabaseUrl = (value) =>
  String(value || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(?:rest|auth)\/v1$/, "");

// Inicialización a prueba de fallos: si el require o createClient revientan al
// cargar el módulo (dependencia faltante, clave inválida, etc.), lo capturamos
// para devolver un error legible en vez de que Vercel reporte un crash mudo
// (FUNCTION_INVOCATION_FAILED) en TODAS las rutas.
let supabase = null;
let INIT_ERROR = null;
try {
  const { createClient } = require('@supabase/supabase-js');
  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  supabase = supabaseUrl && supabaseServiceKey
    ? createClient(supabaseUrl, supabaseServiceKey)
    : null;
} catch (e) {
  INIT_ERROR = e;
}

const securityHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff'
};

function setBaseHeaders(req, res) {
  Object.entries(securityHeaders).forEach(([key, value]) => res.setHeader(key, value));
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  const origin = req.headers.origin;
  if (!origin) return;

  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    const sameHost = new URL(origin).host === req.headers.host;
    if (sameHost || origin === configuredOrigin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  } catch {
    // Ignore malformed origins.
  }
}

// ── Auth guard ────────────────────────────────────────────────
// Dos roles:
//   admin      → acceso total (dueño). CRM_ADMIN_EMAILS
//   accountant → SOLO LECTURA, limitado a un país. CRM_ACCOUNTANT_EC / _CA
// Los correos del contador se crean en Supabase (Auth → Users) por el dueño.
function accountantMap() {
  const map = {};
  (process.env.CRM_ACCOUNTANT_EC || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean).forEach(e => map[e] = 'ec');
  (process.env.CRM_ACCOUNTANT_CA || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean).forEach(e => map[e] = 'ca');
  return map;
}
async function requireAuth(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.replace('Bearer ', '');
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return null;
  // Solo cuentas con correo confirmado: evita que alguien registre por su
  // cuenta (si el registro público de Supabase estuviera abierto) un correo
  // de la lista de admin/contador que aún no exista.
  if (!user.email || !(user.email_confirmed_at || user.confirmed_at)) return null;
  const email = String(user.email).trim().toLowerCase();
  const adminEmails = (process.env.CRM_ADMIN_EMAILS || 'jfmcorp@jfmcorporation.com').split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
  if (adminEmails.includes(email)) return { user, role: 'admin', country: null };
  const accountants = accountantMap();
  const scope = accountants[email];
  if (scope) return { user, role: 'accountant', country: scope };
  return null;
}

function sanitize(str, maxLen = 500) {
  if (!str) return null;
  return String(str).trim().slice(0, maxLen);
}

// Valida que un valor sea un UUID (los ids de leads/facturas lo son).
// Defensa en profundidad: rechaza entradas basura antes de tocar la base.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v) { return typeof v === 'string' && UUID_RE.test(v.trim()); }

// ── Países / config fiscal ───────────────────────────────────
// Pittahaya factura desde dos países. Cada uno tiene su moneda, su
// umbral de "pequeño proveedor" (bajo el cual NO hay que registrarse
// ni declarar impuesto de venta) y su tasa de impuesto para cuando se
// cruce ese umbral. Cambiar aquí = cambia en todo el CRM.
//   ec = Ecuador · ca = Canadá
const COUNTRIES = {
  ec: { code: 'ec', name: 'Ecuador', flag: '🇪🇨', currency: 'USD', taxName: 'IVA',     taxRate: 0.15, threshold: 20000, registered: false },
  ca: { code: 'ca', name: 'Canadá',  flag: '🇨🇦', currency: 'CAD', taxName: 'GST/HST', taxRate: 0.05, threshold: 30000, registered: false }
};
const COUNTRY_CODES = Object.keys(COUNTRIES);
const normCountry   = (c) => COUNTRY_CODES.includes(String(c || '').toLowerCase()) ? String(c).toLowerCase() : 'ec';
const currencyFor   = (c) => COUNTRIES[normCountry(c)].currency;

// Lee la configuración fiscal guardada (si registró IVA/GST y desde cuándo)
// y la fusiona sobre los valores por defecto. Degrada sin error si la tabla
// crm_settings aún no está migrada → todos como pequeño proveedor.
const FISCAL_KEY = 'fiscal_config';
async function loadFiscalConfig() {
  const cfg = {};
  COUNTRY_CODES.forEach(c => {
    cfg[c] = { registered: COUNTRIES[c].registered, registeredAt: null, taxRate: COUNTRIES[c].taxRate };
  });
  try {
    const { data, error } = await supabase.from('crm_settings').select('value').eq('key', FISCAL_KEY).single();
    if (error) throw error;
    const saved = (data && data.value) || {};
    COUNTRY_CODES.forEach(c => {
      if (saved[c]) {
        cfg[c].registered   = !!saved[c].registered;
        cfg[c].registeredAt = saved[c].registeredAt || null;
        if (Number.isFinite(Number(saved[c].taxRate))) cfg[c].taxRate = Number(saved[c].taxRate);
      }
    });
  } catch (e) { /* sin tabla de settings todavía → defaults */ }
  return cfg;
}

// ── Finance / progress helpers ───────────────────────────────
const FINANCE_FIELDS    = ['deal_value', 'amount_paid', 'currency', 'payment_status', 'project_stage', 'next_followup', 'country', 'tax_amount', 'withholding', 'payment_due'];
const PAYMENT_STATUSES  = ['unpaid', 'deposit', 'partial', 'paid'];
const PROJECT_STAGES    = ['', 'diagnosis', 'design', 'review', 'launch', 'delivered'];
const toMoney = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
};
// True when an error means the finance columns aren't in the DB yet (so the
// CRM keeps working before the SQL migration is run).
const isSchemaError = (err) => {
  if (!err) return false;
  const m = String(err.message || '').toLowerCase();
  return err.code === '42703' || err.code === 'PGRST204' ||
         m.includes('column') || m.includes('schema cache') || m.includes('does not exist');
};
// Build the finance fields from a request body, validated.
// La moneda se deriva del país (Ecuador→USD, Canadá→CAD) para no mezclar.
const financeFromBody = (b) => {
  const country = normCountry(b.country);
  return {
    deal_value:     toMoney(b.deal_value),
    amount_paid:    toMoney(b.amount_paid),
    country,
    currency:       currencyFor(country),
    tax_amount:     toMoney(b.tax_amount),
    withholding:    toMoney(b.withholding),
    payment_status: PAYMENT_STATUSES.includes(b.payment_status) ? b.payment_status : 'unpaid',
    project_stage:  PROJECT_STAGES.includes(b.project_stage) ? b.project_stage : '',
    next_followup:  (b.next_followup && /^\d{4}-\d{2}-\d{2}$/.test(b.next_followup)) ? b.next_followup : null,
    payment_due:    (b.payment_due && /^\d{4}-\d{2}-\d{2}$/.test(b.payment_due)) ? b.payment_due : null
  };
};

// Neutralize PostgREST filter metacharacters before interpolating a
// user-supplied value into an `.or(...)` filter string. Commas, parens,
// asterisks and backslashes can break out of the value context and inject
// extra conditions, so we strip them and cap the length. (This endpoint is
// already admin-only — this is defense in depth.)
function sanitizeFilterValue(str, maxLen = 120) {
  return String(str || "")
    .replace(/[,()*\\%]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

// ── Route handlers ────────────────────────────────────────────

const ALLOWED_SORT_COLS = new Set(['created_at', 'updated_at', 'name', 'email', 'status', 'priority', 'company', 'service', 'source_page']);

async function getLeads(req, res) {
  const { status, priority, service, source_page, country, search, sort = 'created_at', order = 'desc', limit = 50, offset = 0 } = req.query;

  const safeSort = ALLOWED_SORT_COLS.has(sort) ? sort : 'created_at';
  const safeOrder = order === 'asc' ? 'asc' : 'desc';
  const safeLimit  = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 500);
  const safeOffset = Math.max(parseInt(offset, 10) || 0, 0);

  let query = supabase.from('leads').select('*', { count: 'exact' });

  if (status)      query = query.eq('status', status);
  if (country && COUNTRY_CODES.includes(country)) query = query.eq('country', country);
  if (priority)    query = query.eq('priority', priority);
  if (service)     query = query.ilike('service', `%${service}%`);
  if (source_page) query = query.ilike('source_page', `%${source_page}%`);
  if (search) {
    const s = sanitizeFilterValue(search);
    if (s) query = query.or(`name.ilike.%${s}%,email.ilike.%${s}%,company.ilike.%${s}%`);
  }

  query = query
    .order(safeSort, { ascending: safeOrder === 'asc' })
    .range(safeOffset, safeOffset + safeLimit - 1);

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ leads: data, total: count });
}

async function getLead(req, res, id) {
  const { data: lead, error } = await supabase.from('leads').select('*').eq('id', id).single();
  if (error) return res.status(404).json({ error: 'Lead no encontrado' });
  if (req.crmScope && lead.country !== req.crmScope) return res.status(404).json({ error: 'Lead no encontrado' });

  const [{ data: notes }, { data: tasks }] = await Promise.all([
    supabase.from('lead_notes').select('*').eq('lead_id', id).order('created_at', { ascending: false }),
    supabase.from('lead_tasks').select('*').eq('lead_id', id).order('due_date', { ascending: true }),
  ]);

  return res.status(200).json({ lead, notes: notes || [], tasks: tasks || [] });
}

// Create a lead manually from the CRM (e.g. a referral or a client you landed
// yourself). Mirrors the columns the public form writes.
async function createLead(req, res) {
  const b = req.body || {};
  const name  = sanitize(b.name, 100);
  const email = sanitize(b.email, 200) || '';
  if (!name) return res.status(400).json({ error: 'El nombre es obligatorio' });
  if (!email && !sanitize(b.phone, 40) && !sanitize(b.social, 400)) return res.status(400).json({ error: 'Pon un correo, un teléfono o una red social' });
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ error: 'Correo no válido' });

  const statuses   = ['new','contacted','qualified','proposal_sent','won','lost'];
  const priorities = ['cold','warm','hot'];
  const lead = {
    name,
    email,
    phone:   sanitize(b.phone, 40),
    company: sanitize(b.company, 200) || '',
    service: sanitize(b.service, 120) || '',
    plan:    sanitize(b.plan, 120) || '',
    message: sanitize(b.message, 2000) || '',
    source_page: 'manual',
    source_demo: 'crm-manual',
    status:   statuses.includes(b.status) ? b.status : 'new',
    priority: priorities.includes(b.priority) ? b.priority : 'warm',
    social:  sanitize(b.social, 400) || '',
    ip_address: '0.0.0.0',
    user_agent: 'CRM manual entry',
    ...financeFromBody(b)
  };

  let { data, error } = await supabase.from('leads').insert(lead).select().single();
  // If new columns aren't migrated yet, insert the core fields only.
  if (error && isSchemaError(error)) {
    const core = { ...lead };
    [...FINANCE_FIELDS, 'social'].forEach(f => delete core[f]);
    ({ data, error } = await supabase.from('leads').insert(core).select().single());
  }
  if (error) return res.status(500).json({ error: error.message });
  return res.status(201).json({ lead: data });
}

async function updateLead(req, res, id) {
  const allowed = ['assigned_to','company','phone','service','plan'];
  const updates = {};
  const body0 = req.body || {};
  for (const key of allowed) {
    if (body0[key] !== undefined) updates[key] = sanitize(body0[key], 200);
  }
  // Estado y prioridad se pintan como clases CSS en el panel: solo valores conocidos.
  if (body0.status !== undefined) {
    if (!['new','contacted','qualified','proposal_sent','won','lost'].includes(body0.status)) return res.status(400).json({ error: 'Estado inválido' });
    updates.status = body0.status;
  }
  if (body0.priority !== undefined) {
    if (!['cold','warm','hot'].includes(body0.priority)) return res.status(400).json({ error: 'Prioridad inválida' });
    updates.priority = body0.priority;
  }
  // Finance / progress fields (typed + validated)
  const b = req.body || {};
  if (b.deal_value  !== undefined) updates.deal_value  = toMoney(b.deal_value);
  if (b.amount_paid !== undefined) updates.amount_paid = toMoney(b.amount_paid);
  if (b.currency    !== undefined) updates.currency    = (sanitize(b.currency, 8) || 'USD').toUpperCase().slice(0, 8);
  if (b.payment_status !== undefined && PAYMENT_STATUSES.includes(b.payment_status)) updates.payment_status = b.payment_status;
  if (b.project_stage  !== undefined && PROJECT_STAGES.includes(b.project_stage))    updates.project_stage  = b.project_stage;
  if (b.next_followup  !== undefined) updates.next_followup = (b.next_followup && /^\d{4}-\d{2}-\d{2}$/.test(b.next_followup)) ? b.next_followup : null;
  if (b.social !== undefined) updates.social = sanitize(b.social, 400) || '';
  // Nombre y correo editables (p. ej. para usar un correo de prueba al grabar).
  if (b.name !== undefined) { const n = sanitize(b.name, 100); if (!n) return res.status(400).json({ error: 'El nombre no puede quedar vacío' }); updates.name = n; }
  if (b.email !== undefined) {
    const e = String(b.email || '').trim().toLowerCase().slice(0, 200);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return res.status(400).json({ error: 'Correo inválido' });
    updates.email = e;
  }
  // País → fija también la moneda para no mezclar CAD y USD.
  if (b.country      !== undefined) { updates.country = normCountry(b.country); updates.currency = currencyFor(b.country); }
  if (b.tax_amount   !== undefined) updates.tax_amount  = toMoney(b.tax_amount);
  if (b.withholding  !== undefined) updates.withholding = toMoney(b.withholding);
  if (b.payment_due  !== undefined) updates.payment_due = (b.payment_due && /^\d{4}-\d{2}-\d{2}$/.test(b.payment_due)) ? b.payment_due : null;

  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nada que actualizar' });

  let { error } = await supabase.from('leads').update(updates).eq('id', id);
  if (error && isSchemaError(error)) {
    const core = { ...updates };
    [...FINANCE_FIELDS, 'social'].forEach(f => delete core[f]);
    if (Object.keys(core).length) ({ error } = await supabase.from('leads').update(core).eq('id', id));
  }
  if (error) return res.status(500).json({ error: error.message });
  if (updates.status && ['qualified', 'proposal_sent', 'won', 'lost'].includes(updates.status)) await require('../lib/closer-guard.js').recordOutcome(id, updates.status).catch(() => {});
  return res.status(200).json({ success: true });
}

async function addNote(req, res, leadId) {
  const content = sanitize(req.body.content, 2000);
  const author  = sanitize(req.body.author, 100) || 'Admin';
  if (!content) return res.status(400).json({ error: 'La nota no puede estar vacía' });
  const { data, error } = await supabase.from('lead_notes').insert({ lead_id: leadId, content, author }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  return res.status(201).json({ note: data });
}

async function deleteNote(req, res, noteId) {
  const { error } = await supabase.from('lead_notes').delete().eq('id', noteId);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ success: true });
}

async function addTask(req, res, leadId) {
  const title    = sanitize(req.body.title, 300);
  const due_date = req.body.due_date || null;
  if (!title) return res.status(400).json({ error: 'La tarea necesita un título' });
  const { data, error } = await supabase.from('lead_tasks').insert({ lead_id: leadId, title, due_date }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  if (/^📅/.test(title)) await require('../lib/closer-guard.js').recordOutcome(leadId, 'meeting').catch(() => {});
  // Reunión con hora → también en el Google Calendar de Juan (sin invitar al cliente: eso requiere su aprobación).
  let google = null;
  const gcal = require('../lib/gcal.js');
  const startMs = /^📅/.test(title) && due_date ? gcal.titleInstant(title, due_date) : null;
  let sync = true; try { const { data: a } = await supabase.from('crm_settings').select('value').eq('key', 'automations').maybeSingle(); sync = !(a && a.value && a.value.gcalSync === false); } catch {}
  if (startMs && sync) {
    try {
      const { data: lead } = await supabase.from('leads').select('name,company,email,phone').eq('id', leadId).maybeSingle();
      google = await gcal.createEvent(supabase, { summary: `Pittahaya · ${(lead && lead.name) || 'Cliente'}${lead && lead.company && lead.company !== '—' ? ' (' + lead.company + ')' : ''}`,
        description: [title.replace(/^📅\s*/, ''), lead && lead.phone && 'Tel: ' + lead.phone, lead && lead.email && 'Email: ' + lead.email, 'https://www.pittahaya.com/crm/pitta/'].filter(Boolean).join('\n'),
        startMs, minutes: 60, taskId: data.id });
    } catch (e) { console.error('gcal_create', e.message); }
  }
  return res.status(201).json({ task: data, google: google ? { link: google.link, meet: google.meet } : null });
}

async function updateTask(req, res, taskId) {
  const updates = {};
  if (req.body.completed !== undefined) {
    updates.completed = Boolean(req.body.completed);
    updates.completed_at = req.body.completed ? new Date().toISOString() : null;
  }
  if (req.body.title)    updates.title    = sanitize(req.body.title, 300);
  if (req.body.due_date) updates.due_date = req.body.due_date;
  const { error } = await supabase.from('lead_tasks').update(updates).eq('id', taskId);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ success: true });
}

async function deleteTask(req, res, taskId) {
  const { error } = await supabase.from('lead_tasks').delete().eq('id', taskId);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ success: true });
}

// Delete a lead and its related notes/tasks (in case the FK isn't ON DELETE CASCADE).
async function deleteLead(req, res, id) {
  if (!isUuid(id)) return res.status(400).json({ error: 'id de lead inválido' });
  await supabase.from('lead_notes').delete().eq('lead_id', id);
  await supabase.from('lead_tasks').delete().eq('lead_id', id);
  const { error } = await supabase.from('leads').delete().eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  // Lo del closer para ese cliente: secuencia, memoria y borradores pendientes.
  await supabase.from('crm_settings').delete().in('key', ['pitta:seq:' + id, 'pitta:mem:' + id]);
  const { data: pend } = await supabase.from('crm_settings').select('key,value').like('key', 'pitta:pending:%');
  const gone = (pend || []).filter((p) => p.value && p.value.lead_id === id).map((p) => p.key);
  if (gone.length) await supabase.from('crm_settings').delete().in('key', gone);
  return res.status(200).json({ success: true });
}

// ── Expenses ──────────────────────────────────────────────────
const EXPENSE_CATEGORIES = ['software','marketing','contratistas','oficina','impuestos','otros'];
const COST_TYPES = ['direct','operating'];

async function getExpenses(req, res) {
  let q = supabase.from('expenses').select('*').order('expense_date', { ascending: false }).limit(500);
  const month = req.query.month;
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const start = `${month}-01`;
    const d = new Date(start + 'T00:00:00Z');
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    q = q.gte('expense_date', start).lt('expense_date', end);
  }
  if (req.query.country && COUNTRY_CODES.includes(req.query.country)) q = q.eq('country', req.query.country);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ expenses: data || [] });
}

async function createExpense(req, res) {
  const b = req.body || {};
  const label  = sanitize(b.label, 200);
  const amount = toMoney(b.amount);
  if (!label) return res.status(400).json({ error: 'La descripción es obligatoria' });
  if (!(amount > 0)) return res.status(400).json({ error: 'El monto debe ser mayor a 0' });
  const country = normCountry(b.country);
  const expense = {
    label,
    amount,
    category:  EXPENSE_CATEGORIES.includes(b.category) ? b.category : 'otros',
    cost_type: COST_TYPES.includes(b.cost_type) ? b.cost_type : 'operating',
    country,
    currency:  currencyFor(country),
    tax_amount: toMoney(b.tax_amount),
    expense_date: (b.expense_date && /^\d{4}-\d{2}-\d{2}$/.test(b.expense_date)) ? b.expense_date : new Date().toISOString().slice(0, 10),
    recurring: !!b.recurring
  };
  let { data, error } = await supabase.from('expenses').insert(expense).select().single();
  // Si las columnas nuevas aún no están migradas, inserta lo esencial.
  if (error && isSchemaError(error)) {
    const core = { ...expense };
    ['country', 'tax_amount'].forEach(f => delete core[f]);
    ({ data, error } = await supabase.from('expenses').insert(core).select().single());
  }
  if (error) return res.status(500).json({ error: error.message });
  return res.status(201).json({ expense: data });
}

async function updateExpense(req, res, id) {
  const b = req.body || {};
  const updates = {};
  if (b.label !== undefined) { const l = sanitize(b.label, 200); if (l) updates.label = l; }
  if (b.amount !== undefined) updates.amount = toMoney(b.amount);
  if (b.category !== undefined && EXPENSE_CATEGORIES.includes(b.category)) updates.category = b.category;
  if (b.cost_type !== undefined && COST_TYPES.includes(b.cost_type)) updates.cost_type = b.cost_type;
  if (b.expense_date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(b.expense_date)) updates.expense_date = b.expense_date;
  if (b.recurring !== undefined) updates.recurring = !!b.recurring;
  if (b.country !== undefined) { updates.country = normCountry(b.country); updates.currency = currencyFor(b.country); }
  if (b.tax_amount !== undefined) updates.tax_amount = toMoney(b.tax_amount);
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nada que actualizar' });
  let { error } = await supabase.from('expenses').update(updates).eq('id', id);
  if (error && isSchemaError(error)) {
    const core = { ...updates };
    ['country', 'tax_amount'].forEach(f => delete core[f]);
    if (Object.keys(core).length) ({ error } = await supabase.from('expenses').update(core).eq('id', id));
  }
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ success: true });
}

async function deleteExpense(req, res, id) {
  const { error } = await supabase.from('expenses').delete().eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ success: true });
}

// Copy every recurring expense template into the given month (one-click).
// Skips templates that already have a row in that month with the same label,
// so it's safe to press more than once. Copies are non-recurring instances.
async function generateRecurring(req, res) {
  const b = req.body || {};
  const now = new Date();
  const month = (b.month && /^\d{4}-\d{2}$/.test(b.month))
    ? b.month
    : `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const start = `${month}-01`;
  const d = new Date(start + 'T00:00:00Z');
  const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);

  // 1. recurring templates
  const { data: templates, error: tErr } = await supabase
    .from('expenses').select('*').eq('recurring', true);
  if (tErr) return res.status(500).json({ error: tErr.message });
  if (!templates || !templates.length) return res.status(200).json({ created: 0, message: 'No hay gastos recurrentes definidos.' });

  // 2. what already exists that month
  const { data: existing, error: eErr } = await supabase
    .from('expenses').select('label').gte('expense_date', start).lt('expense_date', end);
  if (eErr) return res.status(500).json({ error: eErr.message });
  const have = new Set((existing || []).map(e => String(e.label || '').trim().toLowerCase()));

  const toInsert = templates
    .filter(t => !have.has(String(t.label || '').trim().toLowerCase()))
    .map(t => ({
      label: t.label,
      amount: toMoney(t.amount),
      category: t.category || 'otros',
      cost_type: t.cost_type || 'operating',
      currency: t.currency || 'USD',
      expense_date: start,
      recurring: false
    }));

  if (!toInsert.length) return res.status(200).json({ created: 0, message: 'Todos los gastos recurrentes ya están en este mes.' });
  const { error: iErr } = await supabase.from('expenses').insert(toInsert);
  if (iErr) return res.status(500).json({ error: iErr.message });
  return res.status(200).json({ created: toInsert.length });
}

// Monthly P&L for the last 6 months, split by country (for the trend charts).
async function getMonthly(req, res) {
  const now = new Date();
  const keys = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  // acc[country][monthKey] = { revenue, expenses }
  const acc = {};
  COUNTRY_CODES.forEach(c => { acc[c] = {}; keys.forEach(k => acc[c][k] = { revenue: 0, expenses: 0 }); });
  const scope = req.crmScope; // el contador solo ve su país

  try {
    let { data, error } = await supabase.from('leads').select('amount_paid, country, updated_at');
    if (error && isSchemaError(error)) ({ data } = await supabase.from('leads').select('amount_paid, updated_at'));
    (data || []).forEach(l => {
      const c = acc[normCountry(l.country)] ? normCountry(l.country) : 'ec';
      const k = String(l.updated_at || '').slice(0, 7);
      if (acc[c][k]) acc[c][k].revenue += Number(l.amount_paid) || 0;
    });
  } catch (e) { /* sin datos */ }
  try {
    let { data, error } = await supabase.from('expenses').select('amount, country, expense_date');
    if (error && isSchemaError(error)) ({ data } = await supabase.from('expenses').select('amount, expense_date'));
    (data || []).forEach(e => {
      const c = acc[normCountry(e.country)] ? normCountry(e.country) : 'ec';
      const k = String(e.expense_date || '').slice(0, 7);
      if (acc[c][k]) acc[c][k].expenses += Number(e.amount) || 0;
    });
  } catch (e) { /* sin datos */ }

  const MONTH_ES = ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
  const codes = scope ? [scope] : COUNTRY_CODES;
  const countries = codes.map(c => ({
    code: c, name: COUNTRIES[c].name, flag: COUNTRIES[c].flag, currency: COUNTRIES[c].currency,
    months: keys.map(k => {
      const d = acc[c][k];
      const mi = Number(k.slice(5, 7)) - 1;
      return {
        month: k, label: `${MONTH_ES[mi] || ''} ${k.slice(2, 4)}`,
        revenue:  Math.round(d.revenue * 100) / 100,
        expenses: Math.round(d.expenses * 100) / 100,
        profit:   Math.round((d.revenue - d.expenses) * 100) / 100
      };
    })
  }));
  return res.status(200).json({ countries });
}

// ── Radar fiscal (por país) ──────────────────────────────────
// El reporte que le facilita la vida al contador: por cada país, cuánto
// se cobró (año y rolling 12 meses), impuesto cobrado vs pagado, y qué
// tan cerca está del umbral de "pequeño proveedor" donde toca registrarse.
async function getFiscal(req, res) {
  const now = new Date();
  const yearStart = `${now.getUTCFullYear()}-01-01`;
  const rolling12 = new Date(Date.UTC(now.getUTCFullYear() - 1, now.getUTCMonth(), now.getUTCDate())).toISOString();
  const monthAgo  = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
  const fcfg = await loadFiscalConfig();

  // Base por país desde el config.
  const acc = {};
  COUNTRY_CODES.forEach(c => {
    acc[c] = {
      ...COUNTRIES[c],
      registered: fcfg[c].registered, taxRate: fcfg[c].taxRate, registeredAt: fcfg[c].registeredAt,
      revenueCollected: 0, rolling12Revenue: 0, yearRevenue: 0, revenueThisMonth: 0,
      pipelineValue: 0, outstanding: 0, wonRevenue: 0,
      taxCollected: 0, withholding: 0, taxPaid: 0, taxNet: 0,
      expenses: 0, directCosts: 0, operatingCosts: 0, profit: 0, deals: 0, wonDeals: 0
    };
  });

  // ── Ventas (leads) ──
  try {
    let { data, error } = await supabase.from('leads')
      .select('deal_value, amount_paid, tax_amount, withholding, status, country, updated_at');
    if (error && isSchemaError(error)) {
      // Columnas nuevas sin migrar: cae todo a Ecuador por defecto.
      ({ data } = await supabase.from('leads').select('deal_value, amount_paid, status, updated_at'));
    } else if (error) { throw error; }
    (data || []).forEach(r => {
      const c = acc[normCountry(r.country)] ? normCountry(r.country) : 'ec';
      const ap = Number(r.amount_paid) || 0;
      const dv = Number(r.deal_value) || 0;
      const A = acc[c];
      A.revenueCollected += ap;
      A.taxCollected += Number(r.tax_amount) || 0;
      A.withholding  += Number(r.withholding) || 0;
      if (ap > 0) A.deals++;
      if (r.status === 'won') { A.wonDeals++; A.wonRevenue += dv; A.outstanding += Math.max(0, dv - ap); }
      else if (r.status !== 'lost') { A.pipelineValue += dv; }
      const u = String(r.updated_at || '');
      if (u >= yearStart) A.yearRevenue += ap;
      if (u >= rolling12) A.rolling12Revenue += ap;
      if (u >= monthAgo)  A.revenueThisMonth += ap;
    });
  } catch (e) { /* sin datos de ventas */ }

  // ── Gastos ──
  try {
    let { data, error } = await supabase.from('expenses').select('amount, tax_amount, cost_type, country');
    if (error && isSchemaError(error)) {
      ({ data } = await supabase.from('expenses').select('amount, cost_type'));
    } else if (error) { throw error; }
    (data || []).forEach(e => {
      const c = acc[normCountry(e.country)] ? normCountry(e.country) : 'ec';
      const amt = Number(e.amount) || 0;
      acc[c].expenses += amt;
      acc[c].taxPaid  += Number(e.tax_amount) || 0;
      if (e.cost_type === 'direct') acc[c].directCosts += amt; else acc[c].operatingCosts += amt;
    });
  } catch (e) { /* sin gastos */ }

  // ── Derivados + estado del umbral ──
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const countries = COUNTRY_CODES.map(c => {
    const A = acc[c];
    const roll = round2(A.rolling12Revenue);
    const pct  = A.threshold > 0 ? Math.round(roll / A.threshold * 100) : 0;
    const remaining = Math.max(0, round2(A.threshold - roll));
    const zone = pct >= 100 ? 'over' : pct >= 70 ? 'warning' : 'safe';
    const grossProfit = A.revenueCollected - A.directCosts;
    const netProfit   = grossProfit - A.operatingCosts;
    return {
      code: A.code, name: A.name, flag: A.flag, currency: A.currency,
      taxName: A.taxName, taxRate: A.taxRate, registered: A.registered,
      threshold: A.threshold,
      revenueCollected: round2(A.revenueCollected),
      yearRevenue:      round2(A.yearRevenue),
      rolling12Revenue: roll,
      revenueThisMonth: round2(A.revenueThisMonth),
      pipelineValue:    round2(A.pipelineValue),
      outstanding:      round2(A.outstanding),
      thresholdPct: pct,
      thresholdRemaining: remaining,
      zone,
      taxCollected: round2(A.taxCollected),
      withholding:  round2(A.withholding),
      taxPaid:      round2(A.taxPaid),
      taxNet:       round2(A.taxCollected - A.taxPaid),
      expenses:     round2(A.expenses),
      directCosts:    round2(A.directCosts),
      operatingCosts: round2(A.operatingCosts),
      grossProfit:  round2(grossProfit),
      netProfit:    round2(netProfit),
      profit:       round2(A.revenueCollected - A.expenses),
      deals: A.deals, wonDeals: A.wonDeals
    };
  });

  // El contador solo ve su país.
  const scoped = req.crmScope ? countries.filter(c => c.code === req.crmScope) : countries;
  return res.status(200).json({ countries: scoped, generatedAt: now.toISOString() });
}

// ── Reporte fiscal por período (mes / trimestre / año) ───────
// El "descarga y declara": para un país y un rango de fechas, cuánto
// entró, cuánto impuesto se cobró y se pagó, y el NETO a declarar.
async function getFiscalPeriod(req, res) {
  const country = normCountry(req.query.country);
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  const start = DATE.test(req.query.start) ? req.query.start : `${new Date().getUTCFullYear()}-01-01`;
  const end   = DATE.test(req.query.end)   ? req.query.end   : new Date().toISOString().slice(0, 10);
  const fcfg  = await loadFiscalConfig();
  const cfg   = COUNTRIES[country];
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

  const r = {
    country, name: cfg.name, flag: cfg.flag, currency: cfg.currency, taxName: cfg.taxName,
    taxRate: fcfg[country].taxRate, registered: fcfg[country].registered,
    start, end,
    revenue: 0, taxCollected: 0, withholding: 0,
    taxPaid: 0, expenses: 0, directCosts: 0, operatingCosts: 0,
    netTax: 0, profit: 0, invoices: 0
  };

  // Ingresos (por updated_at, igual convención que el resto del CRM).
  try {
    let { data, error } = await supabase.from('leads')
      .select('amount_paid, tax_amount, withholding, country, updated_at')
      .gte('updated_at', start + 'T00:00:00Z').lt('updated_at', end + 'T23:59:59Z');
    if (error && isSchemaError(error)) {
      ({ data } = await supabase.from('leads').select('amount_paid, updated_at')
        .gte('updated_at', start + 'T00:00:00Z').lt('updated_at', end + 'T23:59:59Z'));
    } else if (error) { throw error; }
    (data || []).forEach(l => {
      if (normCountry(l.country) !== country) return;
      const ap = Number(l.amount_paid) || 0;
      if (ap > 0) r.invoices++;
      r.revenue      += ap;
      r.taxCollected += Number(l.tax_amount) || 0;
      r.withholding  += Number(l.withholding) || 0;
    });
  } catch (e) { /* sin ventas */ }

  // Gastos (por expense_date).
  try {
    let { data, error } = await supabase.from('expenses')
      .select('amount, tax_amount, cost_type, country, expense_date')
      .gte('expense_date', start).lte('expense_date', end);
    if (error && isSchemaError(error)) {
      ({ data } = await supabase.from('expenses').select('amount, cost_type, expense_date')
        .gte('expense_date', start).lte('expense_date', end));
    } else if (error) { throw error; }
    (data || []).forEach(e => {
      if (normCountry(e.country) !== country) return;
      const amt = Number(e.amount) || 0;
      r.expenses += amt;
      r.taxPaid  += Number(e.tax_amount) || 0;
      if (e.cost_type === 'direct') r.directCosts += amt; else r.operatingCosts += amt;
    });
  } catch (e) { /* sin gastos */ }

  r.netTax = r.taxCollected - r.taxPaid;
  r.profit = r.revenue - r.expenses;
  ['revenue','taxCollected','withholding','taxPaid','expenses','directCosts','operatingCosts','netTax','profit']
    .forEach(k => r[k] = round2(r[k]));
  return res.status(200).json(r);
}

// ── Settings fiscales (activar/desactivar impuesto por país) ──
async function getSettings(req, res) {
  const cfg = await loadFiscalConfig();
  const countries = COUNTRY_CODES.map(c => ({
    code: c, name: COUNTRIES[c].name, flag: COUNTRIES[c].flag,
    currency: COUNTRIES[c].currency, taxName: COUNTRIES[c].taxName,
    threshold: COUNTRIES[c].threshold,
    registered: cfg[c].registered, registeredAt: cfg[c].registeredAt, taxRate: cfg[c].taxRate
  }));
  return res.status(200).json({ countries });
}

async function updateSettings(req, res) {
  const b = req.body || {};
  const country = normCountry(b.country);
  const cfg = await loadFiscalConfig();
  if (b.registered !== undefined) {
    cfg[country].registered = !!b.registered;
    cfg[country].registeredAt = b.registered
      ? (/^\d{4}-\d{2}-\d{2}$/.test(b.registeredAt) ? b.registeredAt : new Date().toISOString().slice(0, 10))
      : null;
  }
  if (b.taxRate !== undefined) {
    const t = Number(b.taxRate);
    if (Number.isFinite(t) && t >= 0 && t <= 1) cfg[country].taxRate = Math.round(t * 10000) / 10000;
  }
  const value = {};
  COUNTRY_CODES.forEach(c => { value[c] = cfg[c]; });
  const { error } = await supabase.from('crm_settings')
    .upsert({ key: FISCAL_KEY, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ success: true, country: cfg[country] });
}

// ── Facturas (respaldo contable, guardadas) ──────────────────
const DOC_TYPES = ['factura', 'recibo'];

// Número secuencial por país (EC-000001 / CA-000001), guardado en settings.
async function nextInvoiceNumber(country) {
  const cc = country === 'ca' ? 'CA' : 'EC';
  const key = 'invoice_counters';
  let counters = { ec: 0, ca: 0 };
  try {
    const { data } = await supabase.from('crm_settings').select('value').eq('key', key).single();
    if (data && data.value) counters = { ...counters, ...data.value };
  } catch (e) { /* sin contador todavía */ }
  counters[country] = (Number(counters[country]) || 0) + 1;
  await supabase.from('crm_settings').upsert(
    { key, value: counters, updated_at: new Date().toISOString() }, { onConflict: 'key' });
  return `${cc}-${String(counters[country]).padStart(6, '0')}`;
}

async function createInvoice(req, res) {
  const b = req.body || {};
  const country = normCountry(b.country);
  const cfg = COUNTRIES[country];

  // Ítems: [{desc, qty, price}] — recalculamos montos en el servidor.
  const rawItems = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
  const items = rawItems.map(it => ({
    desc:  sanitize(it && it.desc, 300) || '',
    qty:   Math.max(0, Number(it && it.qty)   || 0),
    price: Math.max(0, Number(it && it.price) || 0)
  })).filter(it => it.desc || it.qty || it.price);
  if (!items.length) return res.status(400).json({ error: 'La factura necesita al menos una línea.' });

  const subtotal = items.reduce((s, it) => s + it.qty * it.price, 0);
  let taxRate = Number(b.tax_rate);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 1) taxRate = 0;
  const taxAmount = subtotal * taxRate;
  const total = subtotal + taxAmount;

  const base = {
    lead_id:        b.lead_id || null,
    country,
    currency:       cfg.currency,
    doc_type:       DOC_TYPES.includes(b.doc_type) ? b.doc_type : 'factura',
    client_name:    sanitize(b.client_name, 200) || '',
    client_company: sanitize(b.client_company, 200) || '',
    client_email:   sanitize(b.client_email, 200) || '',
    client_phone:   sanitize(b.client_phone, 60) || '',
    items,
    subtotal:   toMoney(subtotal),
    tax_name:   cfg.taxName,
    tax_rate:   Math.round(taxRate * 10000) / 10000,
    tax_amount: toMoney(taxAmount),
    total:      toMoney(total),
    amount_paid: toMoney(b.amount_paid),
    notes:      sanitize(b.notes, 1000) || '',
    issue_date: (b.issue_date && /^\d{4}-\d{2}-\d{2}$/.test(b.issue_date)) ? b.issue_date : new Date().toISOString().slice(0, 10),
    status:     ['draft', 'issued', 'paid', 'void'].includes(b.status) ? b.status : 'issued'
  };

  // Inserta con número secuencial; reintenta una vez si choca el unique.
  for (let attempt = 0; attempt < 2; attempt++) {
    const number = await nextInvoiceNumber(country);
    const { data, error } = await supabase.from('invoices').insert({ ...base, number }).select().single();
    if (!error) return res.status(201).json({ invoice: data });
    if (String(error.code) === '23505' && attempt === 0) continue; // número duplicado → reintenta
    if (isSchemaError(error)) return res.status(500).json({ error: 'Falta correr la migración de facturas en Supabase.' });
    return res.status(500).json({ error: error.message });
  }
  return res.status(500).json({ error: 'No se pudo asignar número de factura.' });
}

async function getInvoices(req, res) {
  let q = supabase.from('invoices').select('*').order('issue_date', { ascending: false }).limit(500);
  if (req.query.lead_id) q = q.eq('lead_id', req.query.lead_id);
  if (req.query.country && COUNTRY_CODES.includes(req.query.country)) q = q.eq('country', req.query.country);
  const { data, error } = await q;
  if (error) {
    if (isSchemaError(error)) return res.status(200).json({ invoices: [] });
    return res.status(500).json({ error: error.message });
  }
  return res.status(200).json({ invoices: data || [] });
}

async function getInvoice(req, res, id) {
  const { data, error } = await supabase.from('invoices').select('*').eq('id', id).single();
  if (error) return res.status(404).json({ error: 'Factura no encontrada' });
  // El contador solo ve facturas de su país.
  if (req.crmScope && data.country !== req.crmScope) return res.status(404).json({ error: 'Factura no encontrada' });
  return res.status(200).json({ invoice: data });
}

// ── Cobros y seguimientos (recordatorios) ────────────────────
// Dos listas accionables: saldos por cobrar (con días de atraso vs. la fecha
// de vencimiento) y seguimientos cuya fecha ya llegó. Respeta el país del rol.
function daysDiff(fromISO, toISO) {
  const a = new Date(fromISO + 'T00:00:00Z'), b = new Date(toISO + 'T00:00:00Z');
  return Math.round((b - a) / 86400000);
}
async function getAgenda(req, res) {
  // Reuniones agendadas (📅 pendientes) y canceladas/reprogramadas recientes (❌).
  const since = new Date(Date.now() - 21 * 86400000).toISOString();
  const [up, gone] = await Promise.all([
    supabase.from('lead_tasks').select('id,lead_id,title,due_date,completed,created_at').like('title', '📅%').eq('completed', false).order('due_date', { ascending: true, nullsFirst: false }).limit(200),
    supabase.from('lead_tasks').select('id,lead_id,title,due_date,completed_at').like('title', '❌%').gte('completed_at', since).order('completed_at', { ascending: false }).limit(30)
  ]);
  if (up.error) return res.status(500).json({ error: up.error.message });
  const ids = [...new Set([...(up.data || []), ...(gone.data || [])].map(t => t.lead_id))];
  let leads = [];
  if (ids.length) {
    let q = supabase.from('leads').select('id,name,company,phone,email,country,service').in('id', ids);
    let r = await q;
    if (r.error && isSchemaError(r.error)) r = await supabase.from('leads').select('id,name,company,phone,email,service').in('id', ids);
    leads = r.data || [];
  }
  const byId = Object.fromEntries(leads.map(l => [l.id, l]));
  const scope = req.crmScope || null;
  const pack = t => ({ ...t, lead: byId[t.lead_id] || null });
  const keep = t => t.lead && (!scope || normCountry(t.lead.country) === scope);
  return res.status(200).json({ upcoming: (up.data || []).map(pack).filter(keep), cancelled: (gone.data || []).map(pack).filter(keep) });
}

async function getReminders(req, res) {
  const today = new Date().toISOString().slice(0, 10);
  const cols = 'id,name,email,company,phone,service,country,currency,deal_value,amount_paid,payment_status,status,next_followup,payment_due,updated_at';
  let q = supabase.from('leads').select(cols);
  const scope = req.crmScope || (COUNTRY_CODES.includes(req.query.country) ? req.query.country : null);
  if (scope) q = q.eq('country', scope);

  let { data, error } = await q;
  if (error && isSchemaError(error)) {
    // Sin las columnas nuevas no se puede filtrar por país: el contador
    // (limitado a un país) no recibe nada en vez de ver todos los países.
    if (req.crmScope) return res.status(200).json({ receivables: [], followups: [] });
    ({ data } = await supabase.from('leads').select('id,name,email,company,phone,service,deal_value,amount_paid,payment_status,status,next_followup,updated_at'));
  } else if (error) { return res.status(500).json({ error: error.message }); }

  const receivables = [], followups = [];
  (data || []).forEach(l => {
    if (l.status === 'lost') return;
    const country = normCountry(l.country);
    const dv = Number(l.deal_value) || 0, ap = Number(l.amount_paid) || 0;
    const pending = Math.round((dv - ap) * 100) / 100;
    if (pending > 0.001 && l.payment_status !== 'paid') {
      const due = (l.payment_due && /^\d{4}-\d{2}/.test(l.payment_due)) ? String(l.payment_due).slice(0, 10) : null;
      receivables.push({
        id: l.id, name: l.name, company: l.company, email: l.email, phone: l.phone,
        service: l.service, country, currency: currencyFor(country),
        deal_value: dv, amount_paid: ap, pending, payment_status: l.payment_status,
        payment_due: due,
        overdueDays: due && due < today ? daysDiff(due, today) : 0,
        agingDays: l.updated_at ? Math.max(0, daysDiff(String(l.updated_at).slice(0, 10), today)) : 0
      });
    }
    const nf = (l.next_followup && /^\d{4}-\d{2}-\d{2}/.test(l.next_followup)) ? String(l.next_followup).slice(0, 10) : null;
    if (nf && nf <= today && l.status !== 'won') {
      followups.push({
        id: l.id, name: l.name, company: l.company, service: l.service,
        country, next_followup: nf, overdueDays: daysDiff(nf, today), status: l.status
      });
    }
  });
  receivables.sort((a, b) => (b.overdueDays - a.overdueDays) || (b.pending - a.pending));
  followups.sort((a, b) => a.next_followup < b.next_followup ? -1 : 1);
  return res.status(200).json({ today, receivables, followups });
}

// ── Asistente de seguimiento (IA + automatización) ───────────
// Genera, para un lead, la próxima mejor acción, una cadencia de seguimiento
// y un mensaje listo para enviar. Usa un LLM real si hay LLM_API_KEY; si no,
// un motor de reglas que produce el mismo resultado. Es la prueba viva de la
// automatización con IA que vende Pittahaya.
const STATUS_ES = { new:'nuevo', contacted:'contactado', qualified:'calificado', proposal_sent:'propuesta enviada', won:'ganado', lost:'perdido' };

function buildFollowupContext(lead) {
  const now = Date.now();
  const days = (d) => d ? Math.max(0, Math.round((now - new Date(d).getTime()) / 86400000)) : null;
  const dv = Number(lead.deal_value) || 0, ap = Number(lead.amount_paid) || 0;
  return {
    lang: lead.country === 'ca' ? 'en' : 'es',
    firstName: String(lead.name || '').trim().split(/\s+/)[0] || (lead.country === 'ca' ? 'there' : 'hola'),
    daysSinceCreated: days(lead.created_at),
    daysSinceUpdated: days(lead.updated_at),
    pending: Math.round((dv - ap) * 100) / 100,
    dealValue: dv, currency: lead.currency || (lead.country === 'ca' ? 'CAD' : 'USD'),
    service: lead.service || '', status: lead.status || 'new', stage: lead.project_stage || '',
    paymentStatus: lead.payment_status || 'unpaid'
  };
}

// Motor de reglas: elige la mejor jugada según el estado real del lead.
function rulesFollowup(lead, ctx) {
  const es = ctx.lang === 'es';
  const money = (n) => '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const svc = ctx.service || (es ? 'tu proyecto' : 'your project');
  const N = ctx.firstName;
  let urgency = 'medium', nextAction, reasoning, cadence = [];

  if (lead.status === 'won' && ctx.pending > 0.01) {
    urgency = 'high';
    nextAction = es ? `Cobrar el saldo pendiente de ${money(ctx.pending)} ${ctx.currency}` : `Collect the outstanding ${money(ctx.pending)} ${ctx.currency}`;
    reasoning = es ? `Cliente ganado con saldo por cobrar y ${ctx.daysSinceUpdated ?? 0} días sin movimiento.` : `Won client with a balance due and ${ctx.daysSinceUpdated ?? 0} days without movement.`;
    cadence = [
      { day: 0, channel: 'whatsapp', goal: es ? 'Recordatorio amable de pago' : 'Friendly payment reminder',
        message: es ? `Hola ${N}, un recordatorio del saldo de ${money(ctx.pending)} ${ctx.currency} por ${svc}. ¿Te paso los datos de pago?` : `Hi ${N}, a quick reminder about the ${money(ctx.pending)} ${ctx.currency} balance for ${svc}. Want me to resend the payment details?` },
      { day: 3, channel: 'email', goal: es ? 'Reenviar factura + datos' : 'Resend invoice + details',
        message: es ? `Hola ${N}, te reenvío la factura con los datos de pago. Cualquier duda, con gusto te ayudo.` : `Hi ${N}, resending the invoice with payment details. Happy to help with any questions.` },
      { day: 7, channel: 'call', goal: es ? 'Llamada breve de cierre' : 'Short closing call',
        message: es ? `Llamar para confirmar fecha de pago.` : `Call to confirm a payment date.` }
    ];
  } else if (lead.status === 'proposal_sent') {
    urgency = (ctx.daysSinceUpdated ?? 0) >= 3 ? 'high' : 'medium';
    nextAction = es ? 'Dar seguimiento a la propuesta enviada' : 'Follow up on the sent proposal';
    reasoning = es ? `Propuesta enviada hace ${ctx.daysSinceUpdated ?? 0} días sin respuesta.` : `Proposal sent ${ctx.daysSinceUpdated ?? 0} days ago with no reply.`;
    cadence = [
      { day: 0, channel: 'whatsapp', goal: es ? 'Confirmar que la recibió' : 'Confirm they received it',
        message: es ? `Hola ${N}, ¿pudiste revisar la propuesta de ${svc}? Me encantaría resolver cualquier duda.` : `Hi ${N}, did you get a chance to review the ${svc} proposal? Happy to clear up any questions.` },
      { day: 2, channel: 'email', goal: es ? 'Aportar valor / caso' : 'Add value / a case',
        message: es ? `Hola ${N}, te comparto un ejemplo de un proyecto similar por si ayuda a decidir.` : `Hi ${N}, sharing a similar project example in case it helps you decide.` },
      { day: 5, channel: 'whatsapp', goal: es ? 'Crear urgencia suave' : 'Gentle urgency',
        message: es ? `Hola ${N}, sigo con un cupo disponible esta semana para arrancar ${svc}. ¿Avanzamos?` : `Hi ${N}, I still have a slot this week to start ${svc}. Shall we move forward?` }
    ];
  } else if (lead.status === 'new' || lead.status === 'contacted' || lead.status === 'qualified') {
    urgency = (ctx.daysSinceCreated ?? 0) >= 2 ? 'high' : 'medium';
    nextAction = es ? 'Primer contacto rápido y personal' : 'Fast, personal first touch';
    reasoning = es ? `Lead ${STATUS_ES[lead.status]} de hace ${ctx.daysSinceCreated ?? 0} días — la velocidad de respuesta define la conversión.` : `${lead.status} lead from ${ctx.daysSinceCreated ?? 0} days ago — response speed drives conversion.`;
    cadence = [
      { day: 0, channel: 'whatsapp', goal: es ? 'Romper el hielo' : 'Break the ice',
        message: es ? `Hola ${N}, soy de Pittahaya. Vi tu interés en ${svc}. ¿Cuál es el objetivo principal que buscas?` : `Hi ${N}, this is Pittahaya. I saw your interest in ${svc}. What's the main goal you're after?` },
      { day: 1, channel: 'email', goal: es ? 'Enviar diagnóstico/propuesta' : 'Send diagnosis/proposal',
        message: es ? `Hola ${N}, te preparé un diagnóstico rápido para ${svc}. ¿Te va una llamada de 15 min?` : `Hi ${N}, I put together a quick diagnosis for ${svc}. Up for a 15-min call?` },
      { day: 4, channel: 'whatsapp', goal: es ? 'Reintento con prueba social' : 'Retry with social proof',
        message: es ? `Hola ${N}, te dejo un caso de un cliente parecido. ¿Lo vemos juntos?` : `Hi ${N}, here's a case from a similar client. Want to go through it together?` }
    ];
  } else {
    urgency = 'low';
    nextAction = es ? 'Reactivar o pedir testimonio' : 'Re-engage or ask for a testimonial';
    reasoning = es ? 'Sin acción urgente pendiente; buen momento para nutrir la relación.' : 'No urgent action pending; a good moment to nurture the relationship.';
    cadence = [
      { day: 0, channel: 'email', goal: es ? 'Reconectar con valor' : 'Reconnect with value',
        message: es ? `Hola ${N}, ¿cómo va todo con ${svc}? Si necesitas una mejora o mantenimiento, aquí estoy.` : `Hi ${N}, how's everything going with ${svc}? If you need an upgrade or maintenance, I'm here.` }
    ];
  }
  return { source: 'rules', language: ctx.lang, urgency, nextAction, reasoning, cadence, draftMessage: cadence[0] ? cadence[0].message : '' };
}

// Plan de seguimiento con el cerebro del closer (Claude). Devuelve null si no hay
// clave, la AI está apagada o falla → el CRM usa el plan por reglas.
async function llmFollowup(lead, ctx) {
  if (!process.env.LLM_API_KEY) return null;
  const { pittaEnabled } = require('../lib/pitta-agent.js');
  if (!(await pittaEnabled())) return null;
  const brain = require('../lib/closer-brain.js');
  const step = { type: 'object', additionalProperties: false, required: ['day', 'channel', 'goal', 'message'], properties: { day: { type: 'integer' }, channel: { type: 'string', enum: ['whatsapp', 'email', 'call'] }, goal: { type: 'string' }, message: { type: 'string' } } };
  const schema = { type: 'object', additionalProperties: false, required: ['urgency', 'nextAction', 'reasoning', 'cadence'], properties: { urgency: { type: 'string', enum: ['high', 'medium', 'low'] }, nextAction: { type: 'string' }, reasoning: { type: 'string' }, cadence: { type: 'array', items: step } } };
  const mem = await brain.getMemory(lead.id).catch(() => null);
  const out = await brain.callClaude({ model: brain.MODEL(), schema,
    system: brain.CLOSER_RULES + `\n\nNow plan the next 2–4 touches for this client (day offsets from today, channel, goal, ready-to-send message). Write in ${ctx.lang === 'en' ? 'English' : 'Spanish'}.`,
    user: JSON.stringify({ client: { name: lead.name, firstName: ctx.firstName, service: ctx.service, stage: ctx.stage, payment: ctx.paymentStatus, value: ctx.dealValue, currency: ctx.currency, pending: ctx.pending, daysSinceCreated: ctx.daysSinceCreated, daysSinceUpdated: ctx.daysSinceUpdated, country: lead.country }, memory: mem }) });
  const parsed = out && out.json;
  if (!parsed || !Array.isArray(parsed.cadence)) return null;
  return {
    source: 'ai', language: ctx.lang, urgency: parsed.urgency,
    nextAction: String(parsed.nextAction || '').slice(0, 300),
    reasoning: String(parsed.reasoning || '').slice(0, 500),
    cadence: parsed.cadence.slice(0, 5).map(s => ({ day: Number(s.day) || 0, channel: s.channel, goal: String(s.goal || '').slice(0, 120), message: String(s.message || '').slice(0, 800) })),
    draftMessage: parsed.cadence[0] ? String(parsed.cadence[0].message || '').slice(0, 800) : ''
  };
}

// Piloto automático: correr el auto-envío ahora (botón admin del CRM) y
// leer/cambiar el interruptor global.
async function runFollowupsNow(req, res) {
  const g = require('../lib/closer-guard.js');
  return res.status(200).json(await g.runFollowups({ dryRun: !!(req.body && req.body.dryRun) }));
}
// Panorama completo del piloto automático para el panel de control.
async function getAutopilotStats(req, res) {
  const { CADENCE_DAYS } = require('../lib/followup');
  const DAY = 86400000;
  const ENROLL_WINDOW = 14;   // días en que un lead sigue en cadencia
  const now = Date.now();

  // ¿Encendido?
  let enabled = true;
  try {
    const { data } = await supabase.from('crm_settings').select('value').eq('key', 'autopilot').single();
    if (data && data.value && data.value.enabled === false) enabled = false;
  } catch (e) {}

  // Leads de los últimos 60 días (ventana de visualización).
  const since = new Date(now - 60 * DAY).toISOString();
  let leads = [];
  try {
    const { data, error } = await supabase.from('leads')
      .select('id,name,email,service,country,source_page,status,created_at,followups_sent,autofollow,last_followup_at')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw error;
    leads = data || [];
  } catch (e) {
    return res.status(200).json({ ok: false, enabled, error: String(e.message || e).slice(0, 200), cadence: CADENCE_DAYS, stats: {}, upcoming: [], recent: [] });
  }

  let enrolled = 0, completed = 0, sentTotal = 0, dueNow = 0, optedOut = 0, sentThisWeek = 0;
  const upcoming = [], recent = [];
  const weekAgo = now - 7 * DAY;

  for (const l of leads) {
    const idx = Number(l.followups_sent) || 0;
    sentTotal += idx;
    const active = !['won', 'lost'].includes(l.status);
    const inWindow = (now - new Date(l.created_at).getTime()) <= ENROLL_WINDOW * DAY;
    if (l.autofollow === false) optedOut++;
    if (l.last_followup_at && new Date(l.last_followup_at).getTime() >= weekAgo) sentThisWeek++;

    if (idx >= CADENCE_DAYS.length) {
      completed++;
    } else if (active && inWindow) {
      const dueAt = new Date(l.created_at).getTime() + CADENCE_DAYS[idx] * DAY;
      const paused = l.autofollow === false;
      if (paused) {
        // En pausa pero aún en ventana: lo mostramos para poder reanudar.
        upcoming.push({ id: l.id, name: l.name, email: l.email, country: l.country, step: idx + 1, totalSteps: CADENCE_DAYS.length, dueAt: new Date(dueAt).toISOString(), overdue: false, paused: true });
      } else {
        enrolled++;
        const overdue = now >= dueAt;
        if (overdue) dueNow++;
        upcoming.push({ id: l.id, name: l.name, email: l.email, country: l.country, step: idx + 1, totalSteps: CADENCE_DAYS.length, dueAt: new Date(dueAt).toISOString(), overdue, paused: false });
      }
    }

    if (l.last_followup_at) {
      recent.push({ id: l.id, name: l.name, email: l.email, country: l.country, step: idx, at: l.last_followup_at });
    }
  }

  // Activos primero (por fecha), luego los pausados.
  upcoming.sort((a, b) => (a.paused - b.paused) || (new Date(a.dueAt) - new Date(b.dueAt)));
  recent.sort((a, b) => new Date(b.at) - new Date(a.at));

  // Gráfica de enviados por día + actividad reciente EXACTA (desde el log).
  // Si la tabla followup_log aún no existe, degrada: perDay vacío y recent por last_followup_at.
  let perDay = [];
  const days = 14;
  for (let i = days - 1; i >= 0; i--) perDay.push({ date: new Date(now - i * DAY).toISOString().slice(0, 10), count: 0 });
  let logRecent = null;
  try {
    const since14 = new Date(now - days * DAY).toISOString();
    const { data: log, error } = await supabase.from('followup_log')
      .select('lead_id,name,email,country,step,sent_at')
      .gte('sent_at', since14).order('sent_at', { ascending: false }).limit(600);
    if (error) throw error;
    const idxByDate = {}; perDay.forEach((d, i) => { idxByDate[d.date] = i; });
    for (const row of (log || [])) {
      const k = new Date(row.sent_at).toISOString().slice(0, 10);
      if (k in idxByDate) perDay[idxByDate[k]].count++;
    }
    logRecent = (log || []).slice(0, 25).map(x => ({ id: x.lead_id, name: x.name, email: x.email, country: x.country, step: x.step, at: x.sent_at }));
  } catch (e) { /* tabla no migrada: usamos el fallback */ }

  return res.status(200).json({
    ok: true,
    enabled,
    cadence: CADENCE_DAYS,
    stats: { enrolled, completed, sentTotal, sentThisWeek, dueNow, optedOut, considered: leads.length },
    upcoming: upcoming.slice(0, 40),
    recent: (logRecent || recent).slice(0, 25),
    perDay
  });
}

// ── Documentos del cliente (facturas, contratos, propuestas…) ──
// Bucket PRIVADO de Supabase Storage. Nada es público: subir y descargar se
// hace con URLs firmadas de vida corta que solo emite este API (solo admin).
// Ruta: <leadId>/<timestamp>__<categoría>__<nombre-seguro>
const FILES_BUCKET = 'client-files';
const FILE_CATS = ['invoice', 'contract', 'proposal', 'receipt', 'id', 'other'];
const FILE_EXT_OK = ['pdf','png','jpg','jpeg','webp','heic','gif','doc','docx','xls','xlsx','csv','txt','ppt','pptx','zip'];
const FILE_MAX_BYTES = 20 * 1024 * 1024;
let filesBucketReady = false;

async function ensureFilesBucket() {
  if (filesBucketReady) return;
  const { data } = await supabase.storage.getBucket(FILES_BUCKET);
  if (!data) {
    const { error } = await supabase.storage.createBucket(FILES_BUCKET, { public: false, fileSizeLimit: FILE_MAX_BYTES });
    if (error && !/exist/i.test(error.message || '')) throw error;
  }
  filesBucketReady = true;
}
function safeFileName(name) {
  const base = String(name || 'archivo').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+/, '').slice(-120);
  return base || 'archivo';
}
// La ruta debe pertenecer al lead y no tener trucos de directorio.
function validLeadPath(leadId, path) {
  return isUuid(leadId) && typeof path === 'string' && path.startsWith(leadId + '/') &&
    !path.includes('..') && /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/i.test(path);
}
function parseFileEntry(leadId, item) {
  const m = /^(\d+)__([a-z]+)__(.+)$/.exec(item.name) || [];
  return {
    path: `${leadId}/${item.name}`,
    name: m[3] || item.name,
    category: FILE_CATS.includes(m[2]) ? m[2] : 'other',
    uploaded_at: m[1] ? new Date(Number(m[1])).toISOString() : (item.created_at || null),
    size: (item.metadata && item.metadata.size) || 0,
    mime: (item.metadata && item.metadata.mimetype) || ''
  };
}

async function listLeadFiles(req, res, leadId) {
  if (!isUuid(leadId)) return res.status(400).json({ error: 'id de lead inválido' });
  await ensureFilesBucket();
  const { data, error } = await supabase.storage.from(FILES_BUCKET).list(leadId, { limit: 200, sortBy: { column: 'name', order: 'desc' } });
  if (error) return res.status(500).json({ error: error.message });
  const files = (data || []).filter(f => f.name && f.id).map(f => parseFileEntry(leadId, f));
  return res.status(200).json({ files });
}

async function signFileUpload(req, res) {
  const b = req.body || {};
  const leadId = b.lead_id;
  if (!isUuid(leadId)) return res.status(400).json({ error: 'id de lead inválido' });
  const cat = FILE_CATS.includes(b.category) ? b.category : 'other';
  const name = safeFileName(b.name);
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (!FILE_EXT_OK.includes(ext)) return res.status(400).json({ error: 'Tipo de archivo no permitido (' + ext + ').' });
  const size = Number(b.size) || 0;
  if (size <= 0 || size > FILE_MAX_BYTES) return res.status(400).json({ error: 'El archivo debe pesar menos de 20 MB.' });
  // El lead debe existir.
  const { data: lead } = await supabase.from('leads').select('id').eq('id', leadId).maybeSingle();
  if (!lead) return res.status(404).json({ error: 'Lead no encontrado' });
  await ensureFilesBucket();
  const path = `${leadId}/${Date.now()}__${cat}__${name}`;
  const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUploadUrl(path);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ path, signedUrl: data.signedUrl });
}

async function signFileDownload(req, res) {
  const { lead_id: leadId, path } = req.query;
  if (!validLeadPath(leadId, path)) return res.status(400).json({ error: 'Ruta inválida' });
  const nice = parseFileEntry(leadId, { name: path.slice(leadId.length + 1) }).name;
  const { data, error } = await supabase.storage.from(FILES_BUCKET).createSignedUrl(path, 120, { download: req.query.dl === '1' ? nice : false });
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ url: data.signedUrl });
}

async function deleteLeadFile(req, res) {
  const b = { ...(req.query || {}), ...(req.body || {}) };
  if (!validLeadPath(b.lead_id, b.path)) return res.status(400).json({ error: 'Ruta inválida' });
  const { error } = await supabase.storage.from(FILES_BUCKET).remove([b.path]);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true });
}

// Pausar/reanudar el seguimiento automático de UN lead (desde el panel).
async function setLeadAutofollow(req, res) {
  const id = req.query.id || (req.body && req.body.id);
  const autofollow = !(req.body && req.body.autofollow === false);
  if (!isUuid(id)) return res.status(400).json({ error: 'id de lead inválido' });
  const { error } = await supabase.from('leads').update({ autofollow }).eq('id', id);
  if (error) return res.status(500).json({ error: error.message });
  return res.status(200).json({ ok: true, id, autofollow });
}

async function getAutopilot(req, res) {
  const g = require('../lib/closer-guard.js');
  return res.status(200).json(await g.autopilot());
}
async function setAutopilot(req, res) {
  const g = require('../lib/closer-guard.js');
  const cur = await g.getSetting('autopilot', {});
  const b = req.body || {}, next = { ...cur };
  if (typeof b.enabled === 'boolean') next.enabled = b.enabled;
  if (typeof b.approve === 'boolean') next.approve = b.approve;
  await g.setSetting('autopilot', next);
  await g.log({ kind: 'ajuste', result: `piloto ${next.enabled === false ? 'en pausa' : 'encendido'} · aprobar follow ups ${next.approve === false ? 'no' : 'sí'}` });
  return res.status(200).json(await g.autopilot());
}
// Registro de envíos y lista de bajas, para el panel Automático.
async function getSendLog(req, res) {
  const g = require('../lib/closer-guard.js');
  const [log, sup] = await Promise.all([g.getSetting('pitta:sendlog', { items: [] }), g.getSetting('pitta:suppress', { list: {} })]);
  const rows = (await supabase.from('crm_settings').select('key,value').or('key.like.pitta:pending:%,key.like.pitta:seq:%')).data || [];
  const pending = rows.filter((r) => r.key.startsWith('pitta:pending:') && r.value).map((r) => ({ id: r.key.slice(14), ...r.value })).sort((a, b) => String(a.created).localeCompare(String(b.created)));
  const ids = rows.filter((r) => r.key.startsWith('pitta:seq:')).map((r) => r.key.slice(10));
  const { data: ls } = ids.length ? await supabase.from('leads').select('id,name').in('id', ids) : { data: [] };
  const nm = Object.fromEntries((ls || []).map((l) => [l.id, l.name]));
  const seqs = rows.filter((r) => r.key.startsWith('pitta:seq:')).map((r) => {
    const s = r.value || {}, sent = (s.touches || []).filter((t) => t.kind === 'followup' && t.status === 'sent').length;
    const next = !s.stopped && sent < g.FU_DAYS.length ? new Date(new Date(s.anchorAt).getTime() + g.FU_DAYS[sent] * 86400000).toISOString() : null;
    return { id: r.key.slice(10), name: nm[r.key.slice(10)] || 'Cliente', anchorAt: s.anchorAt, sent, total: g.FU_DAYS.length, next, stopped: s.stopped || null };
  }).sort((a, b) => (a.stopped ? 1 : 0) - (b.stopped ? 1 : 0) || String(a.next).localeCompare(String(b.next)));
  const results = await g.outcomeStats().catch(() => null);
  return res.status(200).json({ pending, seqs, results, items: (log.items || []).slice(0, 120), suppressed: Object.entries(sup.list || {}).map(([email, v]) => ({ email, ...v })) });
}

async function getAiFollowup(req, res, id) {
  const { data: lead, error } = await supabase.from('leads').select('*').eq('id', id).single();
  if (error || !lead) return res.status(404).json({ error: 'Lead no encontrado' });
  const ctx = buildFollowupContext(lead);
  const ai = await llmFollowup(lead, ctx);
  const plan = ai || rulesFollowup(lead, ctx);
  return res.status(200).json({ plan, aiEnabled: !!process.env.LLM_API_KEY });
}

async function getMetrics(req, res) {
  const now = new Date();
  const weekAgo = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString();
  const monthAgo = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [
    { count: total },
    { count: newThisWeek },
    { count: hot },
    { count: won },
    { count: totalClosed },
    { data: byStatus },
    { data: byPriority },
    { data: byService },
    { data: bySource },
    { data: recentLeads },
  ] = await Promise.all([
    supabase.from('leads').select('id', { count: 'exact', head: true }),
    supabase.from('leads').select('id', { count: 'exact', head: true }).gte('created_at', weekAgo),
    supabase.from('leads').select('id', { count: 'exact', head: true }).eq('priority', 'hot'),
    supabase.from('leads').select('id', { count: 'exact', head: true }).eq('status', 'won'),
    supabase.from('leads').select('id', { count: 'exact', head: true }).in('status', ['won', 'lost']),
    supabase.from('leads').select('status').gte('created_at', monthAgo),
    supabase.from('leads').select('priority').gte('created_at', monthAgo),
    supabase.from('leads').select('service').not('service', 'is', null).gte('created_at', monthAgo),
    supabase.from('leads').select('source_page').not('source_page', 'is', null).gte('created_at', monthAgo),
    supabase.from('leads').select('id,name,email,company,service,status,priority,created_at').order('created_at', { ascending: false }).limit(5),
  ]);

  // Aggregate
  const statusCounts = {};
  (byStatus || []).forEach(r => { statusCounts[r.status] = (statusCounts[r.status] || 0) + 1; });

  const priorityCounts = {};
  (byPriority || []).forEach(r => { priorityCounts[r.priority] = (priorityCounts[r.priority] || 0) + 1; });

  const serviceCounts = {};
  (byService || []).forEach(r => {
    if (r.service) serviceCounts[r.service] = (serviceCounts[r.service] || 0) + 1;
  });

  const sourceCounts = {};
  (bySource || []).forEach(r => {
    const page = r.source_page?.split('?')[0]?.split('#')[0] || 'Desconocido';
    sourceCounts[page] = (sourceCounts[page] || 0) + 1;
  });

  const topService = Object.entries(serviceCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || '—';
  const conversionRate = totalClosed > 0 ? Math.round((won / totalClosed) * 100) : 0;

  // ── Financial aggregates (graceful: zeros if the columns aren't migrated) ──
  const finance = {
    revenueCollected: 0,  // total actually received (sum amount_paid)
    pipelineValue: 0,     // sum deal_value of open leads (not won/lost)
    outstanding: 0,       // owed by won clients (deal_value - amount_paid)
    wonRevenue: 0,        // sum deal_value of won
    revenueThisMonth: 0,  // amount_paid on leads updated this month
    avgDeal: 0,
    currency: 'USD'
  };
  try {
    const { data: money, error: moneyErr } =
      await supabase.from('leads').select('deal_value, amount_paid, status, currency, updated_at');
    if (moneyErr) throw moneyErr;
    let wonCount = 0;
    (money || []).forEach(r => {
      const dv = Number(r.deal_value) || 0;
      const ap = Number(r.amount_paid) || 0;
      finance.revenueCollected += ap;
      if (r.status === 'won') { finance.wonRevenue += dv; finance.outstanding += Math.max(0, dv - ap); wonCount++; }
      else if (r.status !== 'lost') { finance.pipelineValue += dv; }
      if (r.updated_at && r.updated_at >= monthAgo) finance.revenueThisMonth += ap;
      if (r.currency) finance.currency = r.currency;
    });
    finance.avgDeal = wonCount > 0 ? Math.round((finance.wonRevenue / wonCount) * 100) / 100 : 0;
    ['revenueCollected','pipelineValue','outstanding','wonRevenue','revenueThisMonth']
      .forEach(k => finance[k] = Math.round(finance[k] * 100) / 100);
  } catch (e) {
    // Finance columns not migrated yet — leave zeros. (Not an error for the dashboard.)
  }

  // ── P&L: revenue vs expenses → gross & net profit ──
  const pnl = {
    revenue: finance.revenueCollected,
    directCosts: 0, operatingCosts: 0,
    grossProfit: 0, netProfit: 0,
    expensesTotal: 0, expensesThisMonth: 0,
    byCategory: {}
  };
  try {
    const { data: exp, error: expErr } = await supabase.from('expenses').select('amount, cost_type, category, expense_date');
    if (expErr) throw expErr;
    const mm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-01`;
    (exp || []).forEach(e => {
      const amt = Number(e.amount) || 0;
      pnl.expensesTotal += amt;
      if (e.cost_type === 'direct') pnl.directCosts += amt; else pnl.operatingCosts += amt;
      const cat = e.category || 'otros';
      pnl.byCategory[cat] = (pnl.byCategory[cat] || 0) + amt;
      if (e.expense_date && String(e.expense_date) >= mm) pnl.expensesThisMonth += amt;
    });
    pnl.grossProfit = pnl.revenue - pnl.directCosts;
    pnl.netProfit   = pnl.grossProfit - pnl.operatingCosts;
    ['directCosts','operatingCosts','grossProfit','netProfit','expensesTotal','expensesThisMonth']
      .forEach(k => pnl[k] = Math.round(pnl[k] * 100) / 100);
  } catch (e) { /* expenses table not migrated yet */ }

  return res.status(200).json({
    total,
    newThisWeek,
    hot,
    conversionRate,
    topService,
    statusCounts,
    priorityCounts,
    serviceCounts,
    sourceCounts,
    recentLeads: recentLeads || [],
    finance,
    pnl,
  });
}

async function exportCSV(req, res) {
  let q = supabase.from('leads').select('*').order('created_at', { ascending: false });
  if (req.query.country && COUNTRY_CODES.includes(req.query.country)) q = q.eq('country', req.query.country);
  const { data, error } = await q;

  if (error) return res.status(500).json({ error: error.message });

  const headers = ['id','created_at','country','name','email','phone','company','service','plan','message','source_page','source_demo','status','priority','social','deal_value','amount_paid','tax_amount','withholding','currency','payment_status','project_stage','next_followup','utm_source','utm_medium','utm_campaign'];
  const escape = (v) => {
    if (v == null) return '';
    let s = String(v);
    // Un nombre como "=HYPERLINK(...)" enviado desde el formulario público se
    // ejecutaría como fórmula al abrir el CSV: se antepone un apóstrofo.
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    s = s.replace(/"/g, '""');
    return /[",\n\r]/.test(s) ? `"${s}"` : s;
  };
  const csv = [
    headers.join(','),
    ...(data || []).map(row => headers.map(h => escape(row[h])).join(','))
  ].join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="pittahaya-leads-${new Date().toISOString().slice(0,10)}.csv"`);
  return res.status(200).send('\uFEFF' + csv); // BOM for Excel UTF-8
}


// ══════════════════════════════════════════════════════════════
// PITTA — asistente del negocio (resumen del día, olvidados, preguntas)
// ══════════════════════════════════════════════════════════════
const ACTIVE = ['new', 'contacted', 'qualified', 'proposal_sent'];
const FORGET_DAYS = { new: 1, contacted: 4, qualified: 5, proposal_sent: 4 };
const DAYMS = 86400000;

async function pittaFacts() {
  const now = Date.now();
  const since60 = new Date(now - 60 * DAYMS).toISOString();
  const [{ data: leads }, { data: notes }, { data: tasks }] = await Promise.all([
    supabase.from('leads').select('*').order('created_at', { ascending: false }).limit(600),
    supabase.from('lead_notes').select('lead_id,created_at,content').gte('created_at', since60).order('created_at', { ascending: false }).limit(2000),
    supabase.from('lead_tasks').select('lead_id,title,due_date,completed').eq('completed', false).limit(1000)
  ]);
  const L = leads || [];
  const lastNote = {}; (notes || []).forEach(n => { if (!lastNote[n.lead_id]) lastNote[n.lead_id] = n; });
  const name = Object.fromEntries(L.map(l => [l.id, l.name]));
  const lastTouch = (l) => Math.max(...[l.updated_at, l.created_at, l.last_followup_at, lastNote[l.id] && lastNote[l.id].created_at].filter(Boolean).map(d => new Date(d).getTime()));
  const forgotten = L.filter(l => ACTIVE.includes(l.status)).map(l => ({ l, days: Math.floor((now - lastTouch(l)) / DAYMS) }))
    .filter(x => x.days >= (FORGET_DAYS[x.l.status] || 4))
    .sort((a, b) => (Number(b.l.deal_value) || 0) - (Number(a.l.deal_value) || 0) || b.days - a.days)
    .slice(0, 12)
    .map(({ l, days }) => ({ id: l.id, name: l.name, company: l.company, status: l.status, country: l.country, days, deal_value: Number(l.deal_value) || 0, phone: l.phone, email: l.email, service: l.service, last_note: lastNote[l.id] ? String(lastNote[l.id].content).slice(0, 160) : null }));
  const today = new Date().toISOString().slice(0, 10), tomorrow = new Date(now + DAYMS).toISOString().slice(0, 10);
  const meetings = (tasks || []).filter(t => /^📅/.test(t.title || '') && t.due_date && t.due_date >= today && t.due_date <= tomorrow)
    .map(t => ({ lead_id: t.lead_id, name: name[t.lead_id] || '', title: t.title, date: t.due_date }));
  const new24 = L.filter(l => now - new Date(l.created_at) < DAYMS);
  const uncontacted = L.filter(l => l.status === 'new');
  const owed = L.filter(l => l.status === 'won' && (Number(l.deal_value) || 0) > (Number(l.amount_paid) || 0))
    .map(l => ({ id: l.id, name: l.name, pending: (Number(l.deal_value) || 0) - (Number(l.amount_paid) || 0), currency: l.currency || (l.country === 'ca' ? 'CAD' : 'USD'), due: l.payment_due }));
  const pipeline = L.filter(l => ['qualified', 'proposal_sent'].includes(l.status)).reduce((a, l) => a + (Number(l.deal_value) || 0), 0);
  return { leads: L, forgotten, meetings, new24: new24.map(l => ({ id: l.id, name: l.name, service: l.service, country: l.country })), uncontacted: uncontacted.length, owed, pipeline, total: L.length };
}

async function pittaLLM(system, user, maxTokens = 1500, model = process.env.PITTA_FAST_MODEL || 'claude-haiku-5-5') {
  const out = await require('../lib/closer-brain.js').callClaude({ model, system, user, maxTokens, effort: 'low' });
  if (out.error) { if (out.error !== 'no_key') console.error('pitta_llm', out.error); return null; }
  return String(out.text || '').trim() || null;
}

const PITTA_SYS = (lang) => `You are PITTA, the private AI chief of staff of Juan, founder of Pittahaya (custom websites that bring clients, and AI receptionists; clients in Ecuador and Canada; Juan lives in Vancouver). Speak like a calm, sharp, warm butler-strategist (think J.A.R.V.I.S.): concise, confident, specific names and numbers, never generic. Reply ONLY in ${lang === 'en' ? 'English' : 'Spanish'}. No markdown, no lists with symbols, no emojis. Never invent facts beyond the data given.`;

async function getPittaBrief(req, res) {
  const lang = req.query.lang === 'en' ? 'en' : 'es';
  const f = await pittaFacts();
  const facts = {
    hour_local_vancouver: new Date().toLocaleString('en-US', { timeZone: 'Etc/GMT+7', hour: 'numeric', hour12: false }),
    new_last_24h: f.new24, waiting_first_reply: f.uncontacted,
    forgotten: f.forgotten.slice(0, 5).map(x => ({ name: x.name, status: x.status, days_silent: x.days, value: x.deal_value })),
    meetings_today_tomorrow: f.meetings.map(m => ({ name: m.name, when: m.title.replace(/^📅\s*Reunión:\s*/, '') })),
    payments_owed: f.owed.slice(0, 5).map(o => ({ name: o.name, pending: o.pending, currency: o.currency })),
    open_pipeline_value: f.pipeline, total_clients: f.total
  };
  const pOn = await require('../lib/pitta-agent.js').pittaEnabled().catch(() => false);
  let text = !pOn ? null : await pittaLLM(PITTA_SYS(lang),
    `Write Juan's spoken morning briefing (max 90 words, 3-5 short sentences) from this CRM data. Start with a greeting for the time of day using his name. Prioritize: who is waiting for a first reply, meetings, clients going silent (say their names and how many days), money owed. End with the single most valuable next action. Data: ${JSON.stringify(facts)}`, 400);
  if (!text) {
    const en = lang === 'en', h = Number(facts.hour_local_vancouver);
    const g = en ? (h < 12 ? 'Good morning' : h < 19 ? 'Good afternoon' : 'Good evening') : (h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches');
    const parts = [`${g}, Juan.`];
    if (f.new24.length) parts.push(en ? `You have ${f.new24.length} new lead${f.new24.length > 1 ? 's' : ''} today.` : `Hoy tienes ${f.new24.length} lead${f.new24.length > 1 ? 's' : ''} nuevo${f.new24.length > 1 ? 's' : ''}.`);
    if (f.uncontacted) parts.push(en ? `${f.uncontacted} still waiting for your first reply.` : `${f.uncontacted} siguen esperando tu primera respuesta.`);
    if (f.meetings.length) parts.push(en ? `${f.meetings.length} meeting${f.meetings.length > 1 ? 's' : ''} today or tomorrow.` : `Tienes ${f.meetings.length} reunión${f.meetings.length > 1 ? 'es' : ''} hoy o mañana.`);
    if (f.forgotten[0]) parts.push(en ? `We haven't heard from ${f.forgotten[0].name} in ${f.forgotten[0].days} days.` : `No sabemos nada de ${f.forgotten[0].name} hace ${f.forgotten[0].days} días.`);
    if (f.owed.length) parts.push(en ? `${f.owed.length} client${f.owed.length > 1 ? 's' : ''} still owe you money.` : `${f.owed.length} cliente${f.owed.length > 1 ? 's' : ''} todavía te debe${f.owed.length > 1 ? 'n' : ''} dinero.`);
    if (parts.length === 1) parts.push(en ? 'Everything is under control.' : 'Todo está bajo control.');
    text = parts.join(' ');
  }
  return res.status(200).json({ text, ai: pOn && !!process.env.LLM_API_KEY, on: pOn, forgotten: f.forgotten, meetings: f.meetings, new24: f.new24, owed: f.owed, uncontacted: f.uncontacted, pipeline: f.pipeline });
}

async function postPittaAsk(req, res) {
  const lang = (req.body && req.body.lang) === 'en' ? 'en' : 'es';
  const q = sanitize(req.body && req.body.q, 500);
  if (!q) return res.status(400).json({ error: 'Pregunta vacía' });
  if (!process.env.LLM_API_KEY) return res.status(200).json({ answer: lang === 'en' ? 'To answer free questions I need the LLM_API_KEY configured in Vercel.' : 'Para responder preguntas libres necesito la clave LLM_API_KEY configurada en Vercel.', ai: false });
  const f = await pittaFacts();
  const compact = f.leads.slice(0, 220).map(l => ({ id: l.id, n: l.name, co: l.company, em: l.email, ph: l.phone, st: l.status, pr: l.priority, sv: l.service, c: l.country, v: Number(l.deal_value) || 0, paid: Number(l.amount_paid) || 0, created: String(l.created_at).slice(0, 10), upd: String(l.updated_at || '').slice(0, 10), next: l.next_followup, msg: String(l.message || '').slice(0, 140) }));
  const answer = await pittaLLM(PITTA_SYS(lang),
    `Today is ${new Date().toISOString().slice(0, 10)}. Juan asks: "${q}". Answer in at most 120 words using ONLY this CRM data. If you mention a client, include their name. If the answer is a list, write it as short sentences. Forgotten clients: ${JSON.stringify(f.forgotten.slice(0, 8))}. Meetings soon: ${JSON.stringify(f.meetings)}. Owed: ${JSON.stringify(f.owed)}. All clients (n=name, st=status, v=deal value): ${JSON.stringify(compact)}`, 600);
  // Clientes mencionados → atajos clicables en la interfaz
  const mentioned = answer ? f.leads.filter(l => l.name && l.name.length > 2 && answer.toLowerCase().includes(String(l.name).toLowerCase())).slice(0, 4).map(l => ({ id: l.id, name: l.name, country: l.country })) : [];
  return res.status(200).json({ answer: answer || (lang === 'en' ? 'I could not think right now. Try again in a moment.' : 'No pude pensar en este momento. Intenta de nuevo.'), mentioned, ai: true });
}


// PITTA actúa: entiende una orden y devuelve { say, action } para que la
// interfaz la ejecute (abrir, WhatsApp, correo, llamar, marcar, mover etapa).
const PITTA_ACTIONS = ['open', 'whatsapp', 'email', 'call', 'mark_contacted', 'move_stage', 'briefing', 'none'];
function pittaLocalIntent(q, leads, lang) {
  const t = q.toLowerCase();
  const who = leads.find(l => l.name && t.includes(String(l.name).toLowerCase().split(/\s+/)[0]) && String(l.name).split(/\s+/)[0].length > 2);
  const en = lang === 'en';
  if (/(resumen|briefing|qué tengo|que tengo|mi día|mi dia|what.*today|my day)/.test(t)) return { say: '', action: { type: 'briefing' } };
  if (!who) return null;
  const nm = who.name;
  if (/(whatsapp|escr[ií]bele|mensaje|text|message)/.test(t)) return { say: en ? `Opening WhatsApp with ${nm}.` : `Abriendo WhatsApp con ${nm}.`, action: { type: 'whatsapp', lead_id: who.id } };
  if (/(correo|email|mail)/.test(t)) return { say: en ? `Drafting an email to ${nm}.` : `Preparando un correo para ${nm}.`, action: { type: 'email', lead_id: who.id } };
  if (/(llama|llamar|call)/.test(t)) return { say: en ? `Calling ${nm}.` : `Llamando a ${nm}.`, action: { type: 'call', lead_id: who.id } };
  if (/(contactad|contacted)/.test(t)) return { say: en ? `Marking ${nm} as contacted.` : `Marco a ${nm} como contactado.`, action: { type: 'mark_contacted', lead_id: who.id } };
  if (/(abre|abrir|open|muestra|show|ficha)/.test(t)) return { say: en ? `Opening ${nm}.` : `Abriendo la ficha de ${nm}.`, action: { type: 'open', lead_id: who.id } };
  return null;
}
async function postPittaCommand(req, res) {
  const lang = (req.body && req.body.lang) === 'en' ? 'en' : 'es';
  const q = sanitize(req.body && req.body.q, 500);
  if (!q) return res.status(400).json({ error: 'Orden vacía' });
  const f = await pittaFacts();
  const local = pittaLocalIntent(q, f.leads, lang);
  const pOn = await require('../lib/pitta-agent.js').pittaEnabled().catch(() => false);
  if (pOn && process.env.LLM_API_KEY && !(local && ['open', 'whatsapp', 'email', 'call'].includes(local.action.type))) {
    try {
      const { runPitta } = require('../lib/pitta-agent.js');
      const hist = Array.isArray(req.body && req.body.history) ? req.body.history.slice(-8).filter(m => m && ['user', 'assistant'].includes(m.role)).map(m => ({ role: m.role, content: sanitize(m.content, 1500) || '' })) : [];
      const out = await runPitta(q, { lang, channel: 'crm', history: hist });
      if (local && local.action.type === 'briefing') return res.status(200).json(local);
      return res.status(200).json({ say: out.text, action: { type: 'none' }, pending: out.pending, links: out.links, did: out.did, agent: true });
    } catch (e) { console.error('pitta_agent', e.message); }
  }
  if (local && local.action && local.action.lead_id) { const l = f.leads.find(x => x.id === local.action.lead_id); local.lead = { id: l.id, name: l.name, phone: l.phone, email: l.email, country: l.country, status: l.status }; }
  if (!pOn || !process.env.LLM_API_KEY) {
    return res.status(200).json(local || { say: !pOn ? (lang === 'en' ? 'I am asleep to save budget. I can still open, message or call a client by name. Turn me on with the switch for everything else.' : 'Estoy dormida para no gastar. Aun así puedo abrir, escribir o llamar a un cliente por su nombre. Enciéndeme con el interruptor para todo lo demás.') : lang === 'en' ? 'I understood the client but not the action. Try: open, WhatsApp, email, call or mark contacted.' : 'Entiendo órdenes como: abre, escríbele por WhatsApp, correo, llama o marca contactado a un cliente. Para conversar libremente necesito la clave de IA.', action: { type: 'none' } });
  }
  const compact = f.leads.slice(0, 220).map(l => ({ id: l.id, n: l.name, co: l.company, st: l.status, pr: l.priority, sv: l.service, c: l.country, v: Number(l.deal_value) || 0, paid: Number(l.amount_paid) || 0, created: String(l.created_at).slice(0, 10), next: l.next_followup, ph: l.phone ? 1 : 0, em: l.email ? 1 : 0 }));
  const out = await pittaLLM(PITTA_SYS(lang) + ` You can also ACT. Reply with STRICT JSON only, no prose outside JSON: {"say": string (max 70 words, spoken aloud), "action": {"type": one of ${JSON.stringify(PITTA_ACTIONS)}, "lead_id": string|null, "stage": one of ["new","contacted","qualified","proposal_sent","won","lost"]|null, "draft": string|null (message text for whatsapp/email in the client's language)}}. Use type "none" when Juan only asks a question. Only use lead_id values from the data.`,
    `Today (Vancouver) ${new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10)}. Juan says: "${q}". Forgotten: ${JSON.stringify(f.forgotten.slice(0, 8))}. Meetings: ${JSON.stringify(f.meetings)}. Owed: ${JSON.stringify(f.owed)}. Clients: ${JSON.stringify(compact)}`, 700);
  let parsed = null;
  try { parsed = JSON.parse(String(out || '').replace(/^```(json)?|```$/g, '').trim().match(/\{[\s\S]*\}/)[0]); } catch (e) {}
  if (!parsed || typeof parsed.say !== 'string') return res.status(200).json(local || { say: out || (lang === 'en' ? 'Say that again?' : '¿Me lo repites?'), action: { type: 'none' } });
  const a = parsed.action || {};
  const lead = f.leads.find(l => l.id === a.lead_id) || null;
  const action = { type: PITTA_ACTIONS.includes(a.type) ? a.type : 'none', lead_id: lead ? lead.id : null, stage: ACTIVE.concat(['won', 'lost']).includes(a.stage) ? a.stage : null, draft: a.draft ? String(a.draft).slice(0, 800) : null };
  if (action.type !== 'none' && action.type !== 'briefing' && !action.lead_id) action.type = 'none';
  return res.status(200).json({ say: parsed.say.slice(0, 600), action, lead: lead ? { id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, country: lead.country, status: lead.status } : null });
}


async function getPittaPower(req, res) {
  const { pittaEnabled } = require('../lib/pitta-agent.js');
  return res.status(200).json({ on: await pittaEnabled(), hasKey: !!process.env.LLM_API_KEY });
}
async function postPittaPower(req, res) {
  const { setSetting } = require('../lib/pitta-agent.js');
  const on = !!(req.body && req.body.on);
  await setSetting('pitta:enabled', { on, at: new Date().toISOString() });
  // Al encender, empieza a vigilar desde ahora (no procesa leads viejos de golpe).
  if (on) { const { getSetting } = require('../lib/pitta-agent.js'); const st = await getSetting('pitta:state', {}); await setSetting('pitta:state', { ...st, lastCheck: new Date().toISOString() }); }
  return res.status(200).json({ on });
}
async function postPittaApprove(req, res) {
  const { approvePending } = require('../lib/pitta-agent.js');
  const id = String((req.body && req.body.id) || '').replace(/[^a-f0-9]/g, '').slice(0, 24);
  if (!id) return res.status(400).json({ error: 'id' });
  return res.status(200).json(await approvePending(id, !!(req.body && req.body.approve), req.body && req.body.body ? { body: String(req.body.body) } : null));
}
async function postPittaTelegramSetup(req, res) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return res.status(400).json({ error: 'Falta TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID en Vercel' });
  const { webhookSecret } = require('./telegram.js');
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const r = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `https://${host}/api/telegram`, secret_token: webhookSecret(), allowed_updates: ['message', 'callback_query'], drop_pending_updates: true }) });
  const j = await r.json().catch(() => ({}));
  if (j.ok) await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ chat_id: chat, text: 'PITTA en línea, Juan. Desde ahora puedes hablarme aquí. Prueba: "¿qué tengo hoy?"' }) });
  return res.status(j.ok ? 200 : 500).json({ ok: !!j.ok, description: j.description || null });
}


// Juan pega una conversación de WhatsApp/Instagram. Si el cliente respondió por ahí,
// también se detienen los follow ups por correo (respondió = no más follow ups).
async function postPittaPaste(req, res) {
  const b = req.body || {};
  if (!isUuid(b.id)) return res.status(400).json({ error: 'id' });
  const channel = ['whatsapp', 'instagram', 'llamada', 'otro'].includes(b.channel) ? b.channel : 'otro';
  const who = b.who === 'juan' ? 'juan' : 'client';
  const text = String(b.text || '').replace(/\u0000/g, '').trim().slice(0, 6000);
  if (!text) return res.status(400).json({ error: 'Pega el mensaje' });
  const { data: lead } = await supabase.from('leads').select('id,name,email,company,status,message,created_at,source_page,country,service,deal_value,social').eq('id', b.id).maybeSingle();
  if (!lead) return res.status(404).json({ error: 'Cliente no encontrado' });
  const label = { whatsapp: 'WhatsApp', instagram: 'Instagram', llamada: 'Llamada', otro: 'Mensaje' }[channel];
  await supabase.from('lead_notes').insert({ lead_id: lead.id, author: who === 'client' ? `${lead.name} (${label})` : `Juan (${label})`, content: `💬 ${label} · ${who === 'client' ? 'el cliente escribió' : 'Juan escribió'}:\n${text}` });
  const g = require('../lib/closer-guard.js'), brain = require('../lib/closer-brain.js');
  let stopped = false;
  if (who === 'client') {
    const s = await g.getSeq(lead.id).catch(() => null);
    if (s && !s.stopped) { await g.stopSeq(lead.id, `respondió por ${label}`); stopped = true; }
    await g.cancelPending(lead.id, `respondió por ${label}`).catch(() => {});
    await g.recordOutcome(lead.id, 'reply', lead.name).catch(() => {});
    if (lead.status === 'new') await supabase.from('leads').update({ status: 'contacted' }).eq('id', lead.id);
  }
  const memory = await brain.updateMemory(lead, { type: 'pasted', channel, text: (who === 'client' ? 'CLIENT: ' : 'JUAN: ') + text }).catch(() => null);
  let draft = null;
  if (who === 'client' && b.draft !== false) {
    const d = await brain.writeMessage({ lead, purpose: 'reply', channel: channel === 'instagram' ? 'instagram' : 'whatsapp' }).catch(() => null);
    if (d && !d.error && !d.skip) draft = { body: d.body, why: d.why, lint: d.lint };
  }
  return res.status(200).json({ ok: true, stopped, memory: !!memory, draft });
}

// Captura de pantalla → prospecto (lib/prospect.js). Nunca envía nada.
async function postPittaProspect(req, res) {
  const b = req.body || {};
  const images = (Array.isArray(b.images) ? b.images : [b.image]).slice(0, 3).map((x) => String(x || '').replace(/^data:[^,]+,/, ''));
  if (!images.length || images.some((x) => !x || !/^[A-Za-z0-9+/=]+$/.test(x)) || images.join('').length > 4_000_000) return res.status(400).json({ error: 'Imágenes no válidas (hasta 3, máx. ~3 MB en total)' });
  const r = await require('../lib/prospect.js').fromScreenshot({ images, mediaType: String(b.mediaType || 'image/jpeg') });
  const msg = { ai_off: 'PITTA está dormida: enciéndela para leer capturas.', no_key: 'Falta LLM_API_KEY en Vercel.', no_es_negocio: 'No veo un negocio en esa captura.', formato: 'Formato no válido (usa PNG o JPG).' };
  if (/^llm_401/.test(r.error || '')) r.error = 'bad_key';
  msg.bad_key = 'Anthropic rechazó la clave LLM_API_KEY de Vercel (inválida o revocada). Pon una clave nueva y vuelve a desplegar.';
  if (r.error) return res.status(r.error === 'no_es_negocio' ? 200 : 400).json({ ok: false, error: msg[r.error] || ('No pude leerla: ' + r.error), read: r.read || null });
  return res.status(200).json(r);
}

// Correo a un cliente escrito/aprobado por Juan en PITTA (él pulsó "Enviar").
async function postSendEmail(req, res) {
  const b = req.body || {};
  if (!isUuid(b.id)) return res.status(400).json({ error: 'id' });
  const subject = sanitize(b.subject, 200), body = String(b.body || '').slice(0, 6000);
  if (!subject || !body.trim()) return res.status(400).json({ error: 'Falta asunto o texto' });
  const { data: lead } = await supabase.from('leads').select('id,name,email,status,autofollow,source_page,country').eq('id', b.id).maybeSingle();
  if (!lead || !lead.email) return res.status(400).json({ error: 'El cliente no tiene correo' });
  const g = require('../lib/closer-guard.js');
  const r = await g.sendToLead(lead, { subject, body, kind: b.kind === 'reply' ? 'reply' : 'first', why: 'enviado por Juan desde PITTA' });
  if (b.original && b.original !== body) await g.learn(lead.id, { original: String(b.original).slice(0, 6000), final: body, subject }).catch(() => {});
  return res.status(200).json({ ok: r.ok, sent: r.sent, error: r.sent ? null : r.why });
}


// Borrador de seguimiento para el panel de PITTA (botón Draft). Sin IA encendida → el
// cliente usa su redactor local.
async function postPittaFollowup(req, res) {
  const { pittaEnabled } = require('../lib/pitta-agent.js');
  if (!(await pittaEnabled()) || !process.env.LLM_API_KEY) return res.status(200).json({ text: null, off: true });
  const b = req.body || {}, c = b.context || {}, lang = b.lang === 'en' ? 'en' : 'es';
  const tones = { warm: 'closer and personal', pro: 'polished', direct: 'very brief, one clear ask' };
  // El panel manda el id del cliente; el cerebro lee su memoria y conversación.
  const id = sanitize(b.leadId || c.id || '', 60);
  const found = id && /^[\w-]+$/.test(id) ? (await supabase.from('leads').select('id,name,company,email,service,status,country,deal_value,message,created_at,source_page').eq('id', id).maybeSingle()).data : null;
  const lead = found || { id: id || 'none', name: sanitize(c.name, 100), company: sanitize(c.company, 120), service: sanitize(c.project, 160), status: sanitize(c.stage, 30), deal_value: Number(c.value) || 0 };
  const w = await require('../lib/closer-brain.js').writeMessage({ lead, purpose: 'nudge', channel: 'email', lang,
    reasons: (b.reasons || []).slice(0, 4).map(x => sanitize(x, 160)), instructions: 'Tone: ' + (tones[b.tone] || tones.warm) }).catch(() => null);
  if (!w || w.error || !w.body) return res.status(200).json({ text: null });
  if (w.skip) return res.status(200).json({ text: null, skip: w.skip_reason });
  return res.status(200).json({ text: `Subject: ${w.subject}\n\n${w.body}`, why: w.why, needsJuan: w.needs_juan ? w.question_for_juan : null, nextStep: w.next_step, lint: w.lint });
}


// Enlace privado del calendario (.ics) para suscribirlo en el teléfono.
function calendarToken() {
  const seed = process.env.CALENDAR_TOKEN || process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return require('crypto').createHash('sha256').update('pittahaya-calendar:' + seed).digest('hex').slice(0, 40);
}
async function getCalendarUrl(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'www.pittahaya.com';
  return res.status(200).json({ url: `https://${host}/api/calendar?token=${calendarToken()}` });
}

// ── Main router ───────────────────────────────────────────────


// ── Límite de peticiones por IP (anti-abuso / fuerza bruta) ──
const RL_WINDOW = 60 * 1000, RL_MAX = 240, RL_MAX_WRITE = 60;
const rlHits = new Map();
function clientIp(req) {
  // En Vercel, x-real-ip / x-vercel-forwarded-for los pone la plataforma; el
  // primer valor de x-forwarded-for lo puede inventar el cliente para saltarse
  // el límite de peticiones.
  const v = req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'];
  if (v) return String(v).split(',')[0].trim();
  const f = req.headers['x-forwarded-for'];
  return f ? String(f).split(',').pop().trim() : 'unknown';
}
function rateLimited(req) {
  const now = Date.now(), write = req.method !== 'GET';
  const key = clientIp(req) + (write ? ':w' : ':r');
  const arr = (rlHits.get(key) || []).filter(t => now - t < RL_WINDOW);
  arr.push(now); rlHits.set(key, arr);
  if (rlHits.size > 5000) rlHits.clear();
  return arr.length > (write ? RL_MAX_WRITE : RL_MAX);
}
// Auditoría: toda acción que modifica datos queda en los logs de Vercel.
function audit(req, user) {
  if (req.method === 'GET') return;
  console.log('[AUDIT]', JSON.stringify({ at: new Date().toISOString(), user: user && user.email, ip: clientIp(req), method: req.method, action: req.query.action || null, id: req.query.id || null }));
}

module.exports = async function handler(req, res) {
  setBaseHeaders(req, res);

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (INIT_ERROR) {
    console.error('CRM init error:', String(INIT_ERROR && INIT_ERROR.message || INIT_ERROR).slice(0, 300));
    return res.status(500).json({ error: 'El CRM no pudo iniciar. Revisa los logs de Vercel.' });
  }
  if (!supabase) {
    console.error('CRM sin configurar: faltan SUPABASE_URL / SUPABASE_SERVICE_KEY');
    return res.status(500).json({ error: 'CRM no configurado.' });
  }

  if (rateLimited(req)) return res.status(429).json({ error: 'Demasiadas solicitudes. Espera un minuto.' });
  if (req.method === 'GET' && req.query.action === 'gmail-callback') {
    const gm = require('../lib/gmail.js');
    const back = (q) => { res.statusCode = 302; res.setHeader('Location', '/crm/pitta/?gmail=' + q); return res.end(); };
    if (!gm.checkState(req.query.state) || !req.query.code) return back('error');
    try { await gm.exchange(supabase, String(req.query.code)); return back('ok'); } catch (e) { console.error('gmail_cb', e.message); return back('error'); }
  }
  // Baja de un clic (pública, firmada). GET muestra la confirmación; POST da de baja
  // (también lo usa el botón nativo de Gmail/Outlook vía List-Unsubscribe-Post).
  if (req.query.action === 'unsub') {
    const g = require('../lib/closer-guard.js');
    const email = g.checkUnsub(req.query.e, req.query.t);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'");
    const page = (msg, form) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pittahaya</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0a10;color:#f4f1f8;font-family:-apple-system,Arial,sans-serif"><div style="max-width:420px;padding:32px;text-align:center"><div style="letter-spacing:.24em;font-size:12px;color:#ff4fa3;margin-bottom:14px">PITTAHAYA</div><p style="font-size:17px;line-height:1.55">${msg}</p>${form || ''}</div></body>`;
    if (!email) return res.status(400).send(page('Este enlace no es válido.'));
    if (req.method === 'POST') { await g.suppress(email, 'enlace de baja', null); return res.status(200).send(page('Listo. No volverás a recibir correos de Pittahaya.<br>Si fue un error, responde cualquier correo anterior.')); }
    const q = `?action=unsub&e=${encodeURIComponent(req.query.e)}&t=${encodeURIComponent(req.query.t)}`;
    return res.status(200).send(page(`¿Dejar de recibir correos de Pittahaya en <b>${email.replace(/[<>&]/g, '')}</b>?`, `<form method="post" action="/api/crm${q}"><button style="margin-top:12px;padding:12px 22px;border:0;border-radius:12px;background:linear-gradient(120deg,#ff2e7e,#ff4fa3);color:#fff;font-size:15px;font-weight:600;cursor:pointer">Sí, darme de baja</button></form>`));
  }
  // Cuerpo máximo para escrituras (evita payloads gigantes).
  // Las capturas (hasta 3 imágenes) son la única escritura grande; Vercel corta en 4.5 MB.
  const maxBody = req.query.action === 'pitta-prospect' ? 4_300_000 : 200 * 1024;
  if (req.method !== 'GET' && Number(req.headers['content-length'] || 0) > maxBody) return res.status(413).json({ error: req.query.action === 'pitta-prospect' ? 'Las capturas pesan demasiado: usa menos o recórtalas.' : 'Solicitud demasiado grande' });

  try {
    const auth = await requireAuth(req);
    if (!auth) {
      console.warn('[AUTH-FAIL]', JSON.stringify({ at: new Date().toISOString(), ip: clientIp(req), action: req.query.action || null }));
      return res.status(401).json({ error: 'No autorizado' });
    }
    audit(req, auth.user);
    const user = auth.user;
    req.crmRole  = auth.role;
    req.crmScope = auth.country;   // 'ec' | 'ca' para contador; null para admin

    const { action, id } = req.query;

    // ¿Quién soy? — para que el login redirija al panel correcto.
    if (req.method === 'GET' && action === 'whoami') {
      return res.status(200).json({ email: user.email, role: auth.role, country: auth.country });
    }

    // El contador es SOLO LECTURA y limitado a su país.
    if (auth.role === 'accountant') {
      if (req.method !== 'GET') return res.status(403).json({ error: 'Acceso de solo lectura.' });
      req.query.country = auth.country;        // fuerza el país en todo endpoint que lo use
      const allowed = ['fiscal', 'fiscal-period', 'reminders', 'invoices', 'invoice', 'export', 'leads', 'expenses', 'lead'];
      if (!allowed.includes(action)) return res.status(403).json({ error: 'No disponible para este rol.' });
    }

    // NOTA: cada ruta va con `await` para que un fallo async caiga en este
    // catch (si no, Vercel lo reporta como FUNCTION_INVOCATION_FAILED).
    if (req.method === 'GET' && action === 'metrics') return await getMetrics(req, res);
    if (req.method === 'GET' && action === 'fiscal') return await getFiscal(req, res);
    if (req.method === 'GET' && action === 'fiscal-period') return await getFiscalPeriod(req, res);
    if (req.method === 'GET' && action === 'reminders') return await getReminders(req, res);
    if (req.method === 'GET' && action === 'agenda') return await getAgenda(req, res);
    if (req.method === 'GET'  && action === 'pitta-brief') return await getPittaBrief(req, res);
    if (req.method === 'POST' && action === 'pitta-ask') return await postPittaAsk(req, res);
    if (req.method === 'POST' && action === 'pitta-command') return await postPittaCommand(req, res);
    if (req.method === 'GET'  && action === 'pitta-power') return await getPittaPower(req, res);
    if (req.method === 'POST' && action === 'pitta-power') return await postPittaPower(req, res);
    if (req.method === 'POST' && action === 'pitta-followup') return await postPittaFollowup(req, res);
    if (action === 'pitta-style') {
      const st = require('../lib/style.js'), b = req.body || {};
      if (req.method === 'GET') return res.status(200).json(await st.get());
      if (req.method === 'POST' && b.refresh) return res.status(200).json(await st.refresh());
      if (req.method === 'POST' && b.id && ['approve', 'reject', 'remove'].includes(b.what)) return res.status(200).json(await st.decide(String(b.id).replace(/[^a-zA-Z0-9]/g, '').slice(0, 40), b.what));
      return res.status(400).json({ error: 'refresh o id+what' });
    }
    if (req.method === 'POST' && action === 'pitta-paste') return await postPittaPaste(req, res);
    if (req.method === 'POST' && action === 'pitta-dm') {
      const b = req.body || {};
      if (!isUuid(b.id)) return res.status(400).json({ error: 'id' });
      const { data: lead } = await supabase.from('leads').select('id,name,email,company,status,message,created_at,source_page,country,service,deal_value,social').eq('id', b.id).maybeSingle();
      if (!lead) return res.status(404).json({ error: 'Cliente no encontrado' });
      const channel = b.channel === 'whatsapp' ? 'whatsapp' : 'instagram';
      const contacted = !['new'].includes(lead.status) || !/screenshot/.test(lead.source_page || '');
      const d = await require('../lib/closer-brain.js').writeMessage({ lead, purpose: contacted ? 'nudge' : 'cold', channel, reasons: [String(b.why || '').slice(0, 300)].filter(Boolean) }).catch(() => null);
      if (!d) return res.status(200).json({ ok: false, error: 'PITTA está dormida o falta la clave de Claude.' });
      if (d.error) return res.status(200).json({ ok: false, error: 'No pude escribirlo: ' + d.error });
      return res.status(200).json({ ok: true, body: d.skip ? '' : d.body, skip: d.skip, skip_reason: d.skip_reason, why: d.why });
    }
    if (req.method === 'GET'  && action === 'pitta-morning') return res.status(200).json(await require('../lib/morning.js').build());
    if (req.method === 'POST' && action === 'pitta-morning') {
      if ((req.body || {}).send) return res.status(200).json(await require('../lib/morning.js').sendNow());
      return res.status(400).json({ error: 'send' });
    }
    if (req.method === 'POST' && action === 'pitta-prospect') return await postPittaProspect(req, res);
    if (req.method === 'POST' && action === 'send-email') return await postSendEmail(req, res);
    // Automatizaciones: un solo lugar con interruptores (cada cron/acción lee su clave antes de actuar).
    if (action === 'automations') {
      if (req.crmRole !== 'admin') return res.status(403).json({ error: 'Solo Juan' });
      const get = async (k, d) => { const { data } = await supabase.from('crm_settings').select('value').eq('key', k).maybeSingle(); return (data && data.value) || d; };
      const put = (k, v) => supabase.from('crm_settings').upsert({ key: k, value: v, updated_at: new Date().toISOString() }, { onConflict: 'key' });
      const AUTO_DEF = { newLead: true, brief: true, briefHour: 8, gcalSync: true };
      const BOOK_DEF = { enabled: true, days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00', slot: 30, noticeH: 12, horizonD: 21 };
      if (req.method === 'POST') {
        const b = req.body || {};
        if (b.auto) { const cur = { ...AUTO_DEF, ...(await get('automations', {})) }; for (const k of ['newLead', 'brief', 'gcalSync']) if (typeof b.auto[k] === 'boolean') cur[k] = b.auto[k]; if (Number.isInteger(b.auto.briefHour) && b.auto.briefHour >= 5 && b.auto.briefHour <= 12) cur.briefHour = b.auto.briefHour; await put('automations', cur); }
        if (typeof b.autopilot === 'boolean' || typeof b.approve === 'boolean') {
          const cur = await get('autopilot', {});
          if (typeof b.autopilot === 'boolean') cur.enabled = b.autopilot;
          if (typeof b.approve === 'boolean') cur.approve = b.approve;
          await put('autopilot', cur);
          await require('../lib/closer-guard.js').log({ kind: 'ajuste', result: `follow ups ${cur.enabled === false ? 'en pausa' : 'encendidos'} · aprobar cada uno: ${cur.approve === false ? 'no' : 'sí'}` });
        }
        if (b.booking) {
          const cur = { ...BOOK_DEF, ...(await get('booking', {})) }, x = b.booking, HM = /^([01]\d|2[0-3]):[0-5]\d$/;
          if (typeof x.enabled === 'boolean') cur.enabled = x.enabled;
          if (Array.isArray(x.days)) cur.days = [...new Set(x.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort();
          if (HM.test(x.start || '')) cur.start = x.start;
          if (HM.test(x.end || '')) cur.end = x.end;
          if (cur.start >= cur.end) return res.status(400).json({ error: 'La hora de cierre debe ser después de la de apertura.' });
          if ([15, 30, 45, 60].includes(x.slot)) cur.slot = x.slot;
          if (Number.isInteger(x.noticeH) && x.noticeH >= 0 && x.noticeH <= 72) cur.noticeH = x.noticeH;
          if (Number.isInteger(x.horizonD) && x.horizonD >= 3 && x.horizonD <= 60) cur.horizonD = x.horizonD;
          await put('booking', cur);
        }
      }
      const pilot = await get('autopilot', { enabled: true }), pitta = await get('pitta:enabled', { on: false });
      return res.status(200).json({ auto: { ...AUTO_DEF, ...(await get('automations', {})) }, autopilot: pilot.enabled !== false, approve: pilot.approve !== false, booking: { ...BOOK_DEF, ...(await get('booking', {})) }, ai: !!pitta.on, telegram: !!(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID), businessTz: 'America/Vancouver' });
    }
    // Datos financieros que el CRM no tiene en tablas: saldo de caja y clientes con pago mensual (MRR).
    if (action === 'pitta-finance') {
      if (req.crmRole !== 'admin') return res.status(403).json({ error: 'Solo Juan' });
      const key = 'pitta_finance';
      const { data: row } = await supabase.from('crm_settings').select('value').eq('key', key).maybeSingle();
      const cur = (row && row.value) || { cash: null, cashAt: null, recurring: {} };
      if (req.method === 'GET') return res.status(200).json(cur);
      if (req.method === 'POST') {
        const b = req.body || {}, next = { ...cur, recurring: { ...(cur.recurring || {}) } };
        if (b.cash !== undefined) { const v = Number(b.cash); if (!Number.isFinite(v) || Math.abs(v) > 1e9) return res.status(400).json({ error: 'Saldo inválido' }); next.cash = Math.round(v * 100) / 100; next.cashAt = new Date().toISOString(); }
        if (b.ruc9 !== undefined) { const d = String(b.ruc9).replace(/\D/g, '').slice(0, 1); next.ruc9 = d || null; }
        if (b.lead_id !== undefined) { if (!isUuid(b.lead_id)) return res.status(400).json({ error: 'id' }); const v = Number(b.monthly) || 0; if (v > 0 && v < 1e7) next.recurring[b.lead_id] = Math.round(v * 100) / 100; else delete next.recurring[b.lead_id]; }
        await supabase.from('crm_settings').upsert({ key, value: next, updated_at: new Date().toISOString() }, { onConflict: 'key' });
        return res.status(200).json(next);
      }
    }
    if (action && action.startsWith('gmail-')) {
      if (req.crmRole !== 'admin') return res.status(403).json({ error: 'Solo Juan' });
      const gm = require('../lib/gmail.js');
      if (req.method === 'GET'  && action === 'gmail-connect') return res.status(200).json(gm.configured() ? { url: gm.authUrl() } : { error: 'Faltan GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET en Vercel' });
      if (req.method === 'GET'  && action === 'gmail-inbox') { try { return res.status(200).json(await gm.inbox(supabase)); } catch (e) { console.error('gmail_inbox', e.message); return res.status(200).json({ connected: true, error: 'No pude leer Gmail ahora', messages: [] }); } }
      if (req.method === 'POST' && action === 'gmail-reply') {
        const b = req.body || {}, body = String(b.body || '').trim();
        if (!/^[\w-]{6,40}$/.test(String(b.id || '')) || !body) return res.status(400).json({ error: 'Falta correo o texto' });
        const r = await gm.reply(supabase, { id: b.id, body });
        if (isUuid(b.lead_id)) await supabase.from('lead_notes').insert({ lead_id: b.lead_id, author: 'PITTA', content: `✉️ Correo enviado (Gmail)\nAsunto: Re: ${sanitize(r.subject, 200)}\n\n${body.slice(0, 6000)}` });
        return res.status(200).json({ ok: true });
      }
      if (req.method === 'GET'  && action === 'gmail-calendar') { try { return res.status(200).json(await require('../lib/gcal.js').upcoming(supabase)); } catch (e) { console.error('gcal_list', e.message); return res.status(200).json({ connected: true, error: 'No pude leer tu calendario', events: [] }); } }
      if (req.method === 'POST' && action === 'gmail-disconnect') { await gm.setCfg(supabase, null); return res.status(200).json({ ok: true }); }
    }
    if (req.method === 'POST' && action === 'pitta-approve') return await postPittaApprove(req, res);
    if (req.method === 'POST' && action === 'pitta-telegram-setup') return await postPittaTelegramSetup(req, res);
    if (req.method === 'GET'  && action === 'calendar-url') return await getCalendarUrl(req, res);
    if (req.method === 'GET' && action === 'ai-followup' && id) return await getAiFollowup(req, res, id);
    if (req.method === 'GET'   && action === 'autopilot') return await getAutopilot(req, res);
    if (req.method === 'GET'   && action === 'sendlog') return await getSendLog(req, res);
    if (req.method === 'GET'   && action === 'autopilot-stats') return await getAutopilotStats(req, res);
    if (req.method === 'POST'  && action === 'lead-autofollow') return await setLeadAutofollow(req, res);
    // Documentos del cliente (solo admin: no están en la lista del contador)
    if (req.method === 'GET'    && action === 'files') return await listLeadFiles(req, res, req.query.lead_id);
    if (req.method === 'POST'   && action === 'file-upload') return await signFileUpload(req, res);
    if (req.method === 'GET'    && action === 'file-url') return await signFileDownload(req, res);
    if (req.method === 'DELETE' && action === 'file') return await deleteLeadFile(req, res);
    if (req.method === 'PATCH' && action === 'autopilot') return await setAutopilot(req, res);
    if (req.method === 'POST'  && action === 'run-followups') return await runFollowupsNow(req, res);
    if (req.method === 'GET'   && action === 'settings') return await getSettings(req, res);
    if (req.method === 'PATCH' && action === 'settings') return await updateSettings(req, res);
    if (req.method === 'GET'  && action === 'invoices') return await getInvoices(req, res);
    if (req.method === 'GET'  && action === 'invoice' && id) return await getInvoice(req, res, id);
    if (req.method === 'POST' && action === 'invoice') return await createInvoice(req, res);
    if (req.method === 'GET' && action === 'export') return await exportCSV(req, res);
    if (req.method === 'GET' && action === 'leads') return await getLeads(req, res);
    if (req.method === 'GET' && action === 'lead' && id) return await getLead(req, res, id);
    if (req.method === 'POST' && action === 'create-lead') return await createLead(req, res);
    if (req.method === 'GET'    && action === 'expenses') return await getExpenses(req, res);
    if (req.method === 'GET'    && action === 'monthly')  return await getMonthly(req, res);
    if (req.method === 'POST'   && action === 'expense')  return await createExpense(req, res);
    if (req.method === 'POST'   && action === 'recurring') return await generateRecurring(req, res);
    if (req.method === 'PATCH'  && action === 'expense' && id) return await updateExpense(req, res, id);
    if (req.method === 'DELETE' && action === 'expense' && id) return await deleteExpense(req, res, id);
    if (req.method === 'PATCH'  && action === 'lead' && id) return await updateLead(req, res, id);
    if (req.method === 'DELETE' && action === 'lead' && id) return await deleteLead(req, res, id);
    if (req.method === 'POST' && action === 'note' && id) return await addNote(req, res, id);
    if (req.method === 'DELETE' && action === 'note' && id) return await deleteNote(req, res, id);
    if (req.method === 'POST' && action === 'task' && id) return await addTask(req, res, id);
    if (req.method === 'PATCH' && action === 'task' && id) return await updateTask(req, res, id);
    if (req.method === 'DELETE' && action === 'task' && id) return await deleteTask(req, res, id);

    return res.status(404).json({ error: 'Ruta no encontrada' });
  } catch (err) {
    console.error('CRM API error:', err);
    // Mensaje real (recortado) para poder diagnosticar desde el navegador.
    return res.status(500).json({ error: 'Error del servidor: ' + String(err && err.message || err).slice(0, 300) });
  }
};
