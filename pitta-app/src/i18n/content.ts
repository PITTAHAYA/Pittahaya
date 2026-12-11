import type { Client, EmailMessage, Note, Stage, TimelineEvent } from '../data/types'
import { USER } from '../data/clients'
import { getLang, stageLabel, type Lang } from './index'

/**
 * CRM content in both languages. Client data stores template keys (email tpl, note tpl,
 * timeline tpl, task key) and is rendered through these functions, so switching language
 * is instant and keeps everything the user changed.
 */

const FEMALE = new Set(['Daniela', 'Gabriela', 'Valeria', 'Lucía', 'Élise', 'Sarah', 'Ximena', 'Mariana', 'Carmen', 'Núria', 'Isabella', 'Amelia', 'Amara', 'Sofia', 'Isabela', 'Chloé', 'Noor', 'Mei', 'Ana', 'Olivia', 'Camila', 'Elena', 'Grace', 'Astrid', 'Hannah', 'Leila', 'Freya', 'Charlotte', 'Zara', 'Valeria', 'Aiko', 'Inès', 'Priya'])
export const isFemale = (c: Pick<Client, 'first'>) => FEMALE.has(c.first)

const ROLES_ES: Record<string, [string, string]> = {
  CEO: ['CEO', 'CEO'],
  Founder: ['Fundador', 'Fundadora'],
  'Co-founder': ['Cofundador', 'Cofundadora'],
  'Creative Director': ['Director creativo', 'Directora creativa'],
  'Managing Director': ['Director general', 'Directora general'],
  Owner: ['Propietario', 'Propietaria'],
  'VP Brand': ['VP de Marca', 'VP de Marca'],
  'Brand Director': ['Director de marca', 'Directora de marca'],
  Chairwoman: ['Presidente del consejo', 'Presidenta del consejo'],
  'Head of Marketing': ['Director de marketing', 'Directora de marketing'],
  COO: ['COO', 'COO'],
  'Design Lead': ['Líder de diseño', 'Líder de diseño'],
  Winemaker: ['Enólogo', 'Enóloga'],
  Curator: ['Curador', 'Curadora'],
  'Director of Design': ['Director de diseño', 'Directora de diseño'],
  'Executive Director': ['Director ejecutivo', 'Directora ejecutiva'],
  'Managing Partner': ['Socio director', 'Socia directora'],
  'Studio Lead': ['Líder de estudio', 'Líder de estudio'],
  President: ['Presidente', 'Presidenta'],
  'Principal Designer': ['Diseñador principal', 'Diseñadora principal'],
  Principal: ['Socio principal', 'Socia principal'],
  'General Manager': ['Gerente general', 'Gerente general'],
  Director: ['Director', 'Directora'],
  'Head of Brand': ['Jefe de marca', 'Jefa de marca'],
  'Master Smith': ['Maestro herrero', 'Maestra herrera'],
  Designer: ['Diseñador', 'Diseñadora'],
  Gallerist: ['Galerista', 'Galerista'],
}

const TAGS_ES: Record<string, string> = {
  Hospitality: 'Hospitalidad', Enterprise: 'Corporativo', Referral: 'Referido', 'Real Estate': 'Bienes raíces', Launch: 'Lanzamiento',
  Furniture: 'Mobiliario', Interior: 'Interiorismo', Jewelry: 'Joyería', Digital: 'Digital', Watches: 'Relojería', Rebrand: 'Rebranding',
  Fashion: 'Moda', Campaign: 'Campaña', Spirits: 'Destilados', Packaging: 'Empaque', Fragrance: 'Perfumería', Retail: 'Retail',
  Marine: 'Náutica', APAC: 'APAC', Automotive: 'Automotriz', Events: 'Eventos', Wine: 'Vino', Art: 'Arte', Culture: 'Cultura',
  Beauty: 'Belleza', Materials: 'Materiales', Wellness: 'Bienestar', Architecture: 'Arquitectura', 'Non-profit': 'Sin fines de lucro',
  Lighting: 'Iluminación', Lifestyle: 'Estilo de vida', Film: 'Cine', Finance: 'Finanzas', Audio: 'Audio', Product: 'Producto',
  Craft: 'Artesanía', Food: 'Gastronomía', Coffee: 'Café', Export: 'Exportación', Tourism: 'Turismo',
}

const COUNTRIES_ES: Record<string, string> = {
  Italy: 'Italia', Sweden: 'Suecia', Japan: 'Japón', Brazil: 'Brasil', Ireland: 'Irlanda', France: 'Francia', Mexico: 'México',
  UAE: 'EAU', USA: 'EE. UU.', Singapore: 'Singapur', Germany: 'Alemania', UK: 'Reino Unido', Switzerland: 'Suiza',
  'South Korea': 'Corea del Sur', Morocco: 'Marruecos', Norway: 'Noruega', Lebanon: 'Líbano', Canada: 'Canadá', Denmark: 'Dinamarca',
  Pakistan: 'Pakistán', Greece: 'Grecia', Spain: 'España', Ecuador: 'Ecuador', Colombia: 'Colombia',
}

const CITIES_ES: Record<string, string> = {
  Florence: 'Florencia', Stockholm: 'Estocolmo', Tokyo: 'Tokio', Dublin: 'Dublín', Paris: 'París', 'Mexico City': 'Ciudad de México',
  Dubai: 'Dubái', Singapore: 'Singapur', Munich: 'Múnich', Porto: 'Oporto', London: 'Londres', Zurich: 'Zúrich', Seoul: 'Seúl',
  Sofia: 'Sofía', Sydney: 'Sídney', 'Rio de Janeiro': 'Río de Janeiro', 'New York': 'Nueva York', Copenhagen: 'Copenhague',
  Athens: 'Atenas', Vienna: 'Viena', Kyoto: 'Kioto', 'Los Angeles': 'Los Ángeles', Geneva: 'Ginebra', Milan: 'Milán',
  Seville: 'Sevilla', Edinburgh: 'Edimburgo', 'San Francisco': 'San Francisco', Montreal: 'Montreal', Oaxaca: 'Oaxaca',
}

const PROJECTS_ES: Record<string, string> = {
  'flagship hotel brand identity': 'identidad de marca para su hotel insignia',
  'residential launch campaign': 'campaña de lanzamiento residencial',
  'showroom interior concept': 'concepto de interiorismo para su showroom',
  'global rebrand & packaging': 'rebranding global y empaque',
  'e-commerce art direction': 'dirección de arte para e-commerce',
  'guest experience design system': 'sistema de diseño de experiencia del huésped',
  'couture campaign & lookbook': 'campaña de alta costura y lookbook',
  'bottle & label design': 'diseño de botella y etiqueta',
  'fragrance house flagship': 'tienda insignia de la casa de perfumes',
  'yacht interior & brand film': 'interiorismo de yate y película de marca',
  'resort wayfinding & identity': 'señalética e identidad del resort',
  'concept car launch event': 'evento de lanzamiento del auto conceptual',
  'estate label refresh': 'renovación de la etiqueta de la bodega',
  'exhibition identity': 'identidad de la exposición',
  'packaging system & retail': 'sistema de empaque y retail',
  'trade fair pavilion': 'pabellón para feria comercial',
  'textile collection campaign': 'campaña de la colección textil',
  'spa interior & identity': 'interiorismo e identidad del spa',
  'studio identity': 'identidad del estudio',
  'EV showroom experience': 'experiencia de showroom de autos eléctricos',
  'season poster series': 'serie de carteles de temporada',
  'harbour penthouse marketing suite': 'sala de ventas del penthouse frente al puerto',
  'boutique hotel identity': 'identidad del hotel boutique',
  'lighting collection catalogue': 'catálogo de la colección de iluminación',
  'brand refresh': 'renovación de marca',
  'Fifth Avenue flagship redesign': 'rediseño de la tienda insignia en la Quinta Avenida',
  'cellar door experience': 'experiencia de visita a la bodega',
  'collection launch film': 'película de lanzamiento de la colección',
  'private members club': 'club privado de socios',
  'speaker launch campaign': 'campaña de lanzamiento de bocinas',
  'palace hotel restoration branding': 'marca para la restauración del hotel palacio',
  'vintage release campaign': 'campaña de lanzamiento de la añada',
  'heritage storytelling site': 'sitio web de historia y herencia',
  'bridal lookbook': 'lookbook nupcial',
  'villa collection brand': 'marca de la colección de villas',
  'gallery rebrand': 'rebranding de la galería',
  'bicentennial campaign': 'campaña del bicentenario',
  'tea ceremony packaging': 'empaque para ceremonia del té',
  'members clubhouse interior': 'interiorismo de la casa club',
  'manufacture visitor centre': 'centro de visitantes de la manufactura',
}

const TASKS: Record<string, { en: string; es: string }> = {
  'lead.0': { en: 'Send studio credentials deck', es: 'Enviar presentación del estudio' },
  'lead.1': { en: 'Book discovery call', es: 'Agendar llamada de descubrimiento' },
  'lead.2': { en: 'Share relevant case study', es: 'Compartir caso de éxito relevante' },
  'lead.3': { en: 'Intro call with founder', es: 'Llamada de presentación con la fundación' },
  'qualified.0': { en: 'Run creative workshop', es: 'Hacer taller creativo' },
  'qualified.1': { en: 'Scope deliverables & budget', es: 'Definir entregables y presupuesto' },
  'qualified.2': { en: 'Site visit & brief', es: 'Visita al sitio y brief' },
  'qualified.3': { en: 'Share moodboard direction', es: 'Compartir dirección de moodboard' },
  'proposal.0': { en: 'Follow up on proposal', es: 'Dar seguimiento a la propuesta' },
  'proposal.1': { en: 'Walk through proposal live', es: 'Presentar la propuesta en vivo' },
  'proposal.2': { en: 'Revise fee structure', es: 'Revisar la estructura de honorarios' },
  'proposal.3': { en: 'Send revised timeline', es: 'Enviar calendario revisado' },
  'negotiation.0': { en: 'Finalize contract terms', es: 'Cerrar términos del contrato' },
  'negotiation.1': { en: 'Send signature request', es: 'Enviar solicitud de firma' },
  'negotiation.2': { en: 'Align on payment schedule', es: 'Acordar calendario de pagos' },
  'negotiation.3': { en: 'Confirm kickoff date', es: 'Confirmar fecha de arranque' },
  'won.0': { en: 'Schedule kickoff', es: 'Agendar arranque del proyecto' },
  'won.1': { en: 'Send onboarding pack', es: 'Enviar paquete de bienvenida' },
  'won.2': { en: 'Introduce project team', es: 'Presentar al equipo del proyecto' },
  'lost.0': { en: 'Send thank-you note', es: 'Enviar nota de agradecimiento' },
  'lost.1': { en: 'Log loss reasons', es: 'Registrar motivos de pérdida' },
  marco: { en: 'Follow up on revised contract', es: 'Dar seguimiento al contrato revisado' },
}

const L = (lang?: Lang) => lang ?? getLang()

export const cx = {
  role: (c: Client, lang?: Lang) => (L(lang) === 'es' ? ROLES_ES[c.role]?.[isFemale(c) ? 1 : 0] ?? c.role : c.role),
  project: (c: Client, lang?: Lang) => (L(lang) === 'es' ? PROJECTS_ES[c.project] ?? c.projectEs ?? c.project : c.project),
  /** Project name as a label (sentence case), for stats and file covers. */
  projectTitle: (c: Client, lang?: Lang) => capFirst(cx.project(c, lang)),
  tag: (t: string, lang?: Lang) => (L(lang) === 'es' ? TAGS_ES[t] ?? t : t),
  city: (city: string, lang?: Lang) => (L(lang) === 'es' ? CITIES_ES[city] ?? city : city),
  country: (country: string, lang?: Lang) => (L(lang) === 'es' ? COUNTRIES_ES[country] ?? country : country),
  task: (key: string | undefined, fallback: string, lang?: Lang) => (key && TASKS[key] ? TASKS[key][L(lang)] : fallback),

  email(c: Client, m: EmailMessage, lang?: Lang): { subject: string; body: string } {
    const l = L(lang)
    if (!m.tpl) return { subject: m.subject, body: m.body }
    if (m.tpl.startsWith('d-')) return draftText(c, m.tpl, l)
    const proj = cx.project(c, l)
    const subj = `${c.company} × Pittahaya — ${proj}`
    const T: Record<string, { en: [string, string]; es: [string, string] }> = {
      e1: {
        en: [subj, `Hi Juan,\n\nWe've admired Pittahaya's work for a while — the Maison Oro identity in particular. We're planning a ${proj} for next year and would love to explore working together.\n\nWould you have time for a call next week?\n\nBest,\n${c.first}`],
        es: [subj, `Hola Juan:\n\nAdmiramos el trabajo de Pittahaya desde hace tiempo, sobre todo la identidad de Maison Oro. Estamos planeando ${articleFor(proj)} para el próximo año y nos encantaría explorar trabajar juntos.\n\n¿Tendrías tiempo para una llamada la próxima semana?\n\nSaludos,\n${c.first}`],
      },
      e2: {
        en: [`Re: ${subj}`, `Dear ${c.first},\n\nThank you — that's very kind. A ${proj} is exactly the kind of work our studio loves. I've attached our credentials and two relevant case studies.\n\nThursday at 10:00 Pacific works on our side. Looking forward to it.\n\nWarmly,\nJuan`],
        es: [`Re: ${subj}`, `Hola ${c.first}:\n\nMuchas gracias, es muy amable. ${capFirst(articleFor(proj))} es justo el tipo de trabajo que nos encanta en el estudio. Te adjunto nuestra presentación y dos casos de éxito relevantes.\n\nEl jueves a las 10:00 (hora del Pacífico) nos queda perfecto. ¡Nos vemos!\n\nUn abrazo,\nJuan`],
      },
      e3: {
        en: [`Re: ${subj}`, `Juan,\n\nThe team loved the session. We're aligned on the direction — quiet, tactile, unmistakably ours. Could you send over scope and fees so we can take it to the board?\n\n${c.first}`],
        es: [`Re: ${subj}`, `Juan:\n\nAl equipo le encantó la sesión. Estamos alineados con la dirección: sobria, táctil, inconfundiblemente nuestra. ¿Nos podrías enviar el alcance y los honorarios para llevarlo al consejo?\n\n${c.first}`],
      },
      e4: {
        en: [`Proposal — ${proj}`, `Hi ${c.first},\n\nPlease find our proposal attached: three phases (Discovery, Design, Rollout) over 14 weeks, with a dedicated creative director and weekly reviews.\n\nHappy to walk you through it whenever suits.\n\nJuan`],
        es: [`Propuesta — ${proj}`, `Hola ${c.first}:\n\nTe adjunto nuestra propuesta: tres fases (Descubrimiento, Diseño, Implementación) en 14 semanas, con un director creativo dedicado y revisiones semanales.\n\nCon gusto te la presento cuando te acomode.\n\nJuan`],
      },
      e5won: {
        en: [`Re: Proposal — ${proj}`, `Juan — signed copy attached. We're thrilled. Let's set the kickoff.\n\n${c.first}`],
        es: [`Re: Propuesta — ${proj}`, `Juan, te adjunto la copia firmada. Estamos felices. Agendemos el arranque.\n\n${c.first}`],
      },
      e5: {
        en: [`Re: Proposal — ${proj}`, `Thanks Juan. The board is positive. Two small questions on the payment schedule and the rollout phase — can we discuss this week?\n\n${c.first}`],
        es: [`Re: Propuesta — ${proj}`, `Gracias, Juan. El consejo lo ve con buenos ojos. Tenemos dos dudas pequeñas sobre el calendario de pagos y la fase de implementación. ¿Lo hablamos esta semana?\n\n${c.first}`],
      },
    }
    const pair = T[m.tpl]?.[l]
    return pair ? { subject: pair[0], body: pair[1] } : { subject: m.subject, body: m.body }
  },

  note(c: Client, n: Note, lang?: Lang) {
    if (n.tpl === undefined) return n.text
    const pool = L(lang) === 'es'
      ? [
          `${c.first} prefiere notas de voz cortas a correos largos. Responde más rápido temprano por la mañana.`,
          'La decisión se comparte con el consejo: preparar un resumen de una página para cada hito.',
          'Le encantó la paleta de latón y travertino del taller. Mantener viva esa línea.',
          'Presupuesto flexible si llegamos a la ventana de lanzamiento de primavera.',
          'Mencionó la apertura de una segunda propiedad el próximo año: posible proyecto adicional.',
          'Quiere un único punto de contacto; asignar un director creativo dedicado.',
        ]
      : [
          `${c.first} prefers short voice notes over long emails. Responds fastest early morning.`,
          'Decision is shared with the board — prepare a one-page summary for every milestone.',
          'Loved the brass and travertine palette in the workshop. Keep that thread alive.',
          'Budget flexible if we can hit the spring launch window.',
          'Mentioned a second property opening next year — potential follow-on project.',
          'Wants a single point of contact; assign a dedicated creative director.',
        ]
    return pool[n.tpl] ?? n.text
  },

  event(c: Client, e: TimelineEvent, lang?: Lang): { title: string; detail: string } {
    const l = L(lang)
    if (!e.tpl) return { title: e.title, detail: e.detail }
    const p = e.p ?? {}
    const es = l === 'es'
    const emailSubj = (tpl?: string) => (tpl ? cx.email(c, { id: '', from: 'us', author: '', subject: e.detail, body: '', daysAgo: 0, tpl }, l).subject : e.detail)
    switch (e.tpl) {
      case 'inbound': return es ? { title: 'Consulta entrante', detail: `${c.first} escribió desde el sitio del estudio` } : { title: 'Inbound enquiry', detail: `${c.first} reached out via the studio site` }
      case 'discovery': return es ? { title: 'Llamada de descubrimiento', detail: '42 min · brief, rango de presupuesto, quién decide' } : { title: 'Discovery call', detail: '42 min · brief, budget band, decision makers' }
      case 'workshop': return es ? { title: 'Taller creativo', detail: 'Moodboards revisados en el estudio de Vancouver' } : { title: 'Creative workshop', detail: 'Moodboards reviewed at the Vancouver studio' }
      case 'toQualified': return es ? { title: 'Pasó a Calificado', detail: 'Presupuesto y calendario confirmados' } : { title: 'Moved to Qualified', detail: 'Budget and timeline confirmed' }
      case 'proposalSent': return es ? { title: 'Propuesta enviada', detail: 'Tres fases · 14 semanas' } : { title: 'Proposal sent', detail: 'Three phases · 14 weeks' }
      case 'board': return es ? { title: 'Presentación al consejo', detail: `Presentado al consejo de ${c.company}` } : { title: 'Board presentation', detail: `Presented to the ${c.company} board` }
      case 'signedInit': return es ? { title: 'Contrato firmado', detail: 'Arranque agendado' } : { title: 'Contract signed', detail: 'Kickoff scheduled' }
      case 'lostInit': return es ? { title: 'Marcado como perdido', detail: 'Eligieron un equipo interno' } : { title: 'Marked as Lost', detail: 'Went with an in-house team' }
      case 'reply': return { title: es ? `Respuesta de ${c.first}` : `Reply from ${c.first}`, detail: emailSubj(p.email) }
      case 'followUp': return { title: es ? 'Seguimiento enviado' : 'Follow-up sent', detail: emailSubj(p.email) }
      case 'moved': {
        const st = (p.stage ?? 'lead') as Stage
        return es
          ? { title: st === 'won' ? 'Contrato firmado' : `Pasó a ${stageLabel(st, l)}`, detail: `Actualizado por ${USER.first}` }
          : { title: st === 'won' ? 'Contract signed' : `Moved to ${stageLabel(st, l)}`, detail: `Updated by ${USER.first}` }
      }
      case 'logged': {
        const k = p.kind ?? 'call'
        const t = es ? { call: 'Llamada registrada', email: 'Correo registrado', meeting: 'Reunión registrada' } : { call: 'Call logged', email: 'Email logged', meeting: 'Meeting logged' }
        return { title: t[k as 'call'] ?? e.title, detail: p.text || (es ? 'Sin notas' : 'No notes') }
      }
      case 'created': return es ? { title: 'Cliente creado', detail: `Agregado por ${USER.first}` } : { title: 'Client created', detail: `Added by ${USER.first}` }
      case 'noteAdded': return { title: es ? 'Nota agregada' : 'Note added', detail: p.text ?? '' }
      case 'taskDone': return { title: `${es ? 'Hecho' : 'Done'}: ${cx.task(p.task, p.taskText ?? '', l)}`, detail: es ? 'Completado desde Hoy' : 'Completed from Today focus' }
      default: return { title: e.title, detail: e.detail }
    }
  },

  insight(c: Client, lang?: Lang): { text: string; cta: string } {
    const es = L(lang) === 'es'
    const pct = c.id === 'marco-salazar' ? 34 : 22 + Math.floor((c.seed * 7) % 20)
    if (c.stage === 'won')
      return es
        ? { text: '¡Firmado! Los estudios que envían una nota de arranque en menos de 48 horas logran un 27% más de satisfacción. ¿Redacto el arranque?', cta: 'Redactar arranque' }
        : { text: 'Signed. Studios that send a kickoff note within 48 hours see 27% higher client satisfaction. Draft the kickoff?', cta: 'Draft kickoff' }
    if (c.lastContactDays >= 7)
      return es
        ? { text: `${USER.first} no ha sabido de ${c.first} en ${c.lastContactDays} días. Los negocios así cierran un ${pct}% más rápido con un seguimiento antes de 10 días. ¿Redacto uno?`, cta: 'Redactar' }
        : { text: `${USER.first} hasn't heard from ${c.first} in ${c.lastContactDays} days. Deals like this close ${pct}% faster with a follow-up within 10 days. Draft one?`, cta: 'Draft' }
    if (c.stage === 'negotiation')
      return es
        ? { text: `${c.first} abrió el contrato 4 veces desde el martes. El interés está alto: una solicitud de firma hoy cierra el 81% de las veces. ¿Redacto una?`, cta: 'Redactar' }
        : { text: `${c.first} opened the contract 4 times since Tuesday. Momentum is high — a signature request today closes 81% of the time. Draft one?`, cta: 'Draft' }
    if (c.stage === 'proposal')
      return es
        ? { text: `El equipo de ${c.first} vio la propuesta 6 veces esta semana y el interés subió 18%. ¿Ofrecemos una presentación en vivo?`, cta: 'Redactar' }
        : { text: `${c.first}'s team viewed the proposal 6 times this week and engagement is up 18%. Offer a live walkthrough?`, cta: 'Draft' }
    if (c.stage === 'qualified')
      return es
        ? { text: `${c.company} se parece a 3 de tus mejores cierres del año. Un moodboard a la medida duplica las respuestas en esta etapa. ¿Redacto una nota?`, cta: 'Redactar' }
        : { text: `${c.company} looks like 3 of your best wins this year. A tailored moodboard doubles reply rates at this stage. Draft a note?`, cta: 'Draft' }
    return es
      ? { text: `${c.first} llegó a Pittahaya por recomendación. Los prospectos que reciben un caso de éxito en 48 horas convierten 2.3× más. ¿Redacto una presentación?`, cta: 'Redactar' }
      : { text: `${c.first} found Pittahaya through a referral. Leads who get a case study within 48 hours convert 2.3× more often. Draft an intro?`, cta: 'Draft' }
  },

  /** Which AI draft fits this client right now (stored on the sent email as its template). */
  draftKind(c: Client) {
    if (c.id === 'marco-salazar') return 'd-marco'
    if (c.stage === 'won') return 'd-won'
    if (c.stage === 'negotiation') return 'd-neg'
    if (c.stage === 'proposal') return 'd-prop'
    return 'd-other'
  },
  draft(c: Client, lang?: Lang) {
    return draftText(c, cx.draftKind(c), L(lang))
  },
}

function draftText(c: Client, kind: string, l: Lang): { subject: string; body: string } {
  const proj = cx.project(c, l)
  if (l === 'es') {
    const sign = `Un abrazo,\n${USER.first}`
    switch (kind) {
      case 'd-marco': return { subject: `Re: Propuesta — ${proj}`, body: `Hola Marco:\n\nEspero que la cosecha en Guayaquil vaya muy bien. Hace unos días te enviamos la propuesta de ${proj} y quería saber si tu equipo tuvo oportunidad de revisarla.\n\nSi algo no encaja en alcance o calendario, lo ajustamos sin problema. ¿Te parece una llamada de veinte minutos el jueves para resolver dudas?\n\n${sign}` }
      case 'd-won': return { subject: `Bienvenidos a Pittahaya — arranque de ${proj}`, body: `Hola ${c.first}:\n\nEstamos felices de empezar. Te adjunto el paquete de bienvenida y al equipo que te acompañará en cada paso, liderado por nuestro director creativo, Luca Ferri.\n\n¿Podemos reservar 90 minutos la próxima semana para el taller de arranque? El martes o miércoles por la mañana nos quedan bien.\n\n${sign}` }
      case 'd-neg': return { subject: `Listo para firma — ${proj}`, body: `Hola ${c.first}:\n\nGracias por las preguntas tan puntuales de esta semana. Ya incorporé los cambios y el acuerdo final está listo para firma.\n\nSi les sirve, en quince minutos puedo repasar los últimos detalles con tu equipo, cuando les acomode.\n\n${sign}` }
      case 'd-prop': return { subject: '¿Repasamos la propuesta juntos?', body: `Hola ${c.first}:\n\nEspero que la propuesta le haya servido a tu equipo. En lugar de dejarla en un PDF, me encantaría contarte el pensamiento creativo detrás, que es la parte que más nos emociona.\n\n¿Les funciona una llamada de 30 minutos el jueves o el viernes?\n\n${sign}` }
      default: return { subject: `${c.company} × Pittahaya — algunas ideas`, body: `Hola ${c.first}:\n\nFue un gusto conocer los planes para ${articleFor(proj)}. Preparé un moodboard breve y dos casos de éxito muy cercanos a lo que buscan.\n\n¿Tendrías tiempo para una llamada la próxima semana y revisarlos juntos?\n\n${sign}` }
    }
  }
  const sign = `Warmly,\n${USER.first}`
  switch (kind) {
    case 'd-marco': return { subject: `Re: Proposal — ${proj}`, body: `Dear Marco,\n\nI hope the harvest season in Guayaquil is going well. We sent over the proposal for the ${proj} a few days ago and I wanted to check whether your team has had a chance to review it.\n\nIf anything in the scope or timeline doesn't fit, we'll happily adjust. Would a twenty-minute call on Thursday help answer any questions?\n\n${sign}` }
    case 'd-won': return { subject: `Welcome to Pittahaya — kickoff for ${proj}`, body: `Dear ${c.first},\n\nWe're delighted to begin. Attached is your onboarding pack and the team who'll be with you every step — led by our creative director, Luca Ferri.\n\nCould we hold 90 minutes next week for the kickoff workshop? Tuesday or Wednesday morning both work on our side.\n\n${sign}` }
    case 'd-neg': return { subject: `Ready for signature — ${proj}`, body: `Dear ${c.first},\n\nThank you for the thoughtful questions this week. I've incorporated the changes and the final agreement is ready for signature.\n\nIf it's helpful, I can walk your team through the last details in fifteen minutes — whenever suits you.\n\n${sign}` }
    case 'd-prop': return { subject: 'A quick walkthrough of the proposal?', body: `Dear ${c.first},\n\nI hope the proposal has been useful for your team. Rather than leave it to a PDF, I'd love to walk you through the creative thinking behind it — it's the part we're most excited about.\n\nWould a 30-minute call on Thursday or Friday work?\n\n${sign}` }
    default: return { subject: `${c.company} × Pittahaya — a few ideas`, body: `Dear ${c.first},\n\nIt was a pleasure hearing about the ${proj}. I've put together a short moodboard and two case studies that feel close to your ambitions.\n\nWould you have time for a call next week to explore them together?\n\n${sign}` }
  }
}

/** Spanish article by the project noun's gender: "una identidad de marca…", "un sistema de diseño…". */
const MASC = new Set(['concepto', 'rebranding', 'sistema', 'diseño', 'interiorismo', 'evento', 'pabellón', 'catálogo', 'rediseño', 'club', 'sitio', 'lookbook', 'empaque', 'centro'])
function articleFor(proj: string) {
  return `${MASC.has(proj.split(' ')[0].toLowerCase()) ? 'un' : 'una'} ${proj}`
}
const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
