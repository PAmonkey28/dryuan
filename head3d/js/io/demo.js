/** demo.js — 由程式繪製的示範照片（不是真人）。頭型比例、光線與背景故意與標準模型不同。 */
import { applyShape } from '../core/headShape.js';
import { templateLoss } from '../core/scalp.js';
import { VIEW_KEYS, VIEWS } from '../core/views.js';

export const DEMO_SHAPE = { width: 1.06, length: 0.95, jaw: 1 };
export const DEMO_TEMPLATE = 'IV';
const TINT = { front: [1, 1, 1], top: [1.06, 1.02, 0.96], left: [0.9, 0.92, 0.97], right: [0.97, 0.95, 0.92], back: [0.88, 0.88, 0.9] };

export function makeDemoPhotos(model, scene) {
  const positions = applyShape(model.base, DEMO_SHAPE);
  const loss = templateLoss(model.base, DEMO_TEMPLATE);
  return Object.fromEntries(VIEW_KEYS.map((view) => {
    const { canvas, toPixel } = scene.renderSynthetic(view, { positions, loss, background: [0.55, 0.63, 0.68], tint: TINT[view] });
    const points = model.markerVertex[view].map((v) => toPixel(VIEWS[view].project(positions[v * 3], positions[v * 3 + 1], positions[v * 3 + 2])));
    return [view, { canvas, points }];
  }));
}
