// lib/pitta-agent.js
// ============================================================
// PITTA — el agente de Pittahaya. Razona en varios pasos con Claude y usa
// herramientas reales sobre el negocio (CRM en Supabase).
//
// Reglas de seguridad (decididas por Juan):
//  · Todo lo que SALE a un cliente (correo) queda PENDIENTE hasta que Juan lo
//    aprueba con un botón en Telegram (o en el CRM). Nada se envía solo.
//  · Lo interno (notas, tareas, etapa, agendar) se hace directo y queda anotado.
//  · Claude Opus 5.6 para pensar y actuar (cambiable con PITTA_MODEL), máx. 8 pasos por orden.
// ============================================================
const crypto = require("crypto");
const { sb, addNote, addTask, patchLead, scheduleMeeting, resend, fromEmail, ownerEmail, esc } = require("./lead-core.js");

const MODEL = process.env.PITTA_MODEL || "claude-opus-5-6"; // el mejor modelo; se cambia con PITTA_MODEL
const DAY = 86400000;
const STAGES = ["new", "contacted", "qualified", "proposal_sent", "won", "lost"];
const ACTIVE = ["new", "contacted", "qualified", "proposal_sent"];
const FORGET = { new: 1, contacted: 4, qualified: 5, proposal_sent: 4 };

// ── Ajustes persistentes (crm_settings) ──────────────────────
async function getSetting(key, fallback) {
  try { const r = await sb(`crm_settings?key=eq.${encodeURIComponent(key)}&select=value`); return (r && r[0] && r[0].value) ?? fallback; }
  catch { return fallback; }
}
async function setSetting(key, value) {
  await sb("crm_settings?on_conflict=key", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { key, value, updated_at: new Date().toISOString() } });
}
async function delSetting(key) { await sb(`crm_settings?key=eq.${encodeURIComponent(key)}`, { method: "DELETE", prefer: "return=minimal" }); }

// ── Lecturas del negocio ─────────────────────────────────────
const leadCols = "id,name,company,email,phone,service,status,priority,country,currency,deal_value,amount_paid,payment_status,payment_due,next_followup,created_at,updated_at,last_followup_at,message,source_page";
const compact = (l) => ({ id: l.id, name: l.name, company: l.company, status: l.status, priority: l.priority, country: l.country, service: l.service,
  value: Number(l.deal_value) || 0, paid: Number(l.amount_paid) || 0, created: String(l.created_at).slice(0, 10), updated: String(l.updated_at || "").slice(0, 10),
  next_followup: l.next_followup, has_email: !!l.email, has_phone: !!l.phone });

async function overview() {
  const now = Date.now();
  const [leads, notes, tasks] = await Promise.all([
    sb(`leads?select=${leadCols}&order=created_at.desc&limit=600`),
    sb(`lead_notes?select=lead_id,created_at&created_at=gte.${new Date(now - 60 * DAY).toISOString()}&order=created_at.desc&limit=2000`).catch(() => []),
    sb(`lead_tasks?select=lead_id,title,due_date,completed&completed=eq.false&limit=1000`).catch(() => [])
  ]);
  const L = leads || [], last = {};
  (notes || []).forEach(n => { if (!last[n.lead_id]) last[n.lead_id] = n.created_at; });
  const touch = (l) => Math.max(...[l.updated_at, l.created_at, l.last_followup_at, last[l.id]].filter(Boolean).map(d => new Date(d).getTime()));
  const name = Object.fromEntries(L.map(l => [l.id, l.name]));
  const today = new Date().toISOString().slice(0, 10), in2 = new Date(now + 2 * DAY).toISOString().slice(0, 10);
  return {
    leads: L,
    new_24h: L.filter(l => now - new Date(l.created_at) < DAY).map(compact),
    waiting_first_reply: L.filter(l => l.status === "new").map(l => ({ ...compact(l), waiting_hours: Math.round((now - new Date(l.created_at)) / 3600000) })),
    going_silent: L.filter(l => ACTIVE.includes(l.status)).map(l => ({ ...compact(l), days_silent: Math.floor((now - touch(l)) / DAY) }))
      .filter(x => x.days_silent >= (FORGET[x.status] || 4)).sort((a, b) => b.value - a.value || b.days_silent - a.days_silent).slice(0, 10),
    meetings_next_48h: (tasks || []).filter(t => /^📅/.test(t.title || "") && t.due_date >= today && t.due_date <= in2).map(t => ({ client: name[t.lead_id], lead_id: t.lead_id, what: t.title, date: t.due_date })),
    owed: L.filter(l => l.status === "won" && (Number(l.deal_value) || 0) > (Number(l.amount_paid) || 0))
      .map(l => ({ id: l.id, name: l.name, pending: (Number(l.deal_value) || 0) - (Number(l.amount_paid) || 0), currency: l.currency || (l.country === "ca" ? "CAD" : "USD"), due: l.payment_due })),
    open_pipeline: L.filter(l => ["qualified", "proposal_sent"].includes(l.status)).reduce((a, l) => a + (Number(l.deal_value) || 0), 0),
    total_clients: L.length
  };
}

// ── Herramientas ─────────────────────────────────────────────
const TOOLS = [
  { name: "business_overview", description: "Snapshot of the whole business right now: new leads in 24h, leads waiting for a first reply (with hours waiting), clients going silent (days without activity), meetings in the next 48h, money owed, open pipeline value.", input_schema: { type: "object", properties: {} } },
  { name: "search_clients", description: "Find clients by name, company, email, service or text. Optional filters by status or country. Returns compact rows with ids.", input_schema: { type: "object", properties: { query: { type: "string" }, status: { type: "string", enum: STAGES }, country: { type: "string", enum: ["ec", "ca"] }, limit: { type: "integer" } } } },
  { name: "get_client", description: "Full file of one client: details, closer memory (wants, worries, objections, pending, next step), the conversation (original message, emails, replies, pasted WhatsApp/Instagram, notes), open tasks and days since last activity. Always use before writing to or about a specific client.", input_schema: { type: "object", properties: { lead_id: { type: "string" } }, required: ["lead_id"] } },
  { name: "add_note", description: "Add an internal note to a client's file (not visible to the client). Executes immediately.", input_schema: { type: "object", properties: { lead_id: { type: "string" }, text: { type: "string" } }, required: ["lead_id", "text"] } },
  { name: "add_task", description: "Create a to-do for Juan on a client, optionally with a due date (YYYY-MM-DD). Executes immediately.", input_schema: { type: "object", properties: { lead_id: { type: "string" }, title: { type: "string" }, due_date: { type: "string" } }, required: ["lead_id", "title"] } },
  { name: "set_stage", description: "Move a client to another pipeline stage. Executes immediately. Only when Juan clearly asks or confirms.", input_schema: { type: "object", properties: { lead_id: { type: "string" }, stage: { type: "string", enum: STAGES } }, required: ["lead_id", "stage"] } },
  { name: "schedule_meeting", description: "Schedule a meeting with a client from a natural-language time (e.g. 'Friday 10am ECT', 'mañana 3 pm PT'). Adds it to Juan's calendar feed. Executes immediately.", input_schema: { type: "object", properties: { lead_id: { type: "string" }, when: { type: "string" } }, required: ["lead_id", "when"] } },
  { name: "draft_email", description: "Prepare an email TO A CLIENT. It is NOT sent: it is queued and Juan must approve it with a button. Follow the closer rules: client's language and form of address, one idea, one question, 50–100 words, start with something true only for them, signed 'Juanfer · Pittahaya'. Never 'premium' or 'chatbot'. If it breaks the house rules it comes back with the issues: fix and call again.", input_schema: { type: "object", properties: { lead_id: { type: "string" }, subject: { type: "string" }, body: { type: "string" } }, required: ["lead_id", "subject", "body"] } },
  { name: "whatsapp_link", description: "Build a ready-to-send WhatsApp link with a drafted message for a client (Juan taps it to send it himself).", input_schema: { type: "object", properties: { lead_id: { type: "string" }, message: { type: "string" } }, required: ["lead_id", "message"] } },
  { name: "remember", description: "Save a lasting preference or fact Juan tells you (how he likes to write, prices, rules, who is who). Use when he says 'remember', 'from now on', 'siempre', 'recuerda'.", input_schema: { type: "object", properties: { fact: { type: "string" } }, required: ["fact"] } }
];

const S = (v, n = 2000) => String(v == null ? "" : v).slice(0, n);
async function getLead(id) { const r = await sb(`leads?id=eq.${encodeURIComponent(id)}&select=${leadCols}`); return r && r[0]; }

async function runTool(name, input, ctx) {
  const i = input || {};
  switch (name) {
    case "business_overview": { const o = await overview(); delete o.leads; return o; }
    case "search_clients": {
      const o = ctx.cache || (ctx.cache = await overview());
      const q = S(i.query, 80).toLowerCase();
      let r = o.leads;
      if (i.status) r = r.filter(l => l.status === i.status);
      if (i.country) r = r.filter(l => l.country === i.country);
      if (q) r = r.filter(l => [l.name, l.company, l.email, l.service, l.message].join(" ").toLowerCase().includes(q));
      return r.slice(0, Math.min(25, i.limit || 12)).map(compact);
    }
    case "get_client": {
      const l = await getLead(i.lead_id); if (!l) return { error: "not_found" };
      const brain = require("./closer-brain.js");
      const [notes, tasks, memory] = await Promise.all([
        sb(`lead_notes?lead_id=eq.${l.id}&select=content,author,created_at&order=created_at.desc&limit=25`).catch(() => []),
        sb(`lead_tasks?lead_id=eq.${l.id}&select=title,due_date,completed&completed=eq.false&limit=20`).catch(() => []),
        brain.getMemory(l.id).catch(() => null)
      ]);
      const lastAct = Math.max(...[l.updated_at, l.created_at, l.last_followup_at, notes[0] && notes[0].created_at].filter(Boolean).map(d => new Date(d).getTime()));
      return { ...compact(l), email: l.email, phone: l.phone, message: S(l.message, 700), source: l.source_page, payment_status: l.payment_status, days_since_activity: Math.floor((Date.now() - lastAct) / DAY),
        closer_memory: memory, conversation: (notes || []).slice().reverse().map(n => ({ at: String(n.created_at).slice(0, 10), by: n.author, text: S(n.content, 700) })), open_tasks: tasks || [] };
    }
    case "add_note": await addNote(i.lead_id, S(i.text, 1500), "PITTA"); ctx.did.push(`📝 Nota en ${await nameOf(i.lead_id, ctx)}`); return { ok: true };
    case "add_task": await addTask(i.lead_id, S(i.title, 280), /^\d{4}-\d{2}-\d{2}$/.test(i.due_date || "") ? i.due_date : null); ctx.did.push(`✅ Tarea: ${S(i.title, 80)}`); return { ok: true };
    case "set_stage": if (!STAGES.includes(i.stage)) return { error: "bad_stage" }; await patchLead(i.lead_id, { status: i.stage }); await require("./closer-guard.js").recordOutcome(i.lead_id, i.stage).catch(() => {}); ctx.did.push(`➡️ ${await nameOf(i.lead_id, ctx)} → ${i.stage}`); return { ok: true };
    case "schedule_meeting": { const r = await scheduleMeeting(i.lead_id, S(i.when, 120), { tz: process.env.BUSINESS_TZ }); await require("./closer-guard.js").recordOutcome(i.lead_id, "meeting").catch(() => {}); ctx.did.push(`📅 Reunión con ${await nameOf(i.lead_id, ctx)}: ${r.label}`); return { ok: true, label: r.label, scheduled: r.scheduled }; }
    case "draft_email": {
      const l = await getLead(i.lead_id); if (!l) return { error: "not_found" }; if (!l.email) return { error: "client_has_no_email" };
      const chk = require("./closer-brain.js").lint(i.body, "email");
      if (!chk.ok) return { error: "breaks_house_rules", fix: chk.issues };
      const id = crypto.randomBytes(6).toString("hex");
      await setSetting("pitta:pending:" + id, { type: "send_email", lead_id: l.id, to: l.email, name: l.name, subject: S(i.subject, 160), body: S(i.body, 4000), created: new Date().toISOString() });
      ctx.pending.push({ id, label: `✉️ Correo a ${l.name}: "${S(i.subject, 60)}"`, preview: S(i.body, 600) });
      return { ok: true, queued_for_approval: id };
    }
    case "whatsapp_link": {
      const l = await getLead(i.lead_id); const d = String((l && l.phone) || "").replace(/\D/g, "");
      if (d.length < 8) return { error: "client_has_no_phone" };
      const chk = require("./closer-brain.js").lint(i.message, "whatsapp");
      if (!chk.ok) return { error: "breaks_house_rules", fix: chk.issues };
      const url = `https://wa.me/${d}?text=${encodeURIComponent(S(i.message, 900))}`; ctx.links.push({ label: `💬 WhatsApp a ${l.name}`, url }); return { ok: true, url };
    }
    case "remember": {
      const mem = await getSetting("pitta:memory", { facts: [] }); const facts = (mem.facts || []).concat([{ at: new Date().toISOString().slice(0, 10), fact: S(i.fact, 300) }]).slice(-60);
      await setSetting("pitta:memory", { facts }); ctx.did.push("🧠 Lo recordaré"); return { ok: true };
    }
    default: return { error: "unknown_tool" };
  }
}
async function nameOf(id, ctx) { ctx.names = ctx.names || {}; if (!ctx.names[id]) { const l = await getLead(id).catch(() => null); ctx.names[id] = (l && l.name) || "cliente"; } return ctx.names[id]; }

// ── Bucle del agente ─────────────────────────────────────────
async function claude(body) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "content-type": "application/json", "x-api-key": String(process.env.LLM_API_KEY || "").trim().replace(/^["']|["']$/g, ""), "anthropic-version": "2023-06-01", "anthropic-beta": "server-side-fallback-2026-07-01" },
    body: JSON.stringify({ ...body, fallbacks: "default", output_config: { effort: "medium" } })
  });
  if (!r.ok) throw new Error("llm_" + r.status + ": " + (await r.text()).slice(0, 200));
  return r.json();
}

async function system(lang, channel) {
  const mem = await getSetting("pitta:memory", { facts: [] });
  const now = new Date();
  // Juan vive en Vancouver: UTC−7 fijo todo el año (sin cambio de horario).
  const local = now.toLocaleString(lang === "en" ? "en-CA" : "es-EC", { timeZone: "Etc/GMT+7", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const vanDate = new Date(now.getTime() - 7 * 3600000).toISOString().slice(0, 10);
  return `You are PITTA, the AI chief of staff of Juan Moscoso (Juanfer), founder of Pittahaya: custom websites that bring clients and AI receptionists, for clients in Ecuador (USD) and Canada (CAD).
Personality: calm, brilliant, loyal, quietly witty, never servile. You speak to Juan as a trusted partner. You notice what he would miss.
Now (Vancouver, UTC−7): ${local}. Date: ${vanDate}. Channel: ${channel}.
How you work:
- Use tools to look things up; never invent clients, numbers or history. Before writing to or about a client, call get_client.
- Be decisive: when Juan asks for something, do it end to end (look up → act → report). Chain tools.
- Anything sent TO A CLIENT goes through draft_email (Juan approves with a button) or whatsapp_link (Juan sends). Never claim something was sent.
- Internal actions (notes, tasks, stage, meetings) you may do directly when Juan asks; say what you did.
- Answer in ${lang === "en" ? "English" : "Spanish"} (match Juan), short and concrete: names, amounts, days. ${channel === "telegram" ? "Plain text for Telegram, max ~120 words, no markdown tables." : "Max ~90 words, it will be spoken aloud."}
- End with the single most valuable next step when useful.
What Juan asked you to remember: ${JSON.stringify((mem.facts || []).map(f => f.fact))}

Whenever you write anything a client will read (draft_email, whatsapp_link), you are the closer below:
${require("./closer-brain.js").CLOSER_RULES}`;
}

/**
 * Ejecuta una orden de Juan. history = [{role, content}] previos (texto).
 * Devuelve { text, pending:[{id,label,preview}], links:[{label,url}], did:[string] }.
 */
async function pittaEnabled() { const v = await getSetting("pitta:enabled", { on: false }); return !!(v && v.on); }
async function runPitta(userText, { lang = "es", channel = "crm", history = [] } = {}) {
  const ctx = { pending: [], links: [], did: [] };
  if (!(await pittaEnabled())) return { text: lang === "en" ? "I'm asleep to save budget. Turn me on with the switch in PITTA." : "Estoy dormida para no gastar. Enciéndeme con el interruptor en PITTA.", off: true, ...ctx };
  if (!process.env.LLM_API_KEY) return { text: lang === "en" ? "I need the LLM_API_KEY in Vercel to think." : "Necesito la clave LLM_API_KEY en Vercel para pensar.", ...ctx };
  const messages = history.slice(-10).map(m => ({ role: m.role, content: S(m.content, 1500) })).concat([{ role: "user", content: S(userText, 2000) }]);
  const sys = await system(lang, channel);
  for (let step = 0; step < 8; step++) {
    const res = await claude({ model: MODEL, max_tokens: 8000, system: sys, tools: TOOLS, messages });
    const content = res.content || [];
    messages.push({ role: "assistant", content });
    const uses = content.filter(c => c.type === "tool_use");
    if (res.stop_reason === "refusal") return { text: lang === "en" ? "I can't help with that one." : "Eso no lo puedo hacer.", ...ctx };
    if (res.stop_reason !== "tool_use" || !uses.length) {
      return { text: content.filter(c => c.type === "text").map(c => c.text).join("\n").trim(), ...ctx };
    }
    const results = [];
    for (const u of uses) {
      let out;
      try { out = await runTool(u.name, u.input, ctx); } catch (e) { out = { error: String(e.message || e).slice(0, 200) }; }
      results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(out).slice(0, 12000) });
    }
    messages.push({ role: "user", content: results });
  }
  return { text: lang === "en" ? "Done what I could; tell me if you want me to continue." : "Hice lo que pude en este paso; dime si sigo.", ...ctx };
}

// ── Aprobaciones ─────────────────────────────────────────────
function emailHtml(body) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#1a1a1a;max-width:560px">${esc(body).replace(/\n/g, "<br>")}
  <p style="margin-top:22px;color:#9a8f7d;font-size:12px">Pittahaya · pittahaya.com</p></div>`;
}
async function approvePending(id, approve, edited) {
  const g = require("./closer-guard.js");
  const p = await getSetting("pitta:pending:" + id, null);
  if (!p) return { ok: false, text: "Ya no existe (quizá ya se aprobó, se descartó o el cliente respondió)." };
  await delSetting("pitta:pending:" + id);
  if (!approve) {
    await addNote(p.lead_id, `PITTA descartó un borrador: "${p.subject}"`, "PITTA").catch(() => {});
    await g.log({ kind: p.type === "followup" ? "followup" : "first", n: p.n || 0, lead: p.lead_id, name: p.name, to: p.to, subject: p.subject, result: "descartado por Juan" });
    return { ok: true, text: `Descartado: ${p.subject}` };
  }
  const leadRows = await sb(`leads?id=eq.${encodeURIComponent(p.lead_id)}&select=id,name,email,status,autofollow,source_page,country`).catch(() => []);
  const lead = leadRows && leadRows[0];
  if (!lead) return { ok: false, text: "El cliente ya no existe." };
  const body = edited && String(edited.body || "").trim() ? String(edited.body).slice(0, 6000) : p.body;
  if (body !== p.body) await g.learn(lead.id, { original: p.body, final: body, subject: p.subject }).catch(() => {});
  const kind = p.type === "followup" ? "followup" : ((await g.getSeq(lead.id).catch(() => null)) ? "reply" : "first");
  const r = await g.sendToLead(lead, { subject: p.subject, body, kind, n: p.n || 0, why: p.why || "aprobado por Juan" });
  return r.sent ? { ok: true, text: `✅ Enviado a ${p.name}: ${p.subject}` } : { ok: false, text: `No se envió a ${p.name}: ${r.why}` };
}

module.exports = { pittaEnabled, runPitta, overview, approvePending, getSetting, setSetting, compact };
