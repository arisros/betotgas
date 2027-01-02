/** What a rider sees of the helmet from inside. Sizes are shares of half the short side of the screen. */
export interface HelmetView {
  /** How far the helmet reaches into the picture. The opening is round, so its corners are further in. */
  port: { top: number; sides: number; bottom: number } | null;
  /** The peak or visor above the eyes. `bend` is how much higher it ends in the middle than in the corners. */
  peak: { size: number; bend: number } | null;
  /** A clear shield, which has the colour of the visor. `edge` is where it ends, up from the bottom, or null out of view. */
  shield: { edge: number | null } | null;
}

const FULL_FACE: HelmetView = { port: { top: 0.1, sides: 0.08, bottom: 0.07 }, peak: null, shield: { edge: null } };
const HARD_HAT: HelmetView = { port: null, peak: { size: 0.1, bend: 0.1 }, shield: null };

/** A helmet that is not here, such as a peci, leaves the view open. */
export const HELMET_VIEWS: Readonly<Partial<Record<string, HelmetView>>> = {
  racing: FULL_FACE,
  shark: FULL_FACE,
  half: { port: { top: 0.08, sides: 0.02, bottom: -0.6 }, peak: null, shield: { edge: 0.13 } },
  classic: { port: null, peak: { size: 0.19, bend: 0.05 }, shield: null },
  adventure: { port: { top: 0.02, sides: 0.05, bottom: 0.09 }, peak: { size: 0.17, bend: 0.16 }, shield: { edge: null } },
  damkar: HARD_HAT,
  proyek: HARD_HAT,
};
