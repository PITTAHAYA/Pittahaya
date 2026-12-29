// lib/closer-brain.js
// ============================================================
// EL CEREBRO DEL CLOSER — un solo lugar que usan TODAS las funciones que
// escriben a clientes (agente PITTA, follow ups, borradores del panel,
// primer correo de un lead nuevo).
//
// Método (con evidencia, no empírico):
//   · Sandler (columna vertebral): contrato previo claro, embudo del dolor,
//     presupuesto y decisión antes de proponer, nada de consultoría gratis,
//     igualdad de estatus (no rogar), reverso negativo cuando presionan.
//   · SPIN (Rackham): preguntas de situación → problema → implicación → beneficio.
//   · Challenger (CEB): enseñar algo nuevo y concreto sobre SU negocio.
//   · Voss: etiquetar emociones, preguntas calibradas ("¿qué…?", "¿cómo…?").
//   · Gong Labs: correos de 50–100 palabras, una sola pregunta, sin presión.
//   · Kahneman: el costo de quedarse igual pesa más que la ganancia.
//   · Belfort: SÓLO la estructura y la seguridad; nada de presión ni urgencia falsa.
//
// Reglas en CÓDIGO (no sólo en el prompt): frases prohibidas, máx. 1 pregunta,
// largo por canal. Si el borrador falla, se reintenta una vez con los errores.
//
// Memoria por cliente en crm_settings 'pitta:mem:<leadId>' (sin tablas nuevas).
// ============================================================
const { sb } = require("./lead-core.js");

// Juan no eligió modelo para escribir: Opus 5.6 por calidad. Se cambia con CLOSER_MODEL.
const MODEL = () => process.env.CLOSER_MODEL || "claude-opus-5-6";
const MEM_MODEL = () => process.env.CLOSER_MEMORY_MODEL || "claude-haiku-5-5";

async function getSetting(key, fallback) {
  try { const r = await sb(`crm_settings?key=eq.${encodeURIComponent(key)}&select=value`); return (r && r[0] && r[0].value) ?? fallback; }
  catch { return fallback; }
}
async function setSetting(key, value) {
  await sb("crm_settings?on_conflict=key", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: { key, value, updated_at: new Date().toISOString() } });
}
const S = (v, n = 2000) => String(v == null ? "" : v).slice(0, n);
const DAY = 86400000;

// ── Las reglas del closer (texto que lee el modelo) ──────────
const CLOSER_RULES = `You are the closer brain of Pittahaya. You write AS Juanfer (Juan Moscoso, founder): direct, close, confident. Equal business stature: never beg, never pressure, never sound needy.

What Pittahaya sells: custom websites that bring clients, and AI receptionists (answer, qualify and book clients 24/7 by web, WhatsApp or phone). Clients in Ecuador (USD) and Canada (CAD).

HOW YOU THINK BEFORE WRITING (in this order):
1. Understand: what does this person want, what worries them, what does staying the same cost them, what is pending. Use only the memory and conversation given.
2. Bring something: one concrete, true observation about THEIR business (Challenger). Never generic.
3. Connect the pain to the fix: in ONE plain sentence say what Pittahaya would do for THEIR specific problem (e.g. "Les hacemos su propia web, con menú, locales y pedidos directos, hecha para salir en Google cuando alguien busca hamburguesas en Baños"). Concrete outcome, no feature list, no price. The person must finish reading knowing exactly what you offer them. Never a message that only asks.
4. One question: a calibrated question ("what…", "how…") that moves the Sandler pain funnel one step: surface problem → impact/cost → what they've tried → how it affects them. Ask about budget and who decides before proposing anything big.
5. Objections ("está caro", "lo pienso", "ahora no", "send me info"): find out what is behind it first; label it ("parece que…", "it sounds like…"). NEVER offer a discount or lower the price. Use the negative reverse when it fits ("quizá no es el momento, y está bien").
6. Ready to buy: stop selling. Propose ONE concrete day and time for a call or next step.
7. Not a fit: say so honestly and kindly.
8. After the sale: stay present so they are happy, come back and refer others.
9. Every conversation needs a next step with a date. If missing, propose one.

LEARNING: messages_that_got_results are real messages that got a reply, a meeting or a sale. Learn their shape (length, opening, type of question). Never copy them. how_juan_edits_drafts shows what Juanfer changes: do it his way from the start.

WRITING RULES:
- Start with something true only for that person. No warm-up lines.
- One idea, one clear offer tied to their pain, and ONE question or low-friction invitation (e.g. "¿Te muestro en 10 minutos cómo se vería la de ustedes?").
- Length: email understandable in 20 seconds (60–110 words body); WhatsApp short (under 70 words); Instagram 3–4 short lines.
- Use the client's language and the form of address they use (tú / usted / first name). Ecuador Spanish if unsure in Spanish.
- Say "recepcionista AI" / "AI receptionist", never "chatbot". Never "premium", never "páginas web premium". No brochure language, no buzzwords, no emoji as structure.
- Never write "espero que se encuentre bien", "solo quería dar seguimiento", "just following up", "just checking in", "hope this finds you well".
- Each follow-up adds something new; the last one closes elegantly and leaves the door open.
- Email: end with just "Juanfer" — Juanfer's Gmail signature (photo, links) is added automatically below; never write contact details, links or a long sign-off. WhatsApp/Instagram: sign "Juanfer · Pittahaya".
- INSTAGRAM DM is its own sale: 2–4 very short lines, like a real person texting, first name or business name, no greeting formula, no subject, no links, no signature block (end "— Juanfer"). Line 1: the specific thing you noticed. Line 2: what you'd do for them, concrete. Line 3: one tiny yes/no ask ("¿Te lo muestro?"). No paragraphs.
- Read it as a busy owner on a phone would before delivering.

LIMITS:
- Never invent prices, results, clients, deadlines, urgency, data or attachments. If something is missing, set needs_juan with the exact question for Juanfer.
- Prices, discounts, deadlines, contracts and complaints → needs_juan true, with your recommendation.
- Medical / dental / clinical clients: no clinical promises or outcomes.
- If seriously asked whether they are talking to an AI, don't deny it, and offer Juanfer.
- If the client replied, asked not to be contacted, or there is nothing useful to add, set skip true and say why.`;

// ── Reglas en código ─────────────────────────────────────────
const BANNED = [
  [/premium/i, "dice 'premium'"],
  [/chat\s?bot/i, "dice 'chatbot' (usa recepcionista AI)"],
  [/espero que (se encuentre|te encuentres|est[eé]s|est[eé]) bien/i, "frase de relleno 'espero que se encuentre bien'"],
  [/hope (this|you('re| are)) (finds you )?well|hope this finds you/i, "frase de relleno 'hope this finds you well'"],
  [/solo quer[ií]a (dar|hacer) seguimiento|s[oó]lo para dar seguimiento/i, "'solo quería dar seguimiento'"],
  [/just (following|checking) (up|in)|circling back|touching base/i, "'just following up'"],
  [/\b(descuento|discount|rebaja|% off)\b/i, "ofrece descuento"],
  [/(soluciones? integrales?|de vanguardia|cutting[- ]edge|world[- ]class|best[- ]in[- ]class|innovador(as)?|state[- ]of[- ]the[- ]art|sinerg)/i, "lenguaje de folleto"],
  [/(última oportunidad|last chance|solo por hoy|only today|oferta (por|de) tiempo limitado|limited time)/i, "urgencia falsa"]
];
const LIMITS = { email: 130, whatsapp: 80, instagram: 55 }; // con la oferta en una línea
const wordCount = (t) => (String(t).trim().match(/\S+/g) || []).length;
function lint(text, channel = "email") {
  const t = String(text || ""), issues = [];
  for (const [re, why] of BANNED) if (re.test(t)) issues.push(why);
  const q = (t.match(/\?/g) || []).length;
  if (q > 1) issues.push(`tiene ${q} preguntas (máximo 1)`);
  const body = t.replace(/\n*[—-]?\s*Juanfer(\s*·\s*Pittahaya)?\s*$/i, "");
  const w = wordCount(body), max = LIMITS[channel] || LIMITS.email;
  if (w > max) issues.push(`muy largo: ${w} palabras (máx. ${max} para ${channel})`);
  if (!w) issues.push("vacío");
  return { ok: !issues.length, issues, words: w, questions: q };
}

// ── Memoria por cliente ──────────────────────────────────────
const memKey = (id) => "pitta:mem:" + id;
const EMPTY_MEM = { wants: "", worries: "", cost_of_staying_same: "", objections: [], pending: "", next_step: { what: "", date: "" }, facts: [], language: "", address: "", budget: "", decision_maker: "", temperature: "", updated: null };
async function getMemory(id) { const m = await getSetting(memKey(id), null); return m ? { ...EMPTY_MEM, ...m } : { ...EMPTY_MEM }; }

// Conversación completa conocida: mensaje original + notas (correos enviados,
// respuestas de Gmail, WhatsApp/Instagram pegados a mano, notas de Juan).
async function conversation(lead, max = 30) {
  const notes = await sb(`lead_notes?lead_id=eq.${encodeURIComponent(lead.id)}&select=content,author,created_at&order=created_at.desc&limit=${max}`).catch(() => []);
  const items = (notes || []).reverse().map((n) => ({ at: String(n.created_at).slice(0, 16).replace("T", " "), by: n.author || "", text: S(n.content, 900) }));
  if (lead.message) items.unshift({ at: String(lead.created_at || "").slice(0, 10), by: "cliente (formulario)", text: S(lead.message, 1200) });
  return items;
}

async function examples(n = 5) {
  const e = await getSetting("pitta:edits", { items: [] });
  const s = await getSetting("pitta:style", { approved: [] }); // muestras de Gmail enviado aprobadas por Juan
  const o = await getSetting("pitta:outcomes", { items: [] });
  const RANK = { won: 3, meeting: 2, proposal_sent: 2, qualified: 1, reply: 1 };
  const worked = (o.items || []).filter((x) => RANK[x.outcome] && x.body).sort((a, b) => RANK[b.outcome] - RANK[a.outcome]).slice(0, 4);
  return {
    worked: worked.map((x) => ({ result: x.outcome, message_type: x.kind === "followup" ? "follow-up " + x.n : x.kind, subject: S(x.subject, 120), body: S(x.body, 600) })),
    edits: (e.items || []).slice(0, n).map((x) => ({ draft: S(x.original, 700), juan_sent: S(x.final, 700) })),
    style: (s.approved || []).slice(0, 8).map((x) => S(x.body || x, 700))
  };
}

// ── Llamada al modelo (HTTP directo, como el resto del proyecto) ──
async function callClaude({ model, system, user, schema, maxTokens = 4000, effort = "medium" }) {
  const key = String(process.env.LLM_API_KEY || "").trim().replace(/^["']|["']$/g, "");
  if (!key) return { error: "no_key" };
  const body = {
    model, max_tokens: maxTokens, system, messages: [{ role: "user", content: user }],
    output_config: { effort, ...(schema ? { format: { type: "json_schema", schema } } : {}) }
  };
  const headers = { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" };
  if (/^claude-(opus|sonnet|fable)/.test(model)) { headers["anthropic-beta"] = "server-side-fallback-2026-07-01"; body.fallbacks = "default"; }
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 55000);
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers, body: JSON.stringify(body), signal: ctrl.signal });
    if (!r.ok) return { error: "llm_" + r.status + ": " + (await r.text()).slice(0, 200) };
    const j = await r.json();
    if (j.stop_reason === "refusal") return { error: "refusal" };
    if (j.stop_reason === "schema_enforcement_failed" || j.stop_reason === "max_tokens") return { error: j.stop_reason };
    const text = (j.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    if (!schema) return { text };
    try { return { json: JSON.parse(text) }; } catch { return { error: "bad_json" }; }
  } catch (e) { return { error: String(e.message || e).slice(0, 120) }; }
  finally { clearTimeout(timer); }
}

const MSG_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["skip", "skip_reason", "subject", "body", "why", "needs_juan", "question_for_juan", "next_step"],
  properties: {
    skip: { type: "boolean" }, skip_reason: { type: "string" },
    subject: { type: "string" }, body: { type: "string" },
    why: { type: "string", description: "One line for Juanfer: what this message does in the sale and why now." },
    needs_juan: { type: "boolean" }, question_for_juan: { type: "string" },
    next_step: { type: "object", additionalProperties: false, required: ["what", "date"], properties: { what: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD or empty" } } }
  }
};

const PURPOSES = {
  cold: "First message to a business WE found (they did not contact us). Structure: (1) the one true observation about their business from why_now / memory facts (the gap that costs them clients), (2) one line on what it costs them (people who search for what they sell can't find them / they pay for something that doesn't bring clients), (3) ONE sentence with the concrete offer that fixes exactly that, using the 'What we would offer' reason (their own website, findable on Google/Maps, direct orders/bookings, AI receptionist if relevant) — outcome-focused, no price, (4) one low-friction question or invitation ('¿Te muestro cómo se vería la de ustedes?', '¿Quién ve esto en el negocio?'). No 'I saw your profile and…' clichés, no hype. Short.",
  first: "First message to a new lead who contacted us. Answer what they asked, show you understood their business, one question that opens the pain funnel, and propose a short call only if they already showed clear intent.",
  reply: "Reply to the client's latest message in the conversation. Respond to what they actually said first.",
  followup: "Follow-up #{n} of 4 to a client who has NOT replied to our email. Add something NEW (an insight about their business, a concrete idea of what their site/receptionist would do for them, a short example) and keep the offer visible in one line. #4 is the last: close elegantly and leave the door open.",
  nudge: "A message Juanfer wants to send now to move this deal forward, based on why-now reasons given.",
  after_sale: "Post-sale check-in: make sure they are happy, spot something useful, and when natural ask for a referral or review."
};

/**
 * Escribe un mensaje para un cliente. Devuelve null si la AI está apagada o no
 * hay clave (quien llama usa su plantilla). Nunca envía nada.
 * → { skip, skip_reason, subject, body, why, needs_juan, question_for_juan, next_step, lint, ai:true }
 */
async function writeMessage({ lead, purpose = "nudge", channel = "email", n = 0, reasons = [], instructions = "", lang } = {}) {
  if (!lead || !process.env.LLM_API_KEY) return null;
  const { pittaEnabled } = require("./pitta-agent.js");
  if (!(await pittaEnabled())) return null;
  const [mem, conv, ex, factsRow] = await Promise.all([getMemory(lead.id), conversation(lead), examples(), getSetting("pitta:memory", { facts: [] })]);
  const language = mem.language || lang || (/\/en\//.test(lead.source_page || "") || lead.country === "ca" ? "en" : "es");
  const today = new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10); // Vancouver, UTC−7 fijo
  const task = (PURPOSES[purpose] || PURPOSES.nudge).replace("{n}", String(n));
  const user = JSON.stringify({
    task, channel, today_vancouver: today, language_hint: language,
    client: { name: lead.name, company: lead.company, service_interest: lead.service, stage: lead.status, country: lead.country, value: Number(lead.deal_value) || 0 },
    client_memory: mem, conversation: conv, why_now: reasons.slice(0, 5),
    juan_rules_and_facts: (factsRow.facts || []).map((f) => f.fact).slice(-30),
    how_juan_edits_drafts: ex.edits, juan_real_emails: ex.style, messages_that_got_results: ex.worked,
    extra_instructions_from_juan: S(instructions, 600)
  });
  const system = CLOSER_RULES + `\n\nOutput the message as JSON. Channel is ${channel}. Body must end with the signature. For WhatsApp/Instagram, subject is "".${channel === "instagram" ? " This is an Instagram DM: follow the INSTAGRAM DM rule exactly." : ""}`;
  let out = await callClaude({ model: MODEL(), system, user, schema: MSG_SCHEMA });
  if (out.error) return { error: out.error };
  let m = out.json, L = m.skip ? { ok: true, issues: [] } : lint(m.body, channel);
  if (!L.ok) {
    const retry = await callClaude({ model: MODEL(), system, user: user + `\n\nYOUR PREVIOUS DRAFT FAILED THE HOUSE RULES: ${L.issues.join("; ")}.\nPrevious draft:\n${m.body}\nRewrite it fixing every issue.`, schema: MSG_SCHEMA });
    if (retry.json) { m = retry.json; L = m.skip ? { ok: true, issues: [] } : lint(m.body, channel); }
  }
  return { ...m, lint: L, ai: true, model: MODEL() };
}

// ── Actualizar la memoria tras cada interacción ──────────────
const MEM_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["wants", "worries", "cost_of_staying_same", "objections", "pending", "next_step", "facts", "language", "address", "budget", "decision_maker", "temperature"],
  properties: {
    wants: { type: "string" }, worries: { type: "string" }, cost_of_staying_same: { type: "string" },
    objections: { type: "array", items: { type: "string" } }, pending: { type: "string" },
    next_step: { type: "object", additionalProperties: false, required: ["what", "date"], properties: { what: { type: "string" }, date: { type: "string" } } },
    facts: { type: "array", items: { type: "string" } }, language: { type: "string", enum: ["es", "en", ""] },
    address: { type: "string", description: "tú, usted, or how they sign/want to be called" },
    budget: { type: "string" }, decision_maker: { type: "string" },
    temperature: { type: "string", enum: ["hot", "warm", "cold", "won", "lost", ""] }
  }
};
/** event = { type:'reply'|'sent'|'note'|'pasted', channel, text } */
async function updateMemory(lead, event) {
  if (!lead || !lead.id || !process.env.LLM_API_KEY) return null;
  const { pittaEnabled } = require("./pitta-agent.js");
  if (!(await pittaEnabled())) return null;
  const [mem, conv] = await Promise.all([getMemory(lead.id), conversation(lead, 20)]);
  const sys = `You maintain a sales memory card for one client of Pittahaya. Update it with the new event. Keep only facts stated in the conversation; never guess. Keep each field short (max ~25 words; facts max 12 items). Dates as YYYY-MM-DD. Today (Vancouver): ${new Date(Date.now() - 7 * 3600000).toISOString().slice(0, 10)}.`;
  const out = await callClaude({ model: MEM_MODEL(), system: sys, user: JSON.stringify({ current_memory: mem, new_event: { ...event, text: S(event && event.text, 2500) }, recent_conversation: conv, client: { name: lead.name, company: lead.company, stage: lead.status } }), schema: MEM_SCHEMA, maxTokens: 2500, effort: "low" });
  if (!out.json) return null;
  const next = { ...out.json, facts: (out.json.facts || []).slice(0, 12), updated: new Date().toISOString() };
  await setSetting(memKey(lead.id), next);
  return next;
}

module.exports = { callClaude, MODEL, MEM_MODEL, CLOSER_RULES, lint, getMemory, conversation, writeMessage, updateMemory, wordCount };
