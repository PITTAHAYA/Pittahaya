// lib/morning.js
// ============================================================
// RESUMEN DE LA MAÑANA — lo que Juanfer tiene que hacer hoy para vender,
// en orden. Sale de datos reales y de la memoria del closer; la lista NO gasta
// IA. Se ve en Hoy ("Del closer") y alimenta el Informe de la mañana que
// api/pitta-watch.js envía por Telegram a la hora elegida en Automático.
// ============================================================
const { sb, telegram, crmLink } = require("./lead-core.js");
const g = require("./closer-guard.js");

const DAY = 86400000;
const vanDate = (ms = Date.now()) => new Date(ms - 7 * 3600000).toISOString().slice(0, 10); // Vancouver, UTC−7 fijo
const OPEN = ["new", "contacted", "qualified", "proposal_sent"];
const S = (v, n = 120) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);

async function settingsLike(prefix) {
  return (await sb(`crm_settings?key=like.${encodeURIComponent(prefix + "%")}&select=key,value`).catch(() => [])) || [];
}

/** → { date, items:[{kind, lead_id, name, text, why}], counts } en orden de prioridad */
async function build() {
  const today = vanDate();
  const [leads, seqs, mems, pend, tasks] = await Promise.all([
    sb("leads?select=id,name,company,status,deal_value,amount_paid,currency,country,payment_due,created_at&order=created_at.desc&limit=600").catch(() => []),
    settingsLike("pitta:seq:"), settingsLike("pitta:mem:"), settingsLike("pitta:pending:"),
    sb(`lead_tasks?completed=eq.false&due_date=lte.${today}&select=lead_id,title,due_date&limit=300`).catch(() => [])
  ]);
  const L = Object.fromEntries((leads || []).map((l) => [l.id, l]));
  const name = (id) => (L[id] && L[id].name) || "un cliente";
  const items = [];

  // 1. Te respondieron y todavía no contestas (el dinero está aquí)
  for (const r of seqs) {
    const id = r.key.slice("pitta:seq:".length), s = r.value || {};
    if (!L[id] || !s.stopped || !/respond/.test(s.stopped.why || "")) continue;
    const after = (s.touches || []).some((t) => t.at > s.stopped.at);
    if (!after && Date.now() - new Date(s.stopped.at) < 21 * DAY) items.push({ kind: "reply", lead_id: id, name: name(id), text: `${name(id)} te respondió`, why: `hace ${Math.max(0, Math.floor((Date.now() - new Date(s.stopped.at)) / DAY))} d`, p: 100 });
  }
  // 2. Borradores esperando tu aprobación
  for (const r of pend) { const p = r.value || {}; if (L[p.lead_id]) items.push({ kind: "approve", lead_id: p.lead_id, name: p.name || name(p.lead_id), text: `Aprobar: "${S(p.subject, 60)}"`, why: p.type === "followup" ? `follow up #${p.n}` : "primer correo", p: 90 }); }
  // 3. Próximo paso acordado (memoria del closer) que vence hoy o ya venció
  for (const r of mems) {
    const id = r.key.slice("pitta:mem:".length), m = r.value || {}, ns = m.next_step || {};
    if (!L[id] || !OPEN.includes(L[id].status) || !ns.what || !/^\d{4}-\d{2}-\d{2}$/.test(ns.date || "") || ns.date > today) continue;
    const late = Math.round((new Date(today) - new Date(ns.date)) / DAY);
    items.push({ kind: "next", lead_id: id, name: name(id), text: `${name(id)}: ${S(ns.what, 90)}`, why: late > 0 ? `vencido hace ${late} d` : "hoy", p: 80 + Math.min(late, 10) });
  }
  // 4. Tareas que vencen hoy (incluye reuniones 📅)
  for (const t of tasks || []) if (L[t.lead_id]) items.push({ kind: /^📅/.test(t.title || "") ? "meeting" : "task", lead_id: t.lead_id, name: name(t.lead_id), text: S(t.title, 90), why: t.due_date < today ? "vencida" : "hoy", p: /^📅/.test(t.title || "") ? 95 : 70 });
  // 5. Leads nuevos sin primera respuesta
  for (const l of leads || []) if (l.status === "new") { const d = Math.floor((Date.now() - new Date(l.created_at)) / DAY); items.push({ kind: "new", lead_id: l.id, name: l.name, text: `Responder a ${l.name}${l.company ? " (" + S(l.company, 40) + ")" : ""}`, why: d ? `espera hace ${d} d` : "llegó hoy", p: 85 + Math.min(d, 10) }); }
  // 6. Follow ups que salen hoy (para que sepas qué va a pasar)
  for (const r of seqs) {
    const id = r.key.slice("pitta:seq:".length), s = r.value || {};
    if (!L[id] || s.stopped || !s.anchorAt) continue;
    const n = (s.touches || []).filter((t) => t.kind === "followup").length;
    if (n >= g.FU_DAYS.length) continue;
    if (vanDate(new Date(s.anchorAt).getTime() + g.FU_DAYS[n] * DAY) <= today) items.push({ kind: "followup", lead_id: id, name: name(id), text: `Follow up #${n + 1} a ${name(id)}`, why: "toca hoy", p: 40 });
  }
  // 7. Cobros vencidos
  for (const l of leads || []) {
    const owe = (Number(l.deal_value) || 0) - (Number(l.amount_paid) || 0);
    if (l.status === "won" && owe > 0 && l.payment_due && l.payment_due <= today) items.push({ kind: "collect", lead_id: l.id, name: l.name, text: `Cobrar ${owe.toLocaleString("en-US")} ${l.currency || (l.country === "ca" ? "CAD" : "USD")} a ${l.name}`, why: l.payment_due < today ? "vencido" : "vence hoy", p: 60 });
  }
  // Un cliente aparece una vez por tipo; orden por prioridad
  const seen = new Set();
  const out = items.sort((a, b) => b.p - a.p).filter((x) => { const k = x.kind + x.lead_id + x.text; if (seen.has(k)) return false; seen.add(k); return true; }).map(({ p, ...x }) => x);
  const counts = out.reduce((a, x) => ((a[x.kind] = (a[x.kind] || 0) + 1), a), {});
  return { date: today, items: out, counts };
}

const ICON = { reply: "💬", approve: "✍️", next: "🎯", meeting: "📅", task: "✅", new: "🆕", followup: "📨", collect: "💵" };
function toText(sum, max = 12) {
  if (!sum.items.length) return `Buenos días, Juanfer. Hoy nadie te espera: buen día para prospectar (Clientes → Desde captura).`;
  const lines = sum.items.slice(0, max).map((x) => `${ICON[x.kind] || "•"} ${x.text} · ${x.why}`);
  const more = sum.items.length > max ? `\n…y ${sum.items.length - max} más en Hoy.` : "";
  return `Buenos días, Juanfer. Hoy, en orden:\n\n${lines.join("\n")}${more}\n\n${crmLink("").split("?")[0]}`;
}

/** Envío manual desde Hoy ("A Telegram"). El automático lo hace api/pitta-watch.js. */
async function sendNow() {
  const sum = await build();
  await telegram(toText(sum));
  return { sent: true, ...sum };
}

module.exports = { build, toText, sendNow, vanDate };
