const RESEND_ENDPOINT = "https://api.resend.com/emails";
const { randomUUID } = require("crypto");
const MAX_BODY_BYTES = 10000;
const MAX_TEXT_LENGTH = 2000;
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;
const recentRequests = new Map();

const responseHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"
};

const cleanText = (value, maxLength = 220) =>
  String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);

const cleanMessage = (value) =>
  String(value || "")
    .replace(/\r\n/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, MAX_TEXT_LENGTH);

const escapeHtml = (value) =>
  String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

const isEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").toLowerCase());

const parseJsonSafe = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const normalizeSupabaseUrl = (value) =>
  String(value || "")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(?:rest|auth)\/v1$/, "");

const sendJson = (res, status, body) => {
  Object.entries(responseHeaders).forEach(([key, value]) => res.setHeader(key, value));
  return res.status(status).json(body);
};

const getClientIp = (req) => {
  // x-real-ip / x-vercel-forwarded-for los fija Vercel; el primer valor de
  // x-forwarded-for lo puede inventar el visitante para evadir el límite.
  const platform = req.headers["x-real-ip"] || req.headers["x-vercel-forwarded-for"];
  if (platform) return String(platform).split(",")[0].trim();
  const forwarded = req.headers["x-forwarded-for"];
  if (forwarded) return String(forwarded).split(",").pop().trim();
  return req.socket?.remoteAddress || "unknown";
};

const isSameOrigin = (req) => {
  const origin  = req.headers.origin;
  const referer = req.headers.referer || req.headers.referrer;
  const host    = req.headers.host;

  // Browsers always send Origin OR Referer for non-trivial POSTs.
  // Missing both = curl/scripted request → reject.
  if (!origin && !referer) return false;

  try {
    if (origin)  return new URL(origin).host === host;
    if (referer) return new URL(referer).host === host;
  } catch { return false; }

  return false;
};

const isRateLimited = (ip) => {
  const now = Date.now();
  const requests = (recentRequests.get(ip) || []).filter((time) => now - time < WINDOW_MS);
  requests.push(now);
  recentRequests.set(ip, requests);
  if (recentRequests.size > 5000) recentRequests.clear(); // evita crecer sin límite
  return requests.length > MAX_REQUESTS_PER_WINDOW;
};

const parseBody = async (req) => {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    if (req.body.length > MAX_BODY_BYTES) throw new Error("payload_too_large");
    try {
      return JSON.parse(req.body);
    } catch {
      return Object.fromEntries(new URLSearchParams(req.body));
    }
  }

  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const rawBody = Buffer.concat(chunks).toString("utf8");
  if (rawBody.length > MAX_BODY_BYTES) throw new Error("payload_too_large");
  if (!rawBody) return {};

  const contentType = req.headers["content-type"] || "";
  if (contentType.includes("application/json")) return JSON.parse(rawBody);
  if (contentType.includes("application/x-www-form-urlencoded")) {
    return Object.fromEntries(new URLSearchParams(rawBody));
  }
  throw new Error("unsupported_content_type");
};


// ── Prueba de consentimiento (LOPDP Art. 8 / PIPEDA) ─────────────
// Un solo lugar define QUÉ se guarda como prueba. El texto y la versión los
// pone el servidor (nunca se confía en lo que mande el navegador).
const CONSENT_VERSION = "3.3"; // Política de Privacidad 3.3 y Términos 3.3
const CONSENT_TEXTS = {
  form: {
    es: "He leído y acepto la Política de Privacidad y los Términos. Autorizo el tratamiento de mis datos para responder a mi solicitud.",
    en: "I have read and accept the Privacy Policy and Terms. I consent to the processing of my data to handle my request."
  },
  chat: {
    es: "Acepto la Política de Privacidad y los Términos.",
    en: "I accept the Privacy Policy and the Terms."
  },
  web_call: {
    es: "Hablarás con una IA y la llamada se graba. Acepto los Términos y la Política de Privacidad.",
    en: "You'll talk to an AI and the call is recorded. I accept the Terms and the Privacy Policy."
  },
  voice_agent: {
    es: "Consentimiento verbal dado al agente de voz IA durante la llamada (Política de Privacidad y Términos).",
    en: "Verbal consent given to the AI voice agent during the call (Privacy Policy and Terms)."
  }
};
const buildConsent = ({ accepted, source, lang, ip, userAgent }) => {
  const ok = accepted === true;
  const l = lang === "en" ? "en" : "es";
  const src = CONSENT_TEXTS[source] ? source : "form";
  return {
    privacy_consent: ok,
    consent_at: ok ? new Date().toISOString() : null,            // hora del servidor
    consent_version: ok ? CONSENT_VERSION : null,
    consent_text: ok ? CONSENT_TEXTS[src][l] : null,
    consent_source: ok ? src : null,
    consent_lang: ok ? l : null,
    consent_ip: ok ? (cleanText(ip, 80) || null) : null,
    consent_user_agent: ok ? (cleanText(userAgent, 300) || null) : null
  };
};
const CONSENT_FIELDS = ["privacy_consent", "consent_at", "consent_version", "consent_text", "consent_source", "consent_lang", "consent_ip", "consent_user_agent"];


// ── País del lead (🇪🇨 / 🇨🇦) ──────────────────────────────────────
// Señales en orden de confianza: país por IP (Vercel), zona horaria,
// prefijo telefónico y, al final, el idioma. Solo opera en EC y CA.
const CA_TZ = /^America\/(Vancouver|Toronto|Edmonton|Winnipeg|Halifax|St_Johns|Regina|Montreal|Moncton|Whitehorse|Yellowknife|Iqaluit|Dawson|Dawson_Creek|Fort_Nelson|Glace_Bay|Goose_Bay|Swift_Current|Rankin_Inlet|Resolute|Cambridge_Bay|Inuvik|Atikokan|Blanc-Sablon|Creston)$/;
const detectCountry = ({ ipCountry, timezone, phone, lang } = {}) => {
  const ipc = String(ipCountry || "").toUpperCase();
  if (ipc === "CA") return "ca";
  if (ipc === "EC") return "ec";
  const tz = String(timezone || "");
  if (CA_TZ.test(tz)) return "ca";
  if (/^(America\/Guayaquil|Pacific\/Galapagos)$/.test(tz)) return "ec";
  const d = String(phone || "").replace(/[^\d+]/g, "");
  if (/^\+?593/.test(d)) return "ec";
  if (/^\+1\d{10}$/.test(d)) return "ca";
  if (lang === "en") return "ca";
  if (lang === "es") return "ec";
  return null;
};

const mapLead = (body, req) => {
  const service = cleanText(body.service || body.servicio || body.plan || body.need, 120);
  // The contact form's "what you need" dropdown is the client's selection —
  // surface it as the selected plan too (so the CRM "Plan seleccionado" fills).
  const plan = cleanText(body.crm_plan || body.selected_plan || body.package || body.plan || body.service, 120);
  const message = cleanMessage(body.message || body.mensaje);

  let priority = "cold";
  if (message.length > 120 || /premium|rediseño|landing|empresa|web/i.test(service)) priority = "warm";
  if (/urgente|cotizar|precio|premium|alta gama|empresa/i.test(message)) priority = "hot";

  return {
    name: cleanText(body.name || body.nombre, 100),
    email: cleanText(body.email || body.correo, 200),
    phone: cleanText(body.phone || body.telefono, 40) || null,
    company: cleanText(body.company || body.negocio || body.brand, 200),
    service,
    plan,
    message,
    source_page: cleanText(body.source_page || body.source || req.headers.referer, 500),
    source_demo: cleanText(body.source_demo || body.demo, 200) || null,
    status: "new",
    priority,
    ip_address: getClientIp(req),
    user_agent: cleanText(req.headers["user-agent"], 300),
    utm_source: cleanText(body.utm_source, 100) || null,
    utm_medium: cleanText(body.utm_medium, 100) || null,
    utm_campaign: cleanText(body.utm_campaign, 100) || null,
    country: detectCountry({
      ipCountry: req.headers["x-vercel-ip-country"],
      timezone: req.headers["x-vercel-ip-timezone"] || body.timezone,
      phone: body.phone || body.telefono,
      lang: /\/en\//.test(String(body.source_page || req.headers.referer || "")) ? "en" : "es"
    }) || "ec",
    // Prueba completa del consentimiento (ver buildConsent).
    ...buildConsent({
      accepted: body.privacy_consent === "yes" || body.privacy_consent === true || body.privacy_consent === "true",
      source: "form",
      lang: /\/en\//.test(String(body.source_page || req.headers.referer || "")) ? "en" : "es",
      ip: getClientIp(req),
      userAgent: req.headers["user-agent"]
    })
  };
};

// Columnas que podrían no existir si aún no se corrió la migración. Si falta
// alguna, se quita SOLO esa (no todas) para no perder el lead, y se registra un
// error visible [CONSENT-NOT-SAVED] — el aviso también va en el correo admin.
const OPTIONAL_LEAD_FIELDS = [...CONSENT_FIELDS, "social", "country"];
const missingColumnOf = (details) => {
  const m = /'([a-z_]+)' column/i.exec(details || "") || /column "?([a-z_]+)"? (?:of relation|does not exist)/i.exec(details || "");
  return m ? m[1] : null;
};

const insertLead = async (lead, allowRetry = true) => {
  const supabaseUrl = normalizeSupabaseUrl(process.env.SUPABASE_URL);
  const serviceKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    throw new Error("missing_supabase_config");
  }

  let endpoint;
  try {
    endpoint = new URL("/rest/v1/leads?select=id", supabaseUrl.replace(/\/$/, ""));
  } catch {
    throw new Error("invalid_supabase_url");
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(lead)
  });

  const text = await response.text();
  if (!response.ok) {
    const supabaseError = parseJsonSafe(text) || {};
    const error = new Error("supabase_insert_failed");
    error.status = response.status;
    error.supabaseCode = supabaseError.code || "";
    error.details = String(supabaseError.message || text || "").slice(0, 500);

    if (response.status === 401 || response.status === 403 || error.details.includes("JWT")) {
      error.message = "supabase_auth_failed";
    } else if (error.supabaseCode === "42P01" || error.details.toLowerCase().includes("relation") || error.details.toLowerCase().includes("does not exist")) {
      error.message = "supabase_table_missing";
    } else if (error.supabaseCode === "PGRST204" || error.details.toLowerCase().includes("column")) {
      error.message = "supabase_schema_mismatch";
      // Quita solo la columna que Supabase dice que falta y reintenta (máx. 10).
      const col = missingColumnOf(error.details);
      if (allowRetry !== false && col && col in lead && OPTIONAL_LEAD_FIELDS.includes(col)) {
        const dropped = [...(lead.__dropped || []), col];
        if (CONSENT_FIELDS.includes(col)) {
          console.error("[CONSENT-NOT-SAVED] Falta la columna leads." + col + " — corre sql/crm-consent-upgrade.sql en Supabase. El lead se guarda igual.");
        }
        const next = { ...lead };
        delete next[col];
        Object.defineProperty(next, "__dropped", { value: dropped, enumerable: false });
        const tries = typeof allowRetry === "number" ? allowRetry : 10;
        if (tries > 0) return insertLead(next, tries - 1);
      }
    }

    console.error("Supabase insert failed", {
      status: error.status,
      code: error.supabaseCode,
      message: error.message,
      details: error.details
    });
    throw error;
  }

  const data = text ? JSON.parse(text) : [];
  const row = Array.isArray(data) ? data[0] : data;
  if (row && lead.__dropped && lead.__dropped.length) Object.defineProperty(row, "droppedColumns", { value: lead.__dropped, enumerable: false });
  return row;
};

const sendAdminNotification = async (lead, leadId) => {
  if (!process.env.RESEND_API_KEY) return;

  const toEmail = process.env.LEAD_TO_EMAIL || "jfmcorp@jfmcorporation.com";
  const fromEmail = process.env.LEAD_FROM_EMAIL || "Pittahaya <hola@jfmcorporation.com>";
  const crmUrl = `${process.env.NEXT_PUBLIC_SITE_URL || "https://www.pittahaya.com"}/crm/pitta/?client=${encodeURIComponent(leadId || "")}`;
  const priorityLabel = { hot: "Hot", warm: "Warm", cold: "Cold" }[lead.priority] || "Cold";

  const safe = Object.fromEntries(Object.entries(lead).map(([key, value]) => [key, escapeHtml(value)]));
  const prioColor = { Hot: "#ef4444", Warm: "#f59e0b", Cold: "#60a5fa" }[priorityLabel] || "#60a5fa";
  const row = (label, value) => `<tr><td style="padding:7px 0;color:#6b7280;width:130px;vertical-align:top">${label}</td><td style="padding:7px 0;color:#111;font-weight:600;line-height:1.55">${value}</td></tr>`;
  const html = `
  <div style="background:#f3f4f6;padding:24px;font-family:Arial,Helvetica,sans-serif">
    <div style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
      <div style="height:5px;background:linear-gradient(90deg,#e6bf74,#e83487)"></div>
      <div style="padding:26px 28px">
        <p style="margin:0 0 6px;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#9ca3af">Pittahaya · Nuevo lead</p>
        <h2 style="margin:0 0 8px;font-size:23px;color:#111">${safe.name}</h2>
        <span style="display:inline-block;font-size:11px;font-weight:700;color:#fff;background:${prioColor};border-radius:999px;padding:3px 11px;text-transform:uppercase;letter-spacing:.04em">${escapeHtml(priorityLabel)}</span>
        <table style="width:100%;border-collapse:collapse;margin-top:18px;font-size:14px">
          ${row("Correo", `<a href="mailto:${safe.email}" style="color:#e83487;font-weight:600;text-decoration:none">${safe.email}</a>`)}
          ${lead.phone ? row("Teléfono", safe.phone) : ""}
          ${row("Negocio", safe.company || "—")}
          ${row("Servicio / Plan", safe.service || safe.plan || "—")}
          ${row("Mensaje", `<span style="color:#374151;font-weight:400">${escapeHtml(lead.message).replace(/\n/g, "<br>")}</span>`)}
          ${row("Fuente", `<span style="color:#9ca3af;font-weight:400;font-size:12px">${safe.source_page || "—"}</span>`)}
          ${row("Consentimiento", lead.privacy_consent
            ? `<span style="color:#16a34a">✓ Aceptó Política de Privacidad y Términos${lead.consent_version ? " v" + escapeHtml(lead.consent_version) : ""}</span>${lead.consent_at ? `<span style="color:#9ca3af;font-weight:400;font-size:12px"> · ${escapeHtml(String(lead.consent_at))}${lead.consent_source ? " · " + escapeHtml(lead.consent_source) : ""}</span>` : ""}${lead.__consentWarning ? `<div style="color:#dc2626;font-size:12px;margin-top:4px">⚠ ${escapeHtml(lead.__consentWarning)}</div>` : ""}`
            : `<span style="color:#9ca3af;font-weight:400">—</span>`)}
        </table>
        ${leadId ? `<a href="${escapeHtml(crmUrl)}" style="display:inline-block;margin-top:22px;background:linear-gradient(135deg,#e6bf74,#e83487);color:#fff;text-decoration:none;font-weight:700;padding:11px 22px;border-radius:8px;font-size:14px">Ver lead en el CRM →</a>` : ""}
      </div>
    </div>
  </div>`;

  const text = [
    "Nuevo lead guardado en Pittahaya CRM",
    "",
    `Nombre: ${lead.name}`,
    `Correo: ${lead.email}`,
    `Negocio o marca: ${lead.company || "—"}`,
    `Servicio: ${lead.service || "—"}`,
    `Prioridad: ${priorityLabel}`,
    `Fuente: ${lead.source_page || "—"}`,
    "",
    "Mensaje:",
    lead.message
  ].join("\n");

  const response = await fetch(RESEND_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
      "User-Agent": "pittahaya-crm-lead-form/1.0"
    },
    body: JSON.stringify({
      from: fromEmail,
      to: [toEmail],
      reply_to: lead.email,
      subject: `Nuevo lead CRM de ${lead.name}`,
      html,
      text
    })
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    console.error("Resend notification failed", response.status, errorText.slice(0, 500));
  }
};

// ── Auto-confirmation email sent to the LEAD (the customer) ──────
// Branded, bilingual (ES/EN by source page), reply-to = company inbox so
// any reply lands in Gmail. Never throws — a mail failure must not break
// the lead save or the success response.
const sendLeadConfirmation = async (lead) => {
  if (!process.env.RESEND_API_KEY) return;
  if (!isEmail(lead.email)) return;

  const fromEmail = process.env.LEAD_FROM_EMAIL || "Pittahaya <hola@jfmcorporation.com>";
  const replyTo   = process.env.LEAD_TO_EMAIL || "jfmcorp@jfmcorporation.com";
  const inEn      = /\/en\//.test(lead.source_page || "");
  const firstName = (lead.name || "").trim().split(/\s+/)[0] || "";
  const safeName  = escapeHtml(firstName);
  const safeService = escapeHtml(lead.service || "");

  const t = inEn ? {
    subject: "We got your message — Pittahaya",
    hi: safeName ? `Hi ${safeName} 👋` : "Hi there 👋",
    p1: "Thanks for reaching out to Pittahaya. We've received your request and a real person on our team will reply within 24 hours.",
    p2: safeService ? `What you told us you need: <strong>${safeService}</strong>.` : "",
    p3: "In the meantime, feel free to reply to this email with anything you'd like to add — it comes straight to us.",
    cta: "While you wait, take a look at our work:",
    ctaLabel: "See our demos",
    ctaUrl: "https://www.pittahaya.com/en/portfolio.html",
    sign: "— The Pittahaya team",
    foot: "Premium websites & AI automation · pittahaya.com"
  } : {
    subject: "Recibimos tu mensaje — Pittahaya",
    hi: safeName ? `¡Hola ${safeName}! 👋` : "¡Hola! 👋",
    p1: "Gracias por escribir a Pittahaya. Recibimos tu solicitud y una persona real de nuestro equipo te responderá en menos de 24 horas.",
    p2: safeService ? `Lo que nos contaste que necesitas: <strong>${safeService}</strong>.` : "",
    p3: "Mientras tanto, puedes responder a este correo con cualquier detalle que quieras agregar — nos llega directo.",
    cta: "Mientras esperas, mira nuestro trabajo:",
    ctaLabel: "Ver nuestros demos",
    ctaUrl: "https://www.pittahaya.com/portafolio.html",
    sign: "— El equipo de Pittahaya",
    foot: "Webs premium y automatización con IA · pittahaya.com"
  };

  // Estilo claro premium con logo — consistente con los correos de seguimiento
  // (lib/followup.js). Entrega mejor a bandeja que el fondo oscuro anterior.
  const logo = "https://www.pittahaya.com/assets/pitahaya-logo.png";
  const html = `
    <div style="background:#f4f2ee;padding:28px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #ece7de;border-radius:16px;overflow:hidden;box-shadow:0 2px 6px rgba(20,14,4,.05)">
        <div style="height:4px;background:linear-gradient(90deg,#e6bf74,#e83487)"></div>
        <div style="padding:30px 32px 12px">
          <div style="margin:0 0 22px">
            <img src="${logo}" alt="Pittahaya" width="42" height="42" style="display:inline-block;vertical-align:middle;border:0;width:42px;height:42px">
            <span style="display:inline-block;vertical-align:middle;margin-left:10px;font-size:13px;letter-spacing:.2em;text-transform:uppercase;color:#c9943a;font-weight:700">Pittahaya</span>
          </div>
          <h2 style="margin:0 0 16px;font-size:21px;color:#1a1a1a">${t.hi}</h2>
          <p style="font-size:15.5px;line-height:1.7;color:#28251f;margin:0 0 16px">${t.p1}</p>
          ${t.p2 ? `<p style="font-size:15.5px;line-height:1.7;color:#28251f;margin:0 0 16px">${t.p2}</p>` : ""}
          <p style="font-size:15.5px;line-height:1.7;color:#28251f;margin:0 0 22px">${t.p3}</p>
          <p style="font-size:14px;color:#6b6459;margin:0 0 10px">${t.cta}</p>
          <a href="${t.ctaUrl}" style="display:inline-block;background:linear-gradient(135deg,#e6bf74,#e83487);color:#ffffff;text-decoration:none;font-weight:700;padding:11px 22px;border-radius:9px;font-size:14px">${t.ctaLabel}</a>
          <p style="margin:26px 0 4px;font-size:15px;color:#1a1a1a;font-weight:600">${t.sign}</p>
        </div>
        <div style="padding:15px 32px;background:#faf7f2;border-top:1px solid #efe9df">
          <a href="https://www.pittahaya.com" style="color:#c9943a;text-decoration:none;font-size:13px;font-weight:600">pittahaya.com</a>
          <span style="color:#cabfac;font-size:12px"> &nbsp;·&nbsp; </span>
          <span style="color:#b0a690;font-size:12px">${t.foot}</span>
          <div style="color:#b0a690;font-size:11px;margin-top:6px">Pittahaya · Vancouver, BC V5X 0H3, Canada</div>
        </div>
      </div>
    </div>
  `;

  const text = [
    t.hi.replace(/[👋]/g, "").trim(),
    "",
    t.p1,
    t.p2 ? t.p2.replace(/<[^>]+>/g, "") : "",
    t.p3,
    "",
    t.sign,
    "pittahaya.com",
    "Pittahaya · Vancouver, BC V5X 0H3, Canada"
  ].filter(Boolean).join("\n");

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
        "User-Agent": "pittahaya-crm-lead-confirm/1.0"
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [lead.email],
        reply_to: replyTo,
        subject: t.subject,
        html,
        text
      })
    });
    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.error("Resend lead confirmation failed", response.status, errorText.slice(0, 300));
    }
  } catch (err) {
    console.error("Resend lead confirmation error", String(err && err.message || err).slice(0, 200));
  }
};

// Cloudflare Turnstile verification. Returns true if the token is valid — or
// if Turnstile isn't configured yet (no secret), so the site never breaks
// before keys are added. Fails OPEN on a network error to Cloudflare so an
// outage can't cost you a real lead (honeypot + timing trap still apply).
const verifyTurnstile = async (token, ip) => {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) return true;   // not configured yet → skip
  if (!token) return false;   // configured but no token → block
  try {
    const resp = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: String(token), remoteip: ip || "" })
    });
    const data = await resp.json().catch(() => ({}));
    return !!(data && data.success === true);
  } catch (err) {
    console.error("Turnstile verify error (failing open)", String((err && err.message) || err).slice(0, 200));
    return true; // fail open on network error — don't lose real leads
  }
};

module.exports = async function handler(req, res) {
  if (req.method === "OPTIONS") {
    Object.entries(responseHeaders).forEach(([key, value]) => res.setHeader(key, value));
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(204).end();
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { success: false, ok: false, error: "Metodo no permitido." });
  }

  if (!isSameOrigin(req)) {
    return sendJson(res, 403, { success: false, ok: false, error: "Origen no autorizado." });
  }

  const ip = getClientIp(req);
  if (isRateLimited(ip)) {
    return sendJson(res, 429, { success: false, ok: false, error: "Demasiadas solicitudes. Intenta nuevamente en un minuto." });
  }

  let body;
  try {
    body = await parseBody(req);
  } catch {
    return sendJson(res, 400, { success: false, ok: false, error: "La solicitud no tiene un formato valido." });
  }

  if (cleanText(body.website, 120)) {
    return sendJson(res, 200, { success: true, ok: true, message: "Solicitud recibida." });
  }

  // Submit-timing trap: no human fills and submits a form in under ~2.5s.
  // Treat like the honeypot — pretend success so bots don't learn, but discard.
  const fillMs = parseInt(body.fill_ms, 10);
  if (Number.isFinite(fillMs) && fillMs >= 0 && fillMs < 2500) {
    return sendJson(res, 200, { success: true, ok: true, message: "Solicitud recibida." });
  }

  const lead = mapLead(body, req);
  if (!lead.name || !isEmail(lead.email) || !lead.company || !lead.service || !lead.message) {
    return sendJson(res, 422, { success: false, ok: false, error: "Completa todos los campos antes de enviar." });
  }
  // Aceptación expresa obligatoria de Términos y Privacidad (LOPDP Art. 8, PIPEDA): sin ella no se guarda nada.
  if (!lead.privacy_consent) {
    return sendJson(res, 422, { success: false, ok: false, error: "Debes aceptar la Política de Privacidad y los Términos para enviar." });
  }

  // Cloudflare Turnstile — real human verification (a bot cannot forge a valid
  // token). Only enforced once TURNSTILE_SECRET_KEY is set in Vercel; before
  // that it's skipped so the forms keep working with the honeypot + timing trap.
  const turnstileOk = await verifyTurnstile(body.turnstile_token, getClientIp(req));
  if (!turnstileOk) {
    return sendJson(res, 403, {
      success: false, ok: false,
      error: "No pudimos verificar que eres una persona. Recarga la página e intenta de nuevo. / We couldn't verify you're human. Please reload and try again."
    });
  }

  try {
    const savedLead = await insertLead(lead);
    const leadId = savedLead?.id || null;
    const lostConsent = (savedLead?.droppedColumns || []).filter(c => CONSENT_FIELDS.includes(c));
    if (lostConsent.length) lead.__consentWarning = "La base no guardó: " + lostConsent.join(", ") + ". Corre sql/crm-consent-upgrade.sql en Supabase.";
    // Notify you, and auto-confirm to the customer. Both are best-effort and
    // run in parallel; neither can break the lead save (errors are caught).
    await Promise.allSettled([
      sendAdminNotification(lead, leadId),
      sendLeadConfirmation(lead)
    ]);

    return sendJson(res, 200, {
      success: true,
      ok: true,
      id: leadId,
      message: "¡Gracias! Recibimos tu mensaje y te responderemos muy pronto."
    });
  } catch (error) {
    // Log full details server-side only; never leak to the client.
    console.error("Lead submission failed", {
      code: error.message,
      status: error.status,
      details: (error.details || "").slice(0, 500)
    });

    // Generic public message — no internal hints, no stack info, no env names.
    return sendJson(res, 500, {
      success: false,
      ok: false,
      error: "No se pudo guardar la solicitud en este momento. Por favor intenta de nuevo en unos minutos."
    });
  }
};

// Shared with api/voice-lead.js (AI phone agent) so both paths save leads and
// send emails exactly the same way.
module.exports._shared = {
  detectCountry,
  consentLostWarning: (saved) => { const l = ((saved && saved.droppedColumns) || []).filter(c => CONSENT_FIELDS.includes(c)); return l.length ? "La base no guardó: " + l.join(", ") + ". Corre sql/crm-consent-upgrade.sql en Supabase." : null; },
  buildConsent, CONSENT_FIELDS, CONSENT_VERSION,
  cleanText, cleanMessage, isEmail, sendJson, getClientIp, parseBody,
  insertLead, sendAdminNotification, sendLeadConfirmation, responseHeaders
};
