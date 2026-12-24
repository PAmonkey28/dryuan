/**
 * views.js — 照片角度的定義：從哪個方向拍、畫面座標怎麼對應、要標哪些點
 *
 * project(x, y, z) 回傳從該角度看到的平面座標 [右, 下]（單位同模型）。
 * 標記的 near 是標準頭型上的大概位置，實際使用最接近的頂點；
 * extreme 表示改用該方向最突出的頂點（例如頭頂最高點）。
 */
export const VIEWS = {
  front: {
    label: '正面', hint: '平視鏡頭，露出額頭與髮際線',
    dir: [0, 0, 1],
    project: (x, y) => [x, -y],
    markers: [
      { id: 'crown', label: '頭頂最高點', near: [0, 11.6, 0], extreme: [0, 1, 0] },
      { id: 'eyeR', label: '患者右眼瞳孔', near: [-3.1, -0.1, 8.1] },
      { id: 'eyeL', label: '患者左眼瞳孔', near: [3.1, -0.1, 8.1] },
      { id: 'nose', label: '鼻尖', near: [0, -3.5, 10.6] },
      { id: 'chin', label: '下巴最低點', near: [0, -11.3, 7.2] },
      { id: 'sideR', label: '患者右側頭緣', near: [-7.5, 4, -0.9] },
      { id: 'sideL', label: '患者左側頭緣', near: [7.5, 4, -0.9] },
    ],
  },
  top: {
    label: '頭頂', hint: '由上往下拍；額頭朝照片下方',
    dir: [0, 1, 0],
    project: (x, y, z) => [x, z],
    markers: [
      { id: 'brow', label: '額頭最前緣', near: [0, 4.5, 8.7] },
      { id: 'occiput', label: '後腦最突出處', near: [0, 3, -10.5] },
      { id: 'sideR', label: '患者右側頭緣', near: [-7.5, 4, -0.9] },
      { id: 'sideL', label: '患者左側頭緣', near: [7.5, 4, -0.9] },
    ],
  },
  left: {
    label: '左側面', hint: '患者的左臉；臉朝照片左方',
    dir: [1, 0, 0],
    project: (x, y, z) => [-z, -y],
    markers: [
      { id: 'crown', label: '頭頂最高點', near: [0, 11.6, 0], extreme: [0, 1, 0] },
      { id: 'canthus', label: '外眼角', near: [4.6, -0.1, 6.7] },
      { id: 'nose', label: '鼻尖', near: [0, -3.5, 10.6] },
      { id: 'chin', label: '下巴最低點', near: [0, -11.3, 7.2] },
      { id: 'ear', label: '耳孔', near: [8, -1, 0] },
      { id: 'occiput', label: '後腦最突出處', near: [0, 3, -10.5] },
    ],
  },
  right: {
    label: '右側面', hint: '患者的右臉；臉朝照片右方',
    dir: [-1, 0, 0],
    project: (x, y, z) => [z, -y],
    markers: [
      { id: 'crown', label: '頭頂最高點', near: [0, 11.6, 0], extreme: [0, 1, 0] },
      { id: 'canthus', label: '外眼角', near: [-4.6, -0.1, 6.7] },
      { id: 'nose', label: '鼻尖', near: [0, -3.5, 10.6] },
      { id: 'chin', label: '下巴最低點', near: [0, -11.3, 7.2] },
      { id: 'ear', label: '耳孔', near: [-8, -1, 0] },
      { id: 'occiput', label: '後腦最突出處', near: [0, 3, -10.5] },
    ],
  },
  back: {
    label: '後面', hint: '選填；可看到後枕部的頭髮',
    dir: [0, 0, -1],
    project: (x, y) => [-x, -y],
    markers: [
      { id: 'crown', label: '頭頂最高點', near: [0, 11.6, 0], extreme: [0, 1, 0] },
      { id: 'sideL', label: '患者左側頭緣', near: [7.5, 4, -0.9] },
      { id: 'sideR', label: '患者右側頭緣', near: [-7.5, 4, -0.9] },
      { id: 'lobeL', label: '患者左耳垂', near: [8, -4.2, -0.8] },
      { id: 'lobeR', label: '患者右耳垂', near: [-8, -4.2, -0.8] },
    ],
  },
};
export const VIEW_KEYS = Object.keys(VIEWS);

/** 找出每個標記對應的頂點編號 */
export function resolveMarkers(base) {
  const find = ({ near, extreme }) => {
    let best = 0, score = -Infinity;
    for (let i = 0; i < base.length; i += 3) {
      const s = extreme
        ? base[i] * extreme[0] + base[i + 1] * extreme[1] + base[i + 2] * extreme[2] - Math.abs(base[i]) * 0.02
        : -Math.hypot(base[i] - near[0], base[i + 1] - near[1], base[i + 2] - near[2]);
      if (s > score) { score = s; best = i / 3; }
    }
    return best;
  };
  return Object.fromEntries(VIEW_KEYS.map((k) => [k, VIEWS[k].markers.map(find)]));
}
