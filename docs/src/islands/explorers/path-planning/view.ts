/** Where the world is drawn on the stage (pure, so that tests can compute the same screen positions). */
import { fitPlot, type Box } from '../_algo/layout';

/** Values in the frame's HUD for this explorer. */
export const HUD_ROWS = 3;

/** The rectangle of the world inside a stage of `w` by `h` pixels, clear of the values box, toolbar and transport. */
export function worldBox(w: number, h: number, worldWidth: number, worldHeight: number): Box {
  return fitPlot(w, h, worldWidth / worldHeight, { left: 14, right: 14, top: 14, bottom: 14, hud: HUD_ROWS });
}
