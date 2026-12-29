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

  /** Correos y notas reales se muestran tal como están en el CRM. */
  email(_c: Client, m: EmailMessage, _lang?: Lang): { subject: string; body: string } {
    return { subject: m.subject, body: m.body }
  },

  note(_c: Client, n: Note, _lang?: Lang) {
    return n.text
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
}

const capFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
