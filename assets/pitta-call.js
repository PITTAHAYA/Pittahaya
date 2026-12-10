// Botón "Hablar con la recepcionista IA" (llamada web con Retell).
// El SDK (assets/retell-web-client.js) se carga solo al pulsar, para no pesar en la página.
(function () {
  var root = document.getElementById("pitta-call");
  if (!root) return;
  var btn = root.querySelector(".pitta-call__btn");
  var label = root.querySelector(".pitta-call__label");
  var status = root.querySelector(".pitta-call__status");
  var tsBox = root.querySelector(".pitta-call__ts");
  var lang = root.getAttribute("data-lang") === "en" ? "en" : "es";
  var SITEKEY = "0x4AAAAAADgGWC4hAMxeoWfL";
  var MAX_MS = 5 * 60 * 1000;

  var T = {
    es: {
      start: "Hablar con nuestra recepcionista IA",
      connecting: "Conectando…",
      end: "Colgar",
      idle: "Demo en vivo · usa tu micrófono · máx. 5 min",
      live: "En llamada · habla con naturalidad, en español o inglés",
      ended: "Llamada terminada. ¡Gracias por probarla!",
      mic: "Necesitamos permiso para usar tu micrófono.",
      busy: "Demasiadas pruebas por ahora. Inténtalo más tarde o escríbenos por WhatsApp.",
      error: "La recepcionista no está disponible ahora mismo. Inténtalo en un momento o escríbenos por WhatsApp.",
      net: "Tu conexión a internet parece inestable. Revisa tu wifi o tus datos y vuelve a intentarlo.",
      offline: "Parece que no tienes conexión a internet. Conéctate y vuelve a intentarlo.",
      consent: "Para llamar, primero marca la casilla para aceptar los Términos y la Política de Privacidad."
    },
    en: {
      start: "Talk to our AI receptionist",
      connecting: "Connecting…",
      end: "Hang up",
      idle: "Live demo · uses your microphone · max 5 min",
      live: "On call · speak naturally, in English or Spanish",
      ended: "Call ended. Thanks for trying it!",
      mic: "We need permission to use your microphone.",
      busy: "Too many demos right now. Try again later or message us on WhatsApp.",
      error: "Our receptionist isn't available right now. Please try again in a moment or message us on WhatsApp.",
      net: "Your internet connection seems unstable. Check your wifi or data and try again.",
      offline: "It looks like you're offline. Connect to the internet and try again.",
      consent: "To call, first tick the box to accept the Terms and Privacy Policy."
    }
  }[lang];

  label.textContent = T.start;
  status.textContent = T.idle;

  var client = null;
  var live = false;
  var busy = false;
  var maxTimer = null;
  var lastTs = "";
  // Código corto al final del error para saber qué paso falló (sin datos personales).
  // Mensaje amable para el visitante; el detalle técnico solo va a la consola.
  function fail(code, kind) {
    try { console.warn("pitta-call:", code); } catch (e) {}
    setIdle(!navigator.onLine ? T.offline : kind === "net" ? T.net : T.error);
  }

  function setIdle(msg) {
    live = false;
    busy = false;
    clearTimeout(maxTimer);
    btn.disabled = false;
    btn.classList.remove("is-live", "is-talking", "is-connecting");
    btn.setAttribute("aria-pressed", "false");
    label.textContent = T.start;
    status.textContent = msg || T.idle;
  }

  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = function () { resolve(window.turnstile); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  // Widget propio del botón (no el del formulario): se crea una vez con render
  // explícito y se guarda su widgetId; cada clic pide un token nuevo de ESE widget.
  var widgetId = null;
  var pending = null; // { resolve, reject } del clic en curso

  function settle(fn, arg) {
    if (!pending) return;
    var p = pending; pending = null;
    clearTimeout(p.timer);
    p[fn](arg);
  }

  function getTurnstileToken() {
    return loadTurnstile().then(function (ts) {
      return new Promise(function (resolve, reject) {
        pending = { resolve: resolve, reject: reject,
          timer: setTimeout(function () { settle("reject", new Error("ts_timeout")); }, 30000) };
        if (widgetId === null) {
          widgetId = ts.render(tsBox, {
            sitekey: SITEKEY,
            theme: "dark",
            appearance: "interaction-only", // invisible salvo que Cloudflare pida desafío
            execution: "execute",
            language: lang,
            callback: function (token) { settle("resolve", token); },
            "error-callback": function () { settle("reject", new Error("ts_error")); return true; },
            "expired-callback": function () { ts.reset(widgetId); }
          });
        }
        var ready = ts.getResponse(widgetId);
        if (ready) { settle("resolve", ready); return; }
        ts.execute(widgetId);
      });
    }).catch(function (e) { lastTs = (e && e.message) || "ts"; return ""; }); // el servidor decide si hace falta
  }

  // Cada token es de un solo uso: se reinicia el widget tras cada intento.
  function resetTurnstile() {
    try { if (widgetId !== null && window.turnstile) window.turnstile.reset(widgetId); } catch (e) {}
  }

  function getClient() {
    if (client) return Promise.resolve(client);
    return import("./retell-web-client.js?v=3").then(function (mod) {
      client = new mod.RetellWebClient();
      client.on("call_started", function () {
        live = true;
        busy = false;
        btn.disabled = false;
        btn.classList.remove("is-connecting");
        btn.classList.add("is-live");
        btn.setAttribute("aria-pressed", "true");
        label.textContent = T.end;
        status.textContent = T.live;
        maxTimer = setTimeout(function () { client.stopCall(); }, MAX_MS); // tope de la demo
      });
      client.on("agent_start_talking", function () { btn.classList.add("is-talking"); });
      client.on("agent_stop_talking", function () { btn.classList.remove("is-talking"); });
      client.on("call_ended", function () { setIdle(T.ended); });
      client.on("error", function (err) {
        try { client.stopCall(); } catch (e) {}
        fail("rtc " + String((err && (err.message || err)) || "").slice(0, 60), "net");
      });
      return client;
    });
  }

  var consentBox = root.querySelector(".pitta-call__consent input");
  if (consentBox) consentBox.addEventListener("change", function () { root.classList.remove("is-required"); });

  btn.addEventListener("click", function () {
    if (live) { client.stopCall(); return; }
    if (busy) return;
    // Aceptación expresa obligatoria antes de grabar (LOPDP Art. 8, PIPEDA).
    if (!consentBox || !consentBox.checked) {
      root.classList.add("is-required");
      status.textContent = T.consent;
      if (consentBox) consentBox.focus();
      return;
    }
    busy = true;
    btn.disabled = true;
    btn.classList.add("is-connecting");
    label.textContent = T.connecting;
    status.textContent = T.connecting;

    var md = navigator.mediaDevices;
    if (!navigator.onLine) { setIdle(T.offline); return; }
    if (!md || !md.getUserMedia) { setIdle(T.mic); return; }

    md.getUserMedia({ audio: true })
      .then(function (s) { s.getTracks().forEach(function (t) { t.stop(); }); })
      .then(
        function () {
          return Promise.all([getTurnstileToken(), getClient()]).then(function (r) {
            return fetch("/api/web-call", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ lang: lang, turnstileToken: r[0] || undefined, privacy_consent: true })
            });
          }).then(function (res) {
            resetTurnstile();
            if (res.status === 429) { setIdle(T.busy); return; }
            if (!res.ok) {
              return res.json().catch(function () { return {}; }).then(function (d) {
                fail(res.status + (d && d.error ? " " + d.error : "") + (lastTs ? " " + lastTs : ""));
              });
            }
            return res.json().then(function (data) {
              if (!data || !data.accessToken) { fail("no_token"); return; }
              return client.startCall({
                accessToken: data.accessToken,
                callId: data.callId,
                transport: data.transport,
                iceServers: data.iceServers
              }).catch(function (e) {
                fail("start " + String((e && (e.message || e.name)) || e).slice(0, 60), "net");
              });
            });
          }).catch(function (e) { resetTurnstile(); fail("net " + String((e && (e.message || e.name)) || e).slice(0, 60), "net"); });
        },
        function () { setIdle(T.mic); }
      );
  });

  window.addEventListener("pagehide", function () { if (live && client) client.stopCall(); });
})();
