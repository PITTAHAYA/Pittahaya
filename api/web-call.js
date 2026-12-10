// Llamada web con la recepcionista IA (demo en pittahaya.com).
// El navegador hace POST /api/web-call; aquí se crea la llamada en Retell y
// se devuelve SOLO el access_token de un solo uso. La clave de Retell nunca
// sale del servidor y nunca se escribe en los logs.
//
// Variables de entorno (Vercel → Production):
//   RETELL_API_KEY        clave de la API de Retell
//   RETELL_WEB_AGENT_ID   agent_id del agente "Pittahaya Web Demo"
//   ALLOWED_ORIGINS       https://www.pittahaya.com,https://pittahaya.com
//   UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN  (límite compartido entre instancias)
//   TURNSTILE_SECRET_KEY  (anti-bot; la misma que usa el formulario)
const { sendJson, getClientIp, parseBody } = require("./submit-lead.js")._shared;

const LIMIT_PER_IP_PER_HOUR = 3;
const LIMIT_GLOBAL_PER_DAY = 40;

// Limpia valores pegados en Vercel con espacios o comillas.
const clean = (v) => String(v || "").trim().replace(/^["']|["']$/g, "").trim();

const allowedOrigins = () =>
  clean(process.env.ALLOWED_ORIGINS).split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

// ===== Límite de uso: Upstash si está configurado; si no, memoria de la instancia =====
const memory = new Map();
const memoryHit = (key, ttlSeconds) => {
  const now = Date.now();
  const entry = memory.get(key);
  if (!entry || entry.until < now) {
    memory.set(key, { n: 1, until: now + ttlSeconds * 1000 });
    if (memory.size > 5000) memory.clear();
    return 1;
  }
  entry.n += 1;
  return entry.n;
};

const upstash = async (cmd) => {
  const url = clean(process.env.UPSTASH_REDIS_REST_URL);
  const token = clean(process.env.UPSTASH_REDIS_REST_TOKEN);
  if (!url || !token) return null;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmd)
    });
    if (!r.ok) return null;
    return (await r.json()).result;
  } catch {
    return null;
  }
};

const overLimit = async (key, limit, ttlSeconds) => {
  let n = await upstash(["INCR", key]);
  if (typeof n === "number") {
    if (n === 1) await upstash(["EXPIRE", key, ttlSeconds]);
  } else {
    n = memoryHit(key, ttlSeconds); // sin Upstash: nunca se queda sin límite
  }
  return n > limit;
};

// ===== Turnstile (falla cerrado: esto cuesta minutos de voz) =====
const verifyTurnstile = async (token, ip) => {
  const secret = clean(process.env.TURNSTILE_SECRET_KEY);
  if (!secret) return true; // no configurado: se omite
  if (!token) return false;
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: String(token).slice(0, 2048), remoteip: ip || "" })
    });
    const data = await r.json().catch(() => ({}));
    return data.success === true;
  } catch {
    return false;
  }
};

module.exports = async function handler(req, res) {
  const origin = clean(req.headers.origin);
  const allowed = allowedOrigins();
  const originOk = !!origin && allowed.includes(origin);

  if (originOk) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    if (!originOk) return sendJson(res, 403, { error: "forbidden" });
    res.setHeader("Access-Control-Allow-Methods", "POST");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
    return res.status(204).end();
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return sendJson(res, 405, { error: "method_not_allowed" });
  }
  if (!originOk) return sendJson(res, 403, { error: "forbidden" });

  const apiKey = clean(process.env.RETELL_API_KEY);
  const agentId = clean(process.env.RETELL_WEB_AGENT_ID);
  if (!apiKey || !agentId) {
    console.error("web-call: faltan RETELL_API_KEY o RETELL_WEB_AGENT_ID");
    return sendJson(res, 503, { error: "call_unavailable" });
  }

  let body;
  try {
    body = await parseBody(req);
  } catch {
    return sendJson(res, 413, { error: "payload_too_large" });
  }
  const lang = body && body.lang === "en" ? "en" : "es";
  const ip = getClientIp(req);

  // Sin aceptación expresa de Términos y Privacidad no se inicia (ni se graba) ninguna llamada.
  if (!body || body.privacy_consent !== true) {
    return sendJson(res, 400, { error: "privacy_consent_required" });
  }

  // Primero el anti-bot: un bot no debe gastar el cupo de la gente real.
  if (!(await verifyTurnstile(body && body.turnstileToken, ip))) {
    return sendJson(res, 403, { error: "bot_check_failed" });
  }
  if (await overLimit(`webcall:ip:${ip}`, LIMIT_PER_IP_PER_HOUR, 3600)) {
    return sendJson(res, 429, { error: "too_many_calls" });
  }
  if (await overLimit(`webcall:global:${new Date().toISOString().slice(0, 10)}`, LIMIT_GLOBAL_PER_DAY, 86400)) {
    return sendJson(res, 429, { error: "daily_limit" });
  }

  try {
    const r = await fetch("https://api.retellai.com/v3/create-web-call", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        agent_id: agentId,
        // Las llamadas web no traen número: el agente debe pedirlo.
        // greeting: en Retell, Welcome Message = {{greeting}} para saludar en el idioma de la página.
        retell_llm_dynamic_variables: {
          user_number: "",
          channel: "web",
          site_lang: lang,
          greeting: lang === "en"
            ? "Hi, I'm Pitta, Pittahaya's AI assistant. This call is recorded. How can I help you today?"
            : "Hola, soy Pitta, la asistente de inteligencia artificial de Pittahaya. Esta llamada se graba. ¿En qué le puedo ayudar?"
        },
        metadata: { source: "pittahaya.com web call", lang }
      })
    });
    if (!r.ok) {
      // El mensaje de error de Retell no contiene la clave; se recorta por si acaso.
      const detail = (await r.text().catch(() => "")).replace(/key_[A-Za-z0-9]+/g, "key_***").slice(0, 300);
      console.error("web-call: Retell create-web-call falló", r.status, detail);
      return sendJson(res, 502, { error: "call_unavailable" });
    }
    const data = await r.json().catch(() => ({}));
    if (!data.access_token) return sendJson(res, 502, { error: "call_unavailable" });
    // v3: el navegador necesita también call_id, transport e ice_servers.
    return sendJson(res, 200, {
      accessToken: data.access_token,
      callId: data.call_id,
      transport: data.transport,
      iceServers: data.ice_servers
    });
  } catch {
    console.error("web-call: error de red con Retell");
    return sendJson(res, 502, { error: "call_unavailable" });
  }
};
