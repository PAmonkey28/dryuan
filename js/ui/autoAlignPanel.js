/**
 * autoAlignPanel.js — 「AI 自動對齊」按鈕與結果顯示
 *
 * 流程：偵測兩張照片的臉部特徵（MediaPipe，本機）→ computeAutoAlign() 計算 → 一次寫入狀態
 * （因此一次「復原」就能回到對齊前）。偵測結果依照片 ID 暫存，同一張照片不重複偵測。
 */
import { computeAutoAlign } from '../core/autoAlign.js';
import { detectFace } from '../ai/faceLandmarker.js';

const LABEL = { before: '術前', after: '術後' };

export function attachAutoAlign({ store, getImage, getPreviewImage, getLayout, requestRender, toast }) {
  const btn = document.getElementById('btn-auto-align');
  const levelBox = document.getElementById('ai-level');
  const showBox = document.getElementById('ai-show');
  const report = document.getElementById('ai-report');
  const detections = new Map(); // imageId → 特徵點（null 表示偵測不到臉）
  let busy = false;

  function setStatus(text) {
    btn.textContent = text;
  }

  /** 以安全的方式（textContent）組出報告 */
  function showReport(lines, warnings = [], error = false) {
    report.textContent = '';
    report.classList.toggle('error', error);
    for (const line of lines) {
      const p = document.createElement('div');
      p.textContent = line;
      report.appendChild(p);
    }
    if (warnings.length) {
      const ul = document.createElement('ul');
      for (const w of warnings) {
        const li = document.createElement('li');
        li.className = 'warn';
        li.textContent = w;
        ul.appendChild(li);
      }
      report.appendChild(ul);
    }
    report.hidden = false;
  }

  async function detect(key) {
    const id = store.state.photos[key].imageId;
    if (detections.has(id)) return detections.get(id);
    const full = getImage(id);
    const src = getPreviewImage(id) || full; // 長邊 ≤ 2048 的版本，偵測更快；座標換算回原尺寸
    const face = await detectFace(src.canvas, full, (t) => setStatus(`${t}（${LABEL[key]}）`));
    detections.set(id, face);
    return face;
  }

  async function run() {
    if (busy) return null;
    const s0 = store.state;
    const missing = ['before', 'after'].filter((k) => !getImage(s0.photos[k].imageId));
    if (missing.length) {
      showReport([`請先匯入${missing.map((k) => LABEL[k]).join('與')}照片。`], [], true);
      return null;
    }
    busy = true;
    btn.disabled = true;
    const t0 = performance.now();
    try {
      const faces = { before: await detect('before'), after: await detect('after') };
      const noFace = ['before', 'after'].filter((k) => !faces[k]);
      if (noFace.length) {
        showReport([
          `${noFace.map((k) => LABEL[k]).join('、')}照片中偵測不到臉部。`,
          '自動對齊適用於正面或斜面的臉部照片；身體部位（例如抽脂）或頭頂（植髮）照片請使用手動對齊。',
        ], [], true);
        requestRender();
        return null;
      }
      const s = store.state; // 偵測期間使用者可能有操作，使用最新狀態
      const r = computeAutoAlign({
        state: s,
        layout: getLayout(),
        images: { before: getImage(s.photos.before.imageId), after: getImage(s.photos.after.imageId) },
        faces,
        level: levelBox.checked,
      });
      store.set({
        ...s,
        photos: { before: { ...s.photos.before, ...r.before }, after: { ...s.photos.after, ...r.after } },
      });
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      const multi = ['before', 'after'].filter((k) => faces[k].faces > 1);
      const warnings = [...r.report.warnings];
      if (multi.length) warnings.push(`${multi.map((k) => LABEL[k]).join('、')}照片中有多張臉，已使用最大的一張。`);
      showReport([
        `已完成自動對齊（${sec} 秒）。`,
        `術前旋轉 ${r.report.rotationBefore.toFixed(2)}°；術後旋轉 ${r.report.rotationAfter.toFixed(2)}°、縮放 ${(r.report.zoomAfter * 100).toFixed(1)}%。`,
        `瞳孔距離比 ${r.report.ipdRatio.toFixed(3)}，眼鼻距離比 ${r.report.eyeNoseRatio.toFixed(3)}。`,
        'AI 只提供初始對齊：請用參考線或按住空白鍵確認，必要時微調。按「復原」可回到對齊前。',
      ], warnings);
      toast(warnings.length ? '已自動對齊（有需要注意的項目）' : '已自動對齊');
      return r;
    } catch (err) {
      console.error(err);
      showReport([`自動對齊失敗：${err.message || err}`], [], true);
      return null;
    } finally {
      busy = false;
      btn.disabled = false;
      setStatus('自動對齊');
    }
  }

  btn.addEventListener('click', run);
  showBox.addEventListener('change', requestRender);

  return {
    run,
    detections,
    /** 預覽要畫的偵測點（目前照片若已偵測過） */
    markers(state) {
      if (!showBox.checked) return null;
      const get = (k) => detections.get(state.photos[k].imageId) || null;
      const m = { before: get('before'), after: get('after') };
      return m.before || m.after ? m : null;
    },
  };
}
