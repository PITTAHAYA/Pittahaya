(() => {
  document.documentElement.classList.add("js");

  // ── Language detection (matches chatbot.js) ──────────────────
  const inEn = /^en/i.test(document.documentElement.lang || "")
    || /^\/en\//.test(location.pathname);

  const $$ = (sel, root=document) => Array.from(root.querySelectorAll(sel));
  const $ = (sel, root=document) => root.querySelector(sel);
  const make = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  };
  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = window.matchMedia("(pointer: fine)").matches;
  const mobileContent = window.matchMedia("(max-width: 680px)");

  // Premium interaction layer: all local, no tracking, no external scripts.
  const progress = make("div", "scroll-progress");
  progress.setAttribute("aria-hidden", "true");
  document.body.append(progress);

  const updateScrollProgress = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? Math.min(window.scrollY / max, 1) : 0;
    progress.style.setProperty("--progress", String(ratio));
  };
  updateScrollProgress();
  window.addEventListener("scroll", updateScrollProgress, { passive: true });
  window.addEventListener("resize", updateScrollProgress);

  if (finePointer && !prefersReducedMotion) {
    const orb = make("div", "pointer-orb");
    orb.setAttribute("aria-hidden", "true");
    document.body.append(orb);

    document.addEventListener("pointermove", (event) => {
      orb.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0)`;
    }, { passive: true });
    document.addEventListener("pointerdown", () => orb.classList.add("is-pressing"));
    document.addEventListener("pointerup", () => orb.classList.remove("is-pressing"));
  }

  // Mobile drawer
  const drawer = $("#mobileDrawer");
  const openBtn = $("#openDrawer");
  const closeBtn = $("#closeDrawer");

  const setDrawerState = (isOpen) => {
    if (!drawer) return;
    drawer.style.display = isOpen ? "block" : "none";
    drawer.setAttribute("aria-hidden", String(!isOpen));
    if (openBtn) openBtn.setAttribute("aria-expanded", String(isOpen));
  };
  const openDrawer = () => setDrawerState(true);
  const closeDrawer = () => setDrawerState(false);

  if (openBtn) openBtn.addEventListener("click", openDrawer);
  if (closeBtn) closeBtn.addEventListener("click", closeDrawer);
  if (drawer) drawer.addEventListener("click", (e) => { if (e.target === drawer) closeDrawer(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeDrawer();
  });

  // Reveal on scroll
  const els = $$(".reveal");
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver((entries) => {
      for (const ent of entries){
        if (ent.isIntersecting){
          ent.target.classList.add("in");
          io.unobserve(ent.target);
        }
      }
    }, { threshold: 0.01, rootMargin: "0px 0px 140px 0px" });
    els.forEach(el => io.observe(el));
  } else {
    els.forEach(el => el.classList.add("in"));
  }

  // Active nav by current path
  const path = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const navLinks = $$("[data-nav]");
  navLinks.forEach(a => {
    const href = (a.getAttribute("href") || "").toLowerCase();
    if (href === path) a.classList.add("active");
  });

  // Shared footer year. Keeping this here lets CSP block inline scripts.
  const year = $("#y");
  if (year) year.textContent = String(new Date().getFullYear());
  $$("[data-year]").forEach(el => {
    el.textContent = String(new Date().getFullYear());
  });

  const mobileCopyByPage = {
    "index.html": [
      [".hero h1", "Tu web vende."],
      [".hero p", "Diseño web premium, claro y listo para convertir visitas en clientes."],
      ["#first-impression-lab .section-title", "Elige la primera impresión correcta"],
      ["#first-impression-lab .section-lead", "Toca una dirección y mira qué estrategia encaja con tu marca."],
      ["#problema-solucion .section-title", "Tu cliente decide rápido"],
      ["#problema-solucion .section-lead", "Una web premium sube la percepción antes del primer mensaje."],
      ["#como-funciona .section-title", "Proceso simple"],
      ["#como-funciona .section-lead", "De idea a web lista para compartir y vender."],
      ["#portafolio .section-title", "Mira demos y elige una dirección"],
      ["#portafolio .section-lead", "Cada demo muestra una forma distinta de vender y generar confianza."],
      [".conversion-panel .section-title", "Haz que tu web se sienta más valiosa."],
      [".conversion-panel p", "Cuéntanos qué vendes y te damos una dirección clara."]
    ],
    "servicios.html": [
      [".section > .container > .section-title", "Servicios web premium"],
      [".section > .container > .section-lead", "Menos ruido, más claridad: una web pensada para generar confianza y contactos."],
      [".grid-2 .section-title", "Minimalista, pero con intención"],
      [".grid-2 .section-lead", "Diseño limpio, mensajes claros y botones que llevan al contacto."]
    ],
    "planes.html": [
      [".section > .container > .section-title", "Elige tu plan."],
      [".section > .container > .section-lead", "Planes simples para verte mejor y convertir más."],
      [".pricing .price:nth-child(1) .plan-note", "Base profesional para recibir contactos."],
      [".pricing .price:nth-child(2) .plan-note", "Servicios, prueba y ruta clara a cotización."],
      [".pricing .price:nth-child(3) .plan-note", "Experiencia memorable y de alta percepción."],
      ["[data-plan-finder] .section-title", "Te decimos qué plan elegir"],
      ["[data-plan-finder] .section-lead", "Selecciona tu objetivo y recibe una recomendación."],
      [".hr + .section-title", "Cómo avanzamos"],
      [".hr + .section-title + .section-lead", "Un proceso directo, sin complicarte."]
    ],
    "portafolio.html": [
      [".section > .container > .section-title", "Demos para tu web."],
      [".section > .container > .section-lead", "Mira demos rápidas: ventas, confianza, marca, tecnología o lujo."],
      [".conversion-panel .section-title", "¿Esta dirección encaja?"],
      [".conversion-panel p", "La adaptamos a tu producto, clientes y forma de vender."]
    ],
    "sobre-mi.html": [
      [".section > .container > .section-title", "Tu marca, más premium."],
      [".section > .container > .section-lead", "Tu marca puede sentirse premium, clara y fácil de recordar."],
      [".grid-2 .section-title", "Que tu marca se sienta más valiosa"],
      [".grid-2 .section-lead", "Creamos webs modernas para que tu negocio se vea mejor y convierta con claridad."],
      [".section-title[style]", "Por qué funciona"]
    ],
    "contacto.html": [
      [".section > .container > .section-title", "Diagnóstico gratis."],
      [".section > .container > .section-lead", "Completa el formulario y recibe una dirección clara para tu web."],
      [".grid-2 .section-title", "Diagnóstico gratis"],
      [".grid-2 .section-lead", "Mientras más claro seas, mejor podremos orientarte."],
      [".contact-option:nth-child(1) span", "Ruta recomendada y siguiente paso."],
      [".contact-option:nth-child(2) span", "Para negocios que quieren verse más premium."],
      [".contact-option:nth-child(3) span", "Respuesta enfocada y directa."],
      [".card .grid-2 .section-title", "Una web que se vea real"],
      [".card .grid-2 .section-lead", "Premium, clara y lista para competir."]
    ]
  };

  const applyMobileCopy = () => {
    // The mobileCopyByPage table is Spanish-only (shorter copy for ES
    // pages on mobile). On English pages we must NEVER apply it, otherwise
    // English mobile visitors see Spanish text leaking into headings/leads.
    if (inEn) return;
    const current = (location.pathname.split("/").pop() || "index.html").toLowerCase();
    const copies = mobileCopyByPage[current] || [];

    copies.forEach(([selector, text]) => {
      if (!text) return;
      const el = $(selector);
      if (!el) return;
      if (!el.dataset.desktopText) el.dataset.desktopText = el.textContent;
      el.textContent = mobileContent.matches ? text : el.dataset.desktopText;
    });
  };

  applyMobileCopy();
  if (mobileContent.addEventListener) {
    mobileContent.addEventListener("change", applyMobileCopy);
  } else {
    mobileContent.addListener(applyMobileCopy);
  }

  const copyForViewport = (data, key) => {
    if (!data) return "";
    // Prefer the .en localized variant when on an English page, falling
    // back gracefully if a particular field hasn't been translated yet.
    const source = (inEn && data.en) ? data.en : data;
    const mobileKey = `mobile${key.charAt(0).toUpperCase()}${key.slice(1)}`;
    const pick = (obj) => (mobileContent.matches && obj && obj[mobileKey]) ? obj[mobileKey] : (obj ? obj[key] : undefined);
    return pick(source) ?? pick(data) ?? "";
  };

  const onMobileContentChange = (callback) => {
    if (mobileContent.addEventListener) {
      mobileContent.addEventListener("change", callback);
    } else {
      mobileContent.addListener(callback);
    }
  };

  // Close drawer when clicking a nav link
  $$("#mobileDrawer a").forEach(a => a.addEventListener("click", closeDrawer));

  if (finePointer && !prefersReducedMotion) {
    const resetInteractiveVars = (el) => {
      el.classList.remove("is-tilting");
      ["--tilt-x", "--tilt-y", "--shine-x", "--shine-y", "--magnet-x", "--magnet-y"].forEach(name => {
        el.style.removeProperty(name);
      });
    };

    $$(".btn, .hamburger, .drawer-close").forEach(el => {
      el.addEventListener("pointermove", (event) => {
        const rect = el.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        el.style.setProperty("--magnet-x", `${x * 10}px`);
        el.style.setProperty("--magnet-y", `${y * 8}px`);
      });
      el.addEventListener("pointerleave", () => resetInteractiveVars(el));
    });

    $$(".hover-lift, .project, .hero-card, .conversion-panel, .trust-item, .step").forEach(el => {
      el.addEventListener("pointermove", (event) => {
        const rect = el.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = (event.clientY - rect.top) / rect.height;
        el.classList.add("is-tilting");
        el.style.setProperty("--tilt-x", `${(x - 0.5) * 7}deg`);
        el.style.setProperty("--tilt-y", `${(0.5 - y) * 7}deg`);
        el.style.setProperty("--shine-x", `${x * 100}%`);
        el.style.setProperty("--shine-y", `${y * 100}%`);
      });
      el.addEventListener("pointerleave", () => resetInteractiveVars(el));
    });
  }

  const labAnswers = {
    conversion: {
      eyebrow: "Cliente listo para comprar",
      title: "Venta inmediata sin sentirse desesperado.",
      mobileTitle: "Venta clara y rápida.",
      body: "Ideal para una oferta concreta: el visitante entiende el resultado, ve prueba, resuelve dudas y llega al contacto con momentum.",
      mobileBody: "El cliente entiende la oferta y llega al contacto sin vueltas.",
      cta: "Ver demo de conversión",
      href: "demo-landing.html",
      en: {
        eyebrow: "Buyer-ready client",
        title: "Immediate sale without feeling desperate.",
        mobileTitle: "Clear, fast sale.",
        body: "Ideal for a concrete offer: the visitor understands the outcome, sees proof, clears up doubts, and reaches contact with momentum.",
        mobileBody: "The client understands the offer and reaches out effortlessly.",
        cta: "View conversion demo",
        href: "demo-landing.html"
      }
    },
    authority: {
      eyebrow: "Marca seria en segundos",
      title: "Confianza ejecutiva antes de hablar de precio.",
      mobileTitle: "Confianza antes del precio.",
      body: "Perfecto para empresas, consultoras y servicios B2B que necesitan verse sólidos, ordenados y listos para contratos importantes.",
      mobileBody: "Para empresas que necesitan verse sólidas desde el primer vistazo.",
      cta: "Ver demo corporativa",
      href: "demo-corporativa.html",
      en: {
        eyebrow: "Serious brand in seconds",
        title: "Executive trust before price even enters the conversation.",
        mobileTitle: "Trust before price.",
        body: "Perfect for companies, consultancies and B2B services that need to look solid, organized, and ready for important contracts.",
        mobileBody: "For companies that need to look solid at first glance.",
        cta: "View corporate demo",
        href: "demo-corporativa.html"
      }
    },
    desire: {
      eyebrow: "Deseo visual premium",
      title: "Una web que se recuerda como una marca de alto valor.",
      mobileTitle: "Una marca que se recuerda.",
      body: "Para marcas creativas o high-end que venden percepción: textura, ritmo, color, lujo, voz y una experiencia que se queda en la memoria.",
      mobileBody: "Para marcas que venden percepción, deseo y estética premium.",
      cta: "Ver demos memorables",
      href: "portafolio.html",
      en: {
        eyebrow: "Premium visual desire",
        title: "A site remembered as a high-value brand.",
        mobileTitle: "A brand people remember.",
        body: "For creative or high-end brands that sell perception: texture, rhythm, color, luxury, voice — an experience that lingers in memory.",
        mobileBody: "For brands that sell perception, desire and a premium aesthetic.",
        cta: "View memorable demos",
        href: "portfolio.html"
      }
    }
  };

  const ecosystemAnswers = {
    impact: {
      kicker: "Sistema de primera impresión",
      title: "Impacto visual antes de que el cliente piense.",
      mobileTitle: "Impacto antes del scroll.",
      body: "La página abre con una señal premium inmediata: color, contraste, logo y mensaje trabajan juntos para detener el scroll.",
      mobileBody: "Logo, color y mensaje detienen la atención rápido.",
      label: "Primera impresión",
      screen: "Tu marca se ve imposible de ignorar.",
      mobileScreen: "Tu marca se ve premium.",
      score: "92%",
      path: "4 pasos",
      signal: "24/7",
      en: {
        kicker: "First-impression system",
        title: "Visual impact before the client even thinks.",
        mobileTitle: "Impact before the scroll.",
        body: "The page opens with an immediate premium signal: color, contrast, logo and message work together to stop the scroll.",
        mobileBody: "Logo, color and message stop attention fast.",
        label: "First impression",
        screen: "Your brand looks impossible to ignore.",
        mobileScreen: "Your brand looks premium.",
        score: "92%",
        path: "4 steps",
        signal: "24/7"
      }
    },
    desire: {
      kicker: "Sistema de deseo",
      title: "La oferta se siente más valiosa sin explicar de más.",
      mobileTitle: "Tu oferta se siente más valiosa.",
      body: "El ritmo visual convierte servicios comunes en una experiencia aspiracional: el cliente siente calidad antes de pedir precio.",
      mobileBody: "El cliente siente calidad antes de pedir precio.",
      label: "Deseo construido",
      screen: "Tu producto se percibe premium.",
      mobileScreen: "Más deseo, menos explicación.",
      score: "+38%",
      path: "Más interés",
      signal: "Look premium",
      en: {
        kicker: "Desire system",
        title: "The offer feels more valuable without over-explaining.",
        mobileTitle: "Your offer feels more valuable.",
        body: "Visual rhythm turns common services into an aspirational experience: the client feels quality before asking the price.",
        mobileBody: "Clients feel the quality before asking the price.",
        label: "Built desire",
        screen: "Your product reads premium.",
        mobileScreen: "More desire, less explaining.",
        score: "+38%",
        path: "More interest",
        signal: "Premium look"
      }
    },
    trust: {
      kicker: "Sistema de confianza",
      title: "Cada bloque responde una duda antes de que se vuelva objeción.",
      mobileTitle: "Confianza sin explicar de más.",
      body: "Prueba, proceso, claridad y seguridad visual hacen que avanzar se sienta lógico, no arriesgado.",
      mobileBody: "Claridad, proceso y prueba reducen dudas rápido.",
      label: "Confianza activa",
      screen: "La decisión se siente segura.",
      mobileScreen: "Decidir se siente seguro.",
      score: "0 fricción",
      path: "Prueba clara",
      signal: "CSP listo",
      en: {
        kicker: "Trust system",
        title: "Every block answers a doubt before it becomes an objection.",
        mobileTitle: "Trust without over-explaining.",
        body: "Proof, process, clarity and visual security make moving forward feel logical, not risky.",
        mobileBody: "Clarity, process and proof cut doubts fast.",
        label: "Active trust",
        screen: "The decision feels safe.",
        mobileScreen: "Deciding feels safe.",
        score: "0 friction",
        path: "Clear proof",
        signal: "CSP ready"
      }
    },
    action: {
      kicker: "Sistema de acción",
      title: "El contacto aparece cuando la persona ya tiene una razón para escribir.",
      mobileTitle: "Contacto cuando ya hay interés.",
      body: "CTA, demos, planes y recepcionista virtual trabajan como un ecosistema para convertir curiosidad en conversación.",
      mobileBody: "Botones, demos y chatbot empujan a la conversación.",
      label: "Conversión",
      screen: "Listo para solicitar diagnóstico.",
      mobileScreen: "Listo para pedir diagnóstico.",
      score: "CTA vivo",
      path: "Lead directo",
      signal: "Chat local",
      en: {
        kicker: "Action system",
        title: "Contact appears the moment the visitor has a real reason to reach out.",
        mobileTitle: "Contact lands when interest is real.",
        body: "CTA, demos, plans and the virtual assistant work as an ecosystem that turns curiosity into conversation.",
        mobileBody: "Buttons, demos and chat push the conversation.",
        label: "Conversion",
        screen: "Ready to request the diagnostic.",
        mobileScreen: "Ready to request diagnostic.",
        score: "Live CTA",
        path: "Direct lead",
        signal: "Local chat"
      }
    }
  };

  const updateEcosystemHero = (hero, button) => {
    const data = ecosystemAnswers[button.dataset.ecosystemStep];
    if (!data) return;

    $$("[data-ecosystem-step]", hero).forEach(option => {
      const isActive = option === button;
      option.classList.toggle("active", isActive);
      option.setAttribute("aria-pressed", String(isActive));
    });

    hero.dataset.ecosystemActive = button.dataset.ecosystemStep;
    $("[data-eco-kicker]", hero).textContent = copyForViewport(data, "kicker");
    $("[data-eco-title]", hero).textContent = copyForViewport(data, "title");
    $("[data-eco-body]", hero).textContent = copyForViewport(data, "body");
    $("[data-eco-screen-label]", hero).textContent = copyForViewport(data, "label");
    $("[data-eco-screen-title]", hero).textContent = copyForViewport(data, "screen");
    $("[data-eco-score]", hero).textContent = copyForViewport(data, "score");
    $("[data-eco-path]", hero).textContent = copyForViewport(data, "path");
    $("[data-eco-signal]", hero).textContent = copyForViewport(data, "signal");
  };

  const ecosystemHero = $("[data-ecosystem-hero]");
  if (ecosystemHero) {
    $$("[data-ecosystem-step]", ecosystemHero).forEach(button => {
      button.addEventListener("click", () => updateEcosystemHero(ecosystemHero, button));
    });
    const activeEcosystemButton = $("[data-ecosystem-step].active", ecosystemHero) || $("[data-ecosystem-step]", ecosystemHero);
    if (activeEcosystemButton) updateEcosystemHero(ecosystemHero, activeEcosystemButton);
    onMobileContentChange(() => {
      const activeButton = $("[data-ecosystem-step].active", ecosystemHero) || $("[data-ecosystem-step]", ecosystemHero);
      if (activeButton) updateEcosystemHero(ecosystemHero, activeButton);
    });
  }

  const updateExperienceLab = (lab, button) => {
    const data = labAnswers[button.dataset.labOption];
    if (!data) return;

    $$("[data-lab-option]", lab).forEach(option => {
      const isActive = option === button;
      option.classList.toggle("active", isActive);
      option.setAttribute("aria-pressed", String(isActive));
    });

    $("[data-lab-eyebrow]", lab).textContent = copyForViewport(data, "eyebrow");
    $("[data-lab-title]", lab).textContent = copyForViewport(data, "title");
    $("[data-lab-body]", lab).textContent = copyForViewport(data, "body");
    const link = $("[data-lab-link]", lab);
    link.textContent = copyForViewport(data, "cta");
    link.href = copyForViewport(data, "href");
  };

  const experienceLab = $("[data-experience-lab]");
  if (experienceLab) {
    experienceLab.addEventListener("click", (event) => {
      const button = event.target.closest("[data-lab-option]");
      if (!button || !experienceLab.contains(button)) return;
      updateExperienceLab(experienceLab, button);
    });
    const activeLabButton = $("[data-lab-option].active", experienceLab) || $("[data-lab-option]", experienceLab);
    if (activeLabButton) updateExperienceLab(experienceLab, activeLabButton);
    onMobileContentChange(() => {
      const activeButton = $("[data-lab-option].active", experienceLab) || $("[data-lab-option]", experienceLab);
      if (activeButton) updateExperienceLab(experienceLab, activeButton);
    });
  }

  $("[data-portfolio-filter]")?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-filter]");
    if (!button) return;

    const filter = button.dataset.filter || "all";
    const toolbar = event.currentTarget;
    const gallery = $(toolbar.getAttribute("data-target") || ".portfolio-gallery");
    if (!gallery) return;

    $$("[data-filter]", toolbar).forEach(option => {
      const isActive = option === button;
      option.classList.toggle("active", isActive);
      option.setAttribute("aria-pressed", String(isActive));
    });

    $$(".project", gallery).forEach(project => {
      const categories = (project.dataset.category || "").split(" ");
      const shouldShow = filter === "all" || categories.includes(filter);
      project.hidden = !shouldShow;
    });
  });

  const planAnswers = {
    presence: {
      name: "Plan Básico",
      label: "Presencia elegante",
      body: "Te conviene empezar con una web clara, rápida y confiable: lo suficiente para que tu negocio deje de verse improvisado y pueda recibir contactos.",
      mobileBody: "Web clara para verte profesional y recibir contactos.",
      href: "contacto.html",
      en: {
        name: "Basic Plan",
        label: "Elegant presence",
        body: "Best to start with a clear, fast, trustworthy site: enough so your business stops looking improvised and can start receiving leads.",
        mobileBody: "A clean site so you look professional and start getting leads.",
        href: "contacto.html"
      }
    },
    sales: {
      name: "Plan Negocio",
      label: "Ruta de venta completa",
      body: "Es la mejor opción si quieres explicar servicios, resolver dudas, mostrar proceso y convertir visitas en conversaciones con más intención.",
      mobileBody: "Para explicar servicios, resolver dudas y convertir visitas.",
      href: "contacto.html",
      en: {
        name: "Business Plan",
        label: "Full sales route",
        body: "The best choice if you want to explain services, clear up doubts, show process, and turn visits into intentional conversations.",
        mobileBody: "Explain services, clear up doubts, convert visits.",
        href: "contacto.html"
      }
    },
    premium: {
      name: "Plan Premium",
      label: "Experiencia de alta percepción",
      body: "Ideal si tu marca compite por valor, lujo o diferenciación. La web necesita sentirse más editorial, más personalizada y más memorable.",
      mobileBody: "Para marcas que necesitan verse high-end y memorables.",
      href: "contacto.html",
      en: {
        name: "Premium Plan",
        label: "High-perception experience",
        body: "Ideal if your brand competes on value, luxury, or differentiation. The site needs to feel more editorial, more custom, and more memorable.",
        mobileBody: "For brands that need to look high-end and memorable.",
        href: "contacto.html"
      }
    }
  };

  const updatePlanFinder = (finder, button) => {
    const data = planAnswers[button.dataset.planChoice];
    if (!data) return;

    $$("[data-plan-choice]", finder).forEach(option => {
      const isActive = option === button;
      option.classList.toggle("active", isActive);
      option.setAttribute("aria-pressed", String(isActive));
    });

    $("[data-plan-name]", finder).textContent = copyForViewport(data, "name");
    $("[data-plan-label]", finder).textContent = copyForViewport(data, "label");
    $("[data-plan-body]", finder).textContent = copyForViewport(data, "body");
    const planLink = $("[data-plan-link]", finder);
    planLink.href = copyForViewport(data, "href");
    planLink.target = "_blank";
    planLink.rel = "noopener noreferrer";
  };

  const planFinder = $("[data-plan-finder]");
  if (planFinder) {
    planFinder.addEventListener("click", (event) => {
      const button = event.target.closest("[data-plan-choice]");
      if (!button || !planFinder.contains(button)) return;
      updatePlanFinder(planFinder, button);
    });
    const activePlanButton = $("[data-plan-choice].active", planFinder) || $("[data-plan-choice]", planFinder);
    if (activePlanButton) updatePlanFinder(planFinder, activePlanButton);
    onMobileContentChange(() => {
      const activeButton = $("[data-plan-choice].active", planFinder) || $("[data-plan-choice]", planFinder);
      if (activeButton) updatePlanFinder(planFinder, activeButton);
    });
  }

  // FAQ accordion
  $$(".faq-item").forEach(item => {
    const btn = $(".faq-question", item);
    if (!btn) return;
    btn.addEventListener("click", () => {
      const isOpen = item.classList.contains("is-open");
      // close all others
      $$(".faq-item.is-open").forEach(other => other.classList.remove("is-open"));
      if (!isOpen) item.classList.add("is-open");
    });
  });

  // WhatsApp floating button: the opening message reflects the visitor's context.
  const WHATSAPP_NUMBER = "593994484612";
  const whatsappCopy = {
    general: {
      es: "¡Hola, Pittahaya! Quiero que mi presencia digital refleje el verdadero valor de mi negocio. Me gustaría empezar con el diagnóstico gratuito. ¿Qué necesitan de mí?",
      en: "Hi Pittahaya! I want my online presence to reflect the true value of my business. I’d like to start with the free diagnostic. What do you need from me?"
    },
    web: {
      es: "¡Hola, Pittahaya! Quiero una web que refleje el verdadero nivel de mi negocio. Me gustaría empezar con el diagnóstico gratuito. ¿Qué necesitan de mí?",
      en: "Hi Pittahaya! I want a website that reflects the true level of my business. I’d like to start with the free diagnostic. What do you need from me?"
    },
    automation: {
      es: "¡Hola, Pittahaya! Quiero descubrir qué procesos de mi negocio podemos automatizar con IA. Me gustaría empezar con un diagnóstico. ¿Qué necesitan de mí?",
      en: "Hi Pittahaya! I’d like to discover which parts of my business we can automate with AI. I’d like to start with a diagnostic. What do you need from me?"
    },
    plans: {
      es: "¡Hola, Pittahaya! Estoy evaluando sus planes y quiero saber cuál encaja mejor con mi negocio. ¿Podemos revisarlo juntos?",
      en: "Hi Pittahaya! I’m reviewing your plans and would like to know which one best fits my business. Can we go through it together?"
    },
    portfolio: {
      es: "¡Hola, Pittahaya! Vi su portafolio y quiero una experiencia con ese nivel para mi marca. Me gustaría contarles sobre mi proyecto. ¿Qué necesitan de mí?",
      en: "Hi Pittahaya! I saw your portfolio and want an experience at that level for my brand. I’d love to tell you about my project. What do you need from me?"
    },
    faq: {
      es: "¡Hola, Pittahaya! Estuve revisando sus preguntas frecuentes y quiero conversar sobre mi proyecto. ¿Qué información necesitan para orientarme?",
      en: "Hi Pittahaya! I’ve been reviewing your FAQs and would like to discuss my project. What information do you need to guide me?"
    },
    privacy: {
      es: "Hola, Pittahaya. Tengo una consulta relacionada con privacidad y el tratamiento de mis datos. ¿Con quién puedo revisarla?",
      en: "Hi Pittahaya. I have a question about privacy and how my data is handled. Who can help me with it?"
    },
    terms: {
      es: "Hola, Pittahaya. Tengo una consulta sobre sus términos y condiciones. ¿Podrían ayudarme?",
      en: "Hi Pittahaya. I have a question about your terms and conditions. Could you help me?"
    }
  };
  const whatsappContext = (() => {
    if (["servicios.html", "services.html"].includes(path)) return "web";
    if (["automatizacion.html", "automation.html"].includes(path)) return "automation";
    if (["planes.html", "plans.html"].includes(path)) return "plans";
    if (["portafolio.html", "portfolio.html"].includes(path)) return "portfolio";
    if (path === "faq.html") return "faq";
    if (["privacidad.html", "privacy.html"].includes(path)) return "privacy";
    if (["terminos.html", "terms.html"].includes(path)) return "terms";
    return "general";
  })();
  const demoNames = {
    "demo-corporativa.html": "ATLAS",
    "demo-highend.html": "AURELIA",
    "demo-landing.html": "VÉLOCE",
    "demo-marca.html": "Pittahaya Brand System",
    "demo-servicios.html": "ORIGEN 0°",
    "demo-startup.html": "ORBITAL",
    "origen-coleccion.html": "ORIGEN 0°",
    "origen-caja.html": "ORIGEN 0°",
    "origen-origenes.html": "ORIGEN 0°",
    "origen-sociedad.html": "ORIGEN 0°",
    "orbital-constelacion.html": "ORBITAL",
    "orbital-nodo.html": "ORBITAL",
    "orbital-mision.html": "ORBITAL",
    "orbital-compania.html": "ORBITAL"
  };
  const referrerPage = (() => {
    if (!document.referrer) return "";
    try {
      return (new URL(document.referrer).pathname.split("/").pop() || "").toLowerCase();
    } catch (_) {
      return "";
    }
  })();
  const referredDemo = demoNames[referrerPage];
  const cameFromDemo = referredDemo && ["contacto.html", "contact.html"].includes(path);
  const whatsappMessage = cameFromDemo
    ? (inEn
      ? `Hi Pittahaya! I saw the ${referredDemo} demo and want an experience at that level for my brand. What would you need to get started?`
      : `¡Hola, Pittahaya! Vi la demo ${referredDemo} y quiero una experiencia con ese nivel para mi marca. ¿Qué necesitarían para empezar?`)
    : whatsappCopy[whatsappContext][inEn ? "en" : "es"];
  const WA_MSG = encodeURIComponent(whatsappMessage);
  const waHref = `https://wa.me/${WHATSAPP_NUMBER}?text=${WA_MSG}`;
  const waLabel = inEn ? "Message on WhatsApp" : "Escribir por WhatsApp";

  // Keep every direct WhatsApp CTA on the page aligned with the same context.
  $$(`a[href^="https://wa.me/${WHATSAPP_NUMBER}"]`).forEach(anchor => {
    anchor.href = waHref;
  });

  const waBtn = document.createElement("a");
  waBtn.className = "whatsapp-float";
  waBtn.href = waHref;
  waBtn.target = "_blank";
  waBtn.rel = "noopener noreferrer";
  waBtn.setAttribute("aria-label", inEn ? "Contact via WhatsApp" : "Contactar por WhatsApp");
  waBtn.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347z" fill="white"/><path d="M11.98 0C5.37 0 .002 5.37.002 11.98c0 2.09.544 4.048 1.497 5.754L.002 24l6.374-1.671A11.94 11.94 0 0 0 11.98 23.96C18.59 23.96 23.96 18.59 23.96 11.98S18.59 0 11.98 0zm0 21.88c-1.893 0-3.663-.512-5.172-1.405l-.371-.22-3.84 1.007.994-3.679-.228-.38A9.84 9.84 0 0 1 2.1 11.98C2.1 6.53 6.53 2.1 11.98 2.1s9.88 4.43 9.88 9.88-4.43 9.9-9.88 9.9z" fill="white"/></svg><span class="whatsapp-float__label">${waLabel}</span>`;
  document.body.append(waBtn);

  // Portfolio cards: open their demo pages
  $$(".project").forEach(card => {
    const url = card.getAttribute("data-url");
    if (!url) return;

    // Ensure keyboard accessibility
    card.setAttribute("tabindex", "0");
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        window.location.href = url;
      }
    });

    card.addEventListener("click", () => {
      window.location.href = url;
    });
  });

  // Lead form: sends directly through the secure Vercel CRM function.
  const leadForm = $("[data-lead-form]");
  if (leadForm) {
    const leadFormShownAt = Date.now(); // submit-timing trap (bots submit instantly)
    const status = $("[data-form-status]", leadForm);
    const fields = $$("[required]", leadForm);
    const submitButton = $("button[type='submit']", leadForm);
    // Remember the button's own label (already in the page's language) so we
    // can restore it after sending instead of hardcoding a translation.
    const submitDefault = submitButton ? submitButton.textContent.trim() : "";

    // Localized UI strings for the lead form (EN on /en/ pages, ES otherwise).
    const M = inEn ? {
      meterReady: "Diagnostic ready to send",
      meterPct:   (p) => `Diagnostic ${p}% ready`,
      sending:    "Sending…",
      sendingStatus: "Sending your request securely…",
      errorGeneric:  "The request could not be sent.",
      errorRetry:    "The request could not be sent. Please try again.",
      success:    "Thank you! We got your message and we'll reply very soon. 🌱",
      submit:     "Send request",
      consent:    "Please confirm you've read and accept the Privacy Policy and Terms."
    } : {
      meterReady: "Diagnóstico listo para enviar",
      meterPct:   (p) => `Diagnóstico ${p}% listo`,
      sending:    "Enviando…",
      sendingStatus: "Enviando tu solicitud de forma segura…",
      errorGeneric:  "No se pudo enviar la solicitud.",
      errorRetry:    "No se pudo enviar la solicitud. Intenta otra vez.",
      success:    "¡Gracias! Recibimos tu mensaje y te responderemos muy pronto. 🌱",
      submit:     "Enviar solicitud",
      consent:    "Por favor confirma que leíste y aceptas la Política de Privacidad y los Términos."
    };

    const meter = make("div", "form-meter");
    const meterText = make("span", "form-meter__text", M.meterPct(0));
    const meterTrack = make("span", "form-meter__track");
    const meterFill = make("span", "form-meter__fill");
    meterTrack.append(meterFill);
    meter.append(meterText, meterTrack);
    leadForm.prepend(meter);

    // Arriving from a plan button (?plan=negocio): preselect the service and
    // start the message with the chosen plan so the visitor doesn't repeat it.
    // Values are the <option> positions, identical in ES and EN.
    const PLAN_PREFILL = {
      basico:      [1, "el Plan Básico", "the Starter plan"],
      negocio:     [1, "el Plan Negocio", "the Business plan"],
      premium:     [1, "el Plan Premium", "the Premium plan"],
      chatbot:     [2, "el Chatbot con IA", "the AI Chatbot"],
      asistente:   [2, "el Asistente + CRM", "the Assistant + CRM"],
      voz:         [4, "el Agente de voz", "the Voice agent"],
      procesos:    [2, "la Automatización de procesos", "Process automation"],
      sistema:     [2, "el Sistema Completo de IA", "the Complete AI System"],
      "web-ia":    [3, "combinar web + IA", "combining web + AI"],
      fundador:    [1, "el programa de clientes fundadores", "the founding client program"],
      orientacion: [6, "", ""]
    };
    const chosenPlan = PLAN_PREFILL[new URLSearchParams(window.location.search).get("plan") || ""];
    if (chosenPlan) {
      const planSelect = $("select[name='plan']", leadForm);
      const planMessage = $("textarea[name='mensaje'], textarea[name='message']", leadForm);
      if (planSelect && planSelect.options[chosenPlan[0]]) planSelect.selectedIndex = chosenPlan[0];
      const label = inEn ? chosenPlan[2] : chosenPlan[1];
      if (planMessage && label && !planMessage.value.trim()) {
        planMessage.value = inEn ? `I'm interested in ${label}. ` : `Me interesa ${label}. `;
      }
    }

    const updateFormMeter = () => {
      const completed = fields.filter(field => field.type === "checkbox" ? field.checked : String(field.value || "").trim()).length;
      const percent = fields.length ? Math.round((completed / fields.length) * 100) : 0;
      meter.style.setProperty("--form-progress", `${percent}%`);
      meterText.textContent = percent === 100 ? M.meterReady : M.meterPct(percent);
    };
    fields.forEach(field => {
      field.addEventListener("input", updateFormMeter);
      field.addEventListener("change", updateFormMeter);
    });
    updateFormMeter();

    const setStatus = (message, state = "info") => {
      if (!status) return;
      status.textContent = message;
      status.dataset.state = state;
      status.hidden = false;
    };

    leadForm.addEventListener("submit", async (e) => {
      e.preventDefault();

      // Human check: if Turnstile is on the page AND loaded but not yet passed,
      // ask the user to complete it (don't even attempt to send). If Turnstile
      // failed to load entirely, we let it through and the server decides.
      const tsWidget = leadForm.querySelector(".cf-turnstile");
      const tsField  = leadForm.querySelector('[name="cf-turnstile-response"]');
      if (tsWidget && window.turnstile && (!tsField || !tsField.value)) {
        setStatus(inEn ? "Please complete the verification below." : "Por favor completa la verificación de seguridad.", "error");
        return;
      }

      // Privacy consent is mandatory (LOPDP/PIPEDA): block submit until ticked.
      const consentBox = leadForm.querySelector('[name="privacy_consent"]');
      if (consentBox && !consentBox.checked) {
        setStatus(M.consent, "error");
        return;
      }

      const formData = new FormData(leadForm);
      const rawPayload = Object.fromEntries(formData.entries());
      const payload = {
        website: rawPayload.website || "",
        name: rawPayload.name || rawPayload.nombre || "",
        email: rawPayload.email || "",
        company: rawPayload.company || rawPayload.negocio || "",
        service: rawPayload.service || rawPayload.plan || "",
        plan: rawPayload.crm_plan || "",
        message: rawPayload.message || rawPayload.mensaje || "",
        source_page: window.location.href,
        source_demo: rawPayload.source_demo || "",
        turnstile_token: rawPayload["cf-turnstile-response"] || "",
        privacy_consent: (consentBox && consentBox.checked) ? "yes" : "",
        consent_at: new Date().toISOString(),
        fill_ms: Date.now() - leadFormShownAt,
        utm_source: new URLSearchParams(window.location.search).get("utm_source") || "",
        utm_medium: new URLSearchParams(window.location.search).get("utm_medium") || "",
        utm_campaign: new URLSearchParams(window.location.search).get("utm_campaign") || ""
      };

      leadForm.classList.add("is-sending");
      if (submitButton) {
        submitButton.disabled = true;
        submitButton.textContent = M.sending;
      }
      setStatus(M.sendingStatus, "info");

      try {
        const response = await fetch(leadForm.action || "/api/submit-lead", {
          method: "POST",
          headers: {
            "Accept": "application/json",
            "Content-Type": "application/json"
          },
          body: JSON.stringify(payload)
        });
        const result = await response.json().catch(() => ({}));

        const sent = result.ok === true || result.success === true;
        if (!response.ok || !sent) {
          throw new Error(result.message || result.error || M.errorGeneric);
        }

        // Always show our own friendly, localized message (no internal/CRM wording).
        setStatus(M.success, "success");
        if (window.track) window.track("Lead Submitted");
        leadForm.reset();
        updateFormMeter();
      } catch (error) {
        setStatus(inEn ? M.errorRetry : (error.message || M.errorRetry), "error");
      } finally {
        leadForm.classList.remove("is-sending");
        if (submitButton) {
          submitButton.disabled = false;
          submitButton.textContent = submitDefault || M.submit;
        }
      }
    });
  }

  // ── Free Website Audit (lead magnet) ───────────────────────────
  // Self-contained; reuses the same secure /api/submit-lead endpoint so
  // there's no new backend. The visible URL field is "site_url" (NOT the
  // honeypot "website"), and company is auto-filled if left blank so the
  // API's required-field check always passes with a low-friction form.
  const auditForm = $("[data-audit-form]");
  if (auditForm) {
    const auditShownAt = Date.now(); // submit-timing trap
    const auditStatus = $("[data-audit-status]", auditForm);
    const auditBtn = $("button[type='submit']", auditForm);
    const auditBtnDefault = auditBtn ? auditBtn.textContent.trim() : "";
    const AM = inEn ? {
      sending: "Sending…",
      ok: "Got it! We'll send your free audit to your email within 24 h. 🎉",
      err: "Something went wrong. Please try again or use the contact form.",
      invalid: "Please add your site, your name and a valid email.",
      consent: "Please confirm you accept the Privacy Policy and Terms."
    } : {
      sending: "Enviando…",
      ok: "¡Listo! Te enviaremos tu auditoría gratis a tu correo en menos de 24 h. 🎉",
      err: "Algo falló. Intenta de nuevo o usa el formulario de contacto.",
      invalid: "Agrega tu sitio, tu nombre y un correo válido.",
      consent: "Por favor confirma que aceptas la Política de Privacidad y los Términos."
    };
    const setAuditStatus = (msg, state) => {
      if (!auditStatus) return;
      auditStatus.textContent = msg;
      auditStatus.dataset.state = state;
      auditStatus.hidden = false;
    };
    auditForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(auditForm).entries());
      const siteUrl = String(data.site_url || "").trim();
      const name = String(data.name || "").trim();
      const email = String(data.email || "").trim();
      if (!siteUrl || !name || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        setAuditStatus(AM.invalid, "error");
        return;
      }
      // Privacy consent is mandatory (LOPDP/PIPEDA).
      const auditConsent = auditForm.querySelector('[name="privacy_consent"]');
      if (auditConsent && !auditConsent.checked) {
        setAuditStatus(AM.consent, "error");
        return;
      }
      // Human check (Turnstile) — only block if the widget loaded but isn't passed.
      const tsField = auditForm.querySelector('[name="cf-turnstile-response"]');
      if (auditForm.querySelector(".cf-turnstile") && window.turnstile && (!tsField || !tsField.value)) {
        setAuditStatus(inEn ? "Please complete the verification below." : "Por favor completa la verificación de seguridad.", "error");
        return;
      }
      const payload = {
        website: data.website || "",            // honeypot — must stay empty
        name,
        email,
        company: String(data.company || "").trim() || siteUrl,
        service: inEn ? "Free website audit" : "Auditoría web gratuita",
        message: (inEn ? "Free audit requested for: " : "Solicita auditoría gratis de: ") + siteUrl,
        source_page: window.location.href,
        source_demo: "lead-magnet:audit",
        turnstile_token: data["cf-turnstile-response"] || "",
        privacy_consent: (auditConsent && auditConsent.checked) ? "yes" : "",
        consent_at: new Date().toISOString(),
        fill_ms: Date.now() - auditShownAt
      };
      if (auditBtn) { auditBtn.disabled = true; auditBtn.textContent = AM.sending; }
      auditForm.classList.add("is-sending");
      try {
        const res = await fetch("/api/submit-lead", {
          method: "POST",
          headers: { "Accept": "application/json", "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok || !(result.ok === true || result.success === true)) throw new Error("failed");
        setAuditStatus(AM.ok, "success");
        if (window.track) window.track("Audit Requested");
        auditForm.reset();
      } catch {
        setAuditStatus(AM.err, "error");
      } finally {
        auditForm.classList.remove("is-sending");
        if (auditBtn) { auditBtn.disabled = false; auditBtn.textContent = auditBtnDefault; }
      }
    });
  }

  // ── Conversion clicks (high intent) ────────────────────────────
  // One delegated listener: WhatsApp contacts + Shopify plan checkouts.
  document.addEventListener("click", (e) => {
    const link = e.target.closest && e.target.closest("a[href]");
    if (!link || !window.track) return;
    const href = link.getAttribute("href") || "";
    if (href.includes("wa.me") || href.includes("whatsapp")) {
      window.track("WhatsApp Click");
    } else if (href.includes("contacto.html") || href.includes("contact.html")) {
      window.track("Plan Contact Click");
    }
  });
})();
