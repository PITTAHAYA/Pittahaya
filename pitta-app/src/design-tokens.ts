/**
 * Tokens de diseño de PITTA OS, extraídos de NEBULA (src/index.css).
 * Regla: ningún componente nuevo usa colores, radios, blur o tiempos fuera de aquí.
 */
export const T = {
  bg: '#05060a', magenta: '#ff2e7e', pink: '#ff4fa3', cyan: '#3df5ff', gold: '#ffc56b', red: '#ff3b5c', violet: '#8c7bff',
  text: '#f4f1f8', dim: 'rgba(244,241,248,0.56)', faint: 'rgba(244,241,248,0.32)',
  glass: 'rgba(14,15,26,0.42)', glassStrong: 'rgba(14,15,26,0.62)', line: 'rgba(255,255,255,0.08)',
  serif: "'Instrument Serif', 'Times New Roman', serif", ui: "'Inter Tight', system-ui, sans-serif", mono: "'JetBrains Mono', ui-monospace, monospace",
  ease: [0.16, 1, 0.3, 1] as const, easeCss: 'cubic-bezier(0.16, 1, 0.3, 1)',
  blur: { sm: 20, md: 24, lg: 30 }, radius: { pill: 99, md: 14, lg: 22 }, dur: { fast: 0.2, base: 0.4, slow: 0.6 },
} as const
/** Salud del cliente → color del anillo (mapa aprobado): cian al día, violeta enfriándose, rojo en riesgo. */
export const HEALTH_COLOR = { ok: T.cyan, cool: T.violet, risk: T.red } as const
