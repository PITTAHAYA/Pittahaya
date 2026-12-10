// api/chat-geo.js
// ============================================================
// El widget del chat de pittahaya.com llama aquí una vez por sesión. Guarda el
// PAÍS del visitante (detectado por Vercel desde su IP, nunca lo que mande el
// navegador) para esa sesión, así el lead del chat sale con su bandera real
// (🇪🇨 / 🇨🇦) aunque el bot corra en otro servidor.
// Seguridad: solo mismo origen, sessionId con formato UUID, límite por IP y
// solo escribe claves "chatgeo:<uuid>" en crm_settings.
// ============================================================
const { sb, makeLimiter } = require("../lib/lead-core.js");
const { sendJson, getClientIp, parseBody } = require("./submit-lead.js")._shared;

const tooMany = makeLimiter(60 * 1000, 20);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const sameOrigin = (req) => {
  const o = req.headers.origin || req.headers.referer || "";
  try { return new URL(o).host === req.headers.host; } catch { return false; }
};

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { ok: false });
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false });
  if (tooMany(getClientIp(req))) return sendJson(res, 429, { ok: false });

  let body;
  try { body = await parseBody(req); } catch { return sendJson(res, 400, { ok: false }); }
  const id = String((body && body.sessionId) || "").trim().toLowerCase();
  if (!UUID.test(id)) return sendJson(res, 400, { ok: false });

  const country = String(req.headers["x-vercel-ip-country"] || "").toUpperCase().slice(0, 2) || null;
  const tz = String(req.headers["x-vercel-ip-timezone"] || "").slice(0, 60) || null;
  if (!country && !tz) return sendJson(res, 200, { ok: true, stored: false });

  try {
    await sb("crm_settings?on_conflict=key", {
      method: "POST",
      prefer: "resolution=merge-duplicates,return=minimal",
      body: { key: "chatgeo:" + id, value: { country, tz, at: new Date().toISOString() }, updated_at: new Date().toISOString() }
    });
  } catch (e) {
    console.warn("chat_geo_store_failed", e.message);
  }
  return sendJson(res, 200, { ok: true });
};
