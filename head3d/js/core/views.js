/**
 * views.js — 照片角度的定義：從哪個方向拍、要標哪些點、輪廓點在哪些方位
 *
 * right、down：照片的右方與下方在模型上的方向；dir：頭指向鏡頭的方向。
 * 標記分兩種：
 *   - 一般標記對應頭上固定的位置（眼睛、鼻尖…），near 是標準頭型上的大概位置；
 *   - 有 edge 的標記是「照片中最邊緣的位置」（例如頭頂最高點），實際對應的頭皮位置會隨拍攝角度改變，
 *     edge 為畫面方向 [右, 下]，region 限定頭上的範圍。
 * arcs：可以比對頭部輪廓的方位範圍（度；0 = 右、90 = 下、-90 = 上），避開耳朵與頸部。
 * sigma：拍攝角度通常會偏離多少度。
 */
const skull = (x, y) => y > 3;
const CROWN = { id: 'crown', label: '頭頂最高點', near: [0, 11.6, 0], edge: [0, -1], region: skull };
const side = (id, label, x, right) => ({ id, label, near: [x, 4, -0.9], edge: [right, 0], region: skull });

export const VIEWS = {
  front: {
    label: '正面', hint: '平視鏡頭，露出額頭與髮際線',
    dir: [0, 0, 1], right: [1, 0, 0], down: [0, -1, 0], sigma: 15,
    tilt: ['鏡頭偏低', '鏡頭偏高'], turn: ['偏患者右側', '偏患者左側'],
    arcs: [[-172, -8], [56, 74], [106, 124]],
    markers: [
      CROWN,
      { id: 'eyeR', label: '患者右眼瞳孔', near: [-3.1, -0.1, 8.1] },
      { id: 'eyeL', label: '患者左眼瞳孔', near: [3.1, -0.1, 8.1] },
      { id: 'nose', label: '鼻尖', near: [0, -3.5, 10.6] },
      { id: 'chin', label: '下巴最低點', near: [0, -11.3, 7.2] },
      side('sideR', '患者右側頭緣', -7.5, -1),
      side('sideL', '患者左側頭緣', 7.5, 1),
    ],
  },
  top: {
    label: '頭頂', hint: '由上往下拍；額頭朝照片下方',
    dir: [0, 1, 0], right: [1, 0, 0], down: [0, 0, 1], sigma: 8,
    tilt: ['鏡頭偏額頭', '鏡頭偏後腦'], turn: ['偏患者右側', '偏患者左側'],
    arcs: [[-164, -16], [18, 56], [124, 162]],
    markers: [
      { id: 'brow', label: '額頭最前緣', near: [0, 4.5, 8.7], edge: [0, 1], region: skull },
      { id: 'occiput', label: '後腦最突出處', near: [0, 3, -10.5], edge: [0, -1], region: skull },
      side('sideR', '患者右側頭緣', -7.5, -1),
      side('sideL', '患者左側頭緣', 7.5, 1),
    ],
  },
  left: {
    label: '左側面', hint: '患者的左臉；臉朝照片左方',
    dir: [1, 0, 0], right: [0, 0, -1], down: [0, -1, 0], sigma: 15,
    tilt: ['鏡頭偏低', '鏡頭偏高'], turn: ['偏前方', '偏後方'],
    arcs: [[-170, 34]],
    markers: [
      CROWN,
      { id: 'canthus', label: '外眼角', near: [4.6, -0.1, 6.7] },
      { id: 'nose', label: '鼻尖', near: [0, -3.5, 10.6] },
      { id: 'chin', label: '下巴最低點', near: [0, -11.3, 7.2] },
      { id: 'ear', label: '耳孔', near: [8, -1, 0] },
      { id: 'occiput', label: '後腦最突出處', near: [0, 3, -10.5], edge: [1, 0], region: (x, y) => y > -2 },
    ],
  },
  right: {
    label: '右側面', hint: '患者的右臉；臉朝照片右方',
    dir: [-1, 0, 0], right: [0, 0, 1], down: [0, -1, 0], sigma: 15,
    tilt: ['鏡頭偏低', '鏡頭偏高'], turn: ['偏後方', '偏前方'],
    arcs: [[-214, -10]],
    markers: [
      CROWN,
      { id: 'canthus', label: '外眼角', near: [-4.6, -0.1, 6.7] },
      { id: 'nose', label: '鼻尖', near: [0, -3.5, 10.6] },
      { id: 'chin', label: '下巴最低點', near: [0, -11.3, 7.2] },
      { id: 'ear', label: '耳孔', near: [-8, -1, 0] },
      { id: 'occiput', label: '後腦最突出處', near: [0, 3, -10.5], edge: [-1, 0], region: (x, y) => y > -2 },
    ],
  },
  back: {
    label: '後面', hint: '選填；可看到後枕部的頭髮',
    dir: [0, 0, -1], right: [-1, 0, 0], down: [0, -1, 0], sigma: 15,
    tilt: ['鏡頭偏低', '鏡頭偏高'], turn: ['偏患者左側', '偏患者右側'],
    arcs: [[-172, -8]],
    markers: [
      CROWN,
      side('sideL', '患者左側頭緣', 7.5, -1),
      side('sideR', '患者右側頭緣', -7.5, 1),
      { id: 'lobeL', label: '患者左耳垂', near: [8, -4.2, -0.8] },
      { id: 'lobeR', label: '患者右耳垂', near: [-8, -4.2, -0.8] },
    ],
  },
};
export const VIEW_KEYS = Object.keys(VIEWS);

/** 每個角度的輪廓點方位：每段範圍內約每 20 度一個 */
for (const v of Object.values(VIEWS)) {
  v.contourAngles = v.arcs.flatMap(([from, to]) => {
    const n = Math.max(2, Math.round((to - from) / 20) + 1);
    return Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1));
  });
}

/** 找出每個標記在標準頭型上最接近的頂點 */
export function resolveMarkers(base) {
  const find = ({ near }) => {
    let best = 0, score = Infinity;
    for (let i = 0; i < base.length; i += 3) {
      const s = Math.hypot(base[i] - near[0], base[i + 1] - near[1], base[i + 2] - near[2]);
      if (s < score) { score = s; best = i / 3; }
    }
    return best;
  };
  return Object.fromEntries(VIEW_KEYS.map((k) => [k, VIEWS[k].markers.map(find)]));
}
