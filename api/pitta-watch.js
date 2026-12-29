// api/pitta-watch.js
// ============================================================
// PITTA vigila el negocio aunque nadie abra el CRM (Vercel Cron cada 10 min).
// · Lead nuevo → lo analiza, prepara la primera respuesta y te escribe por
//   Telegram con botón ✅ Enviar (nada sale sin tu aprobación).
// · Cada mañana (8:00 Ecuador) → informe del día por Telegram.
// Seguridad: exige CRON_SECRET (como el cron de seguimientos).
// ============================================================
const crypto = require("crypto");
const { runPitta, getSetting, setSetting, pittaEnabled } = require("../lib/pitta-agent.js");
const { sb } = require("../lib/lead-core.js");
const { deliver, tg } = require("./telegram.js");

const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  const auth = String(req.headers.authorization || "");
  if (!secret || !safeEq(auth.replace(/^Bearer /, ""), secret)) return res.status(401).json({ ok: false });
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!process.env.TELEGRAM_BOT_TOKEN || !chat) return res.status(200).json({ ok: true, skipped: "telegram_not_configured" });

  if (!(await pittaEnabled())) return res.status(200).json({ ok: true, skipped: "pitta_off" });
  const state = await getSetting("pitta:state", {});
  const auto = { newLead: true, brief: true, briefHour: 8, ...(await getSetting("automations", {})) };
  const now = new Date();
  const out = { newLeads: 0, brief: false };

  // 1) Leads nuevos desde la última revisión
  const since = state.lastCheck || new Date(now - 15 * 60000).toISOString();
  if (auto.newLead) try {
    const fresh = await sb(`leads?select=id,name,company,service,country,created_at&created_at=gt.${encodeURIComponent(since)}&order=created_at.asc&limit=5`) || [];
    for (const l of fresh) {
      const r = await runPitta(
        `A new lead just arrived: id ${l.id}. Look at the client with get_client, then (1) tell me in 2 short sentences who they are, what they want and how valuable/urgent it looks, and (2) prepare the first reply email with draft_email (following the closer rules: their language, start with something true about their business, one question that opens the pain funnel; propose a short call only if they already showed clear intent). If they have no email, give me a whatsapp_link instead.`,
        { lang: "es", channel: "telegram" });
      r.text = `⚡ Lead nuevo: ${l.name}${l.company && l.company !== "—" ? " (" + l.company + ")" : ""}\n\n${r.text}`;
      await deliver(chat, r);
      out.newLeads++;
    }
  } catch (e) { console.error("pitta_watch_leads", e.message); }

  // 2) Informe de la mañana (una vez al día, desde las 8:00 de Ecuador)
  // Hora del negocio: Vancouver, UTC−7 fijo (B.C. ya no cambia la hora).
  const { wall } = require("../lib/gcal.js"), w = wall(now.getTime());
  const ecHour = Number(w.hm.slice(0, 2)), ecDay = w.date;
  if (auto.brief && ecHour >= auto.briefHour && state.lastBrief !== ecDay) {
    try {
      const r = await runPitta("Give me my morning briefing: call business_overview, then tell me who is waiting for a reply, meetings today, who is going silent (names and days), money owed, and the one thing I should do first. Warm greeting, max 120 words.", { lang: "es", channel: "telegram" });
      r.text = "☀️ " + r.text;
      await deliver(chat, r);
      state.lastBrief = ecDay; out.brief = true;
    } catch (e) { console.error("pitta_watch_brief", e.message); }
  }

  state.lastCheck = now.toISOString();
  await setSetting("pitta:state", state);
  return res.status(200).json({ ok: true, ...out });
};
