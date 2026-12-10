// api/telegram.js
// ============================================================
// Webhook de Telegram: Juan habla con PITTA desde el teléfono.
// · Solo acepta mensajes del chat de Juan (TELEGRAM_CHAT_ID).
// · Verifica la cabecera secreta que Telegram envía (derivada del token).
// · Botones ✅ / ✖️ para aprobar o descartar lo que PITTA preparó.
// ============================================================
const crypto = require("crypto");
const { runPitta, approvePending, getSetting, setSetting, pittaEnabled } = require("../lib/pitta-agent.js");

const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN || "";
const OWNER = () => String(process.env.TELEGRAM_CHAT_ID || "");
const webhookSecret = () => crypto.createHash("sha256").update("pitta-telegram:" + TOKEN()).digest("hex").slice(0, 48);
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function tg(method, payload) {
  const r = await fetch(`https://api.telegram.org/bot${TOKEN()}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!r.ok) console.warn("tg_" + method, r.status, (await r.text()).slice(0, 200));
  return r.ok ? r.json() : null;
}

// Envía la respuesta de PITTA con botones de aprobación y enlaces.
async function deliver(chatId, out) {
  let text = out.text || "…";
  if (out.did && out.did.length) text += "\n\n" + out.did.join("\n");
  const kb = [];
  for (const p of out.pending || []) {
    await tg("sendMessage", { chat_id: chatId, text: `${p.label}\n\n${p.preview}`, reply_markup: { inline_keyboard: [[{ text: "✅ Enviar", callback_data: "ok:" + p.id }, { text: "✖️ Descartar", callback_data: "no:" + p.id }]] } });
  }
  for (const l of out.links || []) kb.push([{ text: l.label, url: l.url }]);
  await tg("sendMessage", { chat_id: chatId, text: text.slice(0, 3900), disable_web_page_preview: true, ...(kb.length ? { reply_markup: { inline_keyboard: kb } } : {}) });
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  if (!TOKEN() || !OWNER()) return res.status(200).json({ ok: false, reason: "not_configured" });
  if (!safeEq(req.headers["x-telegram-bot-api-secret-token"] || "", webhookSecret())) return res.status(401).end();
  const u = req.body || {};
  try {
    // Botones de aprobación
    if (u.callback_query) {
      const cq = u.callback_query;
      if (String(cq.message && cq.message.chat && cq.message.chat.id) !== OWNER()) return res.status(200).end();
      const [kind, id] = String(cq.data || "").split(":");
      const r = await approvePending(id, kind === "ok");
      await tg("answerCallbackQuery", { callback_query_id: cq.id, text: r.text.slice(0, 190) });
      await tg("editMessageText", { chat_id: cq.message.chat.id, message_id: cq.message.message_id, text: `${cq.message.text}\n\n${r.text}`.slice(0, 3900) });
      return res.status(200).end();
    }
    const m = u.message || u.edited_message;
    if (!m || String(m.chat && m.chat.id) !== OWNER()) return res.status(200).end(); // solo Juan
    const chatId = m.chat.id;
    if (m.voice || m.audio) {
      await tg("sendMessage", { chat_id: chatId, text: "Todavía no escucho audios (para cuidar tu presupuesto). Usa el micrófono del teclado para dictarme 🎙" });
      return res.status(200).end();
    }
    const text = String(m.text || "").trim();
    if (!text) return res.status(200).end();
    if (/^\/(on|encender)$/i.test(text)) { await setSetting("pitta:enabled", { on: true, at: new Date().toISOString() }); await tg("sendMessage", { chat_id: chatId, text: "PITTA encendida ✨" }); return res.status(200).end(); }
    if (/^\/(off|apagar)$/i.test(text)) { await setSetting("pitta:enabled", { on: false, at: new Date().toISOString() }); await tg("sendMessage", { chat_id: chatId, text: "PITTA apagada. No gasto nada hasta que me enciendas (/on)." }); return res.status(200).end(); }
    if (text === "/start") { await tg("sendMessage", { chat_id: chatId, text: "PITTA en línea, Juan. Pregúntame o pídeme lo que necesites: \"¿qué tengo hoy?\", \"escríbele a Mario\", \"agenda a Sofía el viernes 10am\"." }); return res.status(200).end(); }
    await tg("sendChatAction", { chat_id: chatId, action: "typing" });
    const lang = /^[\x00-\x7F]*$/.test(text) && /\b(the|what|who|how|send|today|please|my)\b/i.test(text) ? "en" : "es";
    const hist = (await getSetting("pitta:tgchat", { h: [] })).h || [];
    const out = await runPitta(text, { lang, channel: "telegram", history: hist });
    await deliver(chatId, out);
    await setSetting("pitta:tgchat", { h: hist.concat([{ role: "user", content: text }, { role: "assistant", content: out.text || "" }]).slice(-12) });
  } catch (e) {
    console.error("telegram_webhook", e.message);
    try { await tg("sendMessage", { chat_id: OWNER(), text: "Tuve un problema procesando eso: " + String(e.message).slice(0, 160) }); } catch {}
  }
  return res.status(200).end();
};
module.exports.webhookSecret = webhookSecret;
module.exports.deliver = deliver;
module.exports.tg = tg;
