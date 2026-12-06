/**
 * faceLandmarker.js — 在瀏覽器內執行 MediaPipe Face Landmarker（WebAssembly，CPU）
 *
 * ★ 隱私：模型與程式都是本專案內的檔案（js/vendor/mediapipe/），在本機記憶體中解壓後執行。
 *   App 的 CSP 只允許 blob:（本機記憶體網址）連線，沒有任何連到 Google 或其他伺服器的可能。
 *
 * 只在使用者按下「自動對齊」時才載入（約 8 MB），不影響一般啟動速度。
 */

import { ALL_IDS } from '../core/landmarkAlign.js';

const BASE = new URL('../vendor/mediapipe/', import.meta.url).href;

// MediaPipe 478 點臉部模型的特徵點編號
export const LM = {
  rightEyeOuter: 33, // 受試者右眼外眼角（影像左側）
  leftEyeOuter: 263, // 受試者左眼外眼角（影像右側）
  noseTip: 1,
  irisA: 468, // 兩組虹膜中心（468 與 473），依位置判斷左右
  irisB: 473,
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error(`無法載入 ${src}`));
    document.head.appendChild(s);
  });
}

/** 讀取本機資源：<script> 載入 base64 → 解碼 → 以 DecompressionStream 解壓 gzip（全部在記憶體中） */
async function assetBytes(name) {
  const store = (window.__APS_ASSETS__ = window.__APS_ASSETS__ || {});
  if (!store[name]) await loadScript(`${BASE}${name}.asset.js`);
  const b64 = store[name];
  if (!b64) throw new Error(`AI 資源缺少：${name}`);
  const bin = atob(b64);
  const gz = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) gz[i] = bin.charCodeAt(i);
  delete store[name]; // 釋放約 4 MB 的字串
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

let landmarkerPromise = null;

/** 載入並建立 FaceLandmarker（只做一次） */
export function loadFaceLandmarker(onStatus = () => {}) {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      if (typeof DecompressionStream === 'undefined' || typeof WebAssembly === 'undefined') {
        throw new Error('此瀏覽器版本過舊，無法執行 AI 自動對齊（請使用最新版 Chrome）');
      }
      onStatus('載入 AI 模組…');
      const vision = window.__APS_MP_VISION__ || (await import(`${BASE}vision_bundle.mjs`));
      onStatus('載入 AI 模型（本機檔案）…');
      const [wasm, model] = await Promise.all([assetBytes('mp-wasm'), assetBytes('mp-face-model')]);
      const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
      onStatus('初始化 AI…');
      const fileset = {
        wasmLoaderPath: window.__APS_MP_LOADER_URL__ || `${BASE}vision_wasm_internal.js`,
        wasmBinaryPath: wasmUrl,
      };
      const lm = await vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetBuffer: model, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numFaces: 3,
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
        outputFacialTransformationMatrixes: true,
      });
      return lm;
    })().catch((err) => {
      landmarkerPromise = null;
      throw err;
    });
  }
  return landmarkerPromise;
}

/** 由 4×4 轉換矩陣（column-major）估算頭部姿勢（度） */
export function poseFromMatrix(d) {
  if (!d || d.length < 16) return null;
  const r20 = d[2];
  const r21 = d[6];
  const r22 = d[10];
  const r10 = d[1];
  const r00 = d[0];
  const deg = (r) => Math.round(((r * 180) / Math.PI) * 10) / 10;
  return {
    yaw: deg(Math.asin(Math.max(-1, Math.min(1, -r20)))), // 左右轉頭
    pitch: deg(Math.atan2(r21, r22)), // 抬頭／低頭
    roll: deg(Math.atan2(r10, r00)), // 頭部傾斜
  };
}

/**
 * 偵測臉部特徵。
 * @param {HTMLCanvasElement} canvas 用來偵測的影像（可為縮小版）
 * @param {{width:number,height:number}} full 原始影像尺寸（回傳座標以此為準）
 * @returns {Promise<null|{pupilL,pupilR,nose,pose,faces:number}>} 座標為影像像素（左上角為原點）；
 *   pupilL 為影像左側的瞳孔（受試者右眼）。
 */
export async function detectFace(canvas, full = canvas, onStatus) {
  const lm = await loadFaceLandmarker(onStatus);
  onStatus && onStatus('偵測臉部特徵…');
  const res = lm.detect(canvas);
  const faces = res.faceLandmarks || [];
  if (!faces.length) return null;
  // 多張臉時取最大的一張
  let best = 0;
  let bestArea = -1;
  faces.forEach((f, i) => {
    const xs = f.map((p) => p.x);
    const ys = f.map((p) => p.y);
    const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
    if (area > bestArea) {
      bestArea = area;
      best = i;
    }
  });
  const f = faces[best];
  const px = (i) => ({ x: f[i].x * full.width, y: f[i].y * full.height });
  if (f.length < 478) throw new Error('模型未輸出虹膜特徵點');
  // 依接近哪一側外眼角，判斷虹膜屬於哪一眼（不受頭部旋轉方向影響）
  const outerR = px(LM.rightEyeOuter);
  const a = px(LM.irisA);
  const b = px(LM.irisB);
  const d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const [pupilL, pupilR] = d(a, outerR) <= d(b, outerR) ? [a, b] : [b, a];
  const matrix = res.facialTransformationMatrixes?.[best]?.data;
  // 依部位對齊用的特徵點（編號 → 影像像素座標）
  const points = Object.fromEntries(ALL_IDS.map((id) => [id, px(id)]));
  return { pupilL, pupilR, nose: px(LM.noseTip), points, pose: poseFromMatrix(matrix), faces: faces.length };
}
