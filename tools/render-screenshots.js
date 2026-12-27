// Render BotArena's four entry screenshots with the software rasterizer.
// Each scene is the app's own model (game/src/model.js) at a chosen state,
// drawn by the app's own view functions (game/src/views.js) — the arena mid-
// duel, the replay stepped to a specific order, the leaderboard, and the
// version comparison. The same scenes can be staged in the browser with
// ?shot=arena|replay|board|compare (game/src/main.js).

import { createModel } from '../game/src/model.js';
import { createPassiveUi, drawApp, SCENE_WIDTH, SCENE_HEIGHT } from '../game/src/views.js';
import { createRasterPainter } from './raster.js';

function renderScene(setup) {
  const model = createModel();
  const ui = createPassiveUi();
  setup(model, ui);
  const { painter, toPng } = createRasterPainter(SCENE_WIDTH, SCENE_HEIGHT);
  drawApp(painter, ui, model);
  return toPng();
}

/** The four screenshots, in name order (the first is the cover). */
export function renderScreenshots() {
  return [
    {
      name: '1-arena.png',
      png: renderScene((model, ui) => {
        model.view = 'arena';
        model.arena.step = 18; // mid-duel: leg 1, order 19 about to be read
        ui.scroll['arena:log'] = Math.max(0, model.arena.step * 30 - 336);
      }),
    },
    {
      name: '2-replay.png',
      png: renderScene((model, ui) => {
        model.view = 'replay';
        model.replay.step = 23; // stepped to one specific order of leg 1
        ui.scroll['replay:log'] = Math.max(0, (model.replay.step + 1) * 30 - 152);
      }),
    },
    {
      name: '3-leaderboard.png',
      png: renderScene((model) => {
        model.view = 'board';
      }),
    },
    {
      name: '4-compare.png',
      png: renderScene((model) => {
        model.view = 'compare';
      }),
    },
  ];
}
