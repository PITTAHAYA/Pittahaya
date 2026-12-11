/**
 * Animated scene parameters, tweened by GSAP and read every frame by shaders/effects.
 */
export const fx = {
  boot: 0, // 0 = boot sequence in progress, 1 = galaxy revealed
  bootPulse: 0,
  bootForm: 0,
  bootShatter: 0,
  bootVisible: 0,
  flatten: 0, // 0 galaxy, 1 pipeline top-down
  world: 0, // 0 galaxy, 1 globe
  focus: 0, // 1 = Today mode darkness
  focusPlanet: 0, // 1 = a planet is selected (deep dive)
  bloom: 0.8,
  bloomBoost: 0,
  chroma: 0,
  chromaBoost: 0,
  dof: 0,
  lens: { x: 0.5, y: 0.5, strength: 0 },
  wave: { x: 0.5, y: 0.5, radius: 0, strength: 0 },
  shake: 0,
  coreFlash: 0,
  ringGlow: [0, 0, 0, 0, 0],
  lostGlow: 0,
  risk: 0,
  quality: 1, // adaptive particle density 0.35..1
  recording: 0,
  timeMachine: 0,
  endCard: 0,
}
