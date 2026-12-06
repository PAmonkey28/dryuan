/**
 * autoAlignPanel.js — 「AI 自動對齊」：依部位選擇特徵點、執行對齊、顯示殘差報告
 *
 * 流程：偵測兩張照片的臉部特徵（MediaPipe，本機）→ computeLandmarkAlign() 以選定的特徵點組別
 * 做最小平方相似變換 → 一次寫入狀態（因此一次「復原」就能回到對齊前）。
 * 偵測結果依照片 ID 暫存：更換部位或組別後重新對齊不需要重新偵測。
 */
import { computeLandmarkAlign, GROUP_KEYS, GROUPS, MANUAL_ONLY, PRESET_KEYS, PRESETS } from '../core/landmarkAlign.js';
import { detectFace } from '../ai/faceLandmarker.js';

const LABEL = { before: '術前', after: '術後' };

export function attachAutoAlign({ store, getImage, getPreviewImage, getLayout, requestRender, toast }) {
  const btn = document.getElementById('btn-auto-align');
  const levelBox = document.getElementById('ai-level');
  const showBox = document.getElementById('ai-show');
  const report = document.getElementById('ai-report');
  const presetBox = document.getElementById('ai-presets');
  const groupBox = document.getElementById('ai-groups');
  const presetNote = document.getElementById('ai-preset-note');
  const detections = new Map(); // imageId → 特徵點（null 表示偵測不到臉）
  let busy = false;
  let preset = 'general';
  let groups = new Set(PRESETS.general.groups);
  let lastUsed = null; // 上次對齊實際使用的組別（畫偵測點用）

  /* ---------- 部位與特徵點組別 ---------- */
  function el(tag, props = {}, text) {
    const e = document.createElement(tag);
    Object.assign(e, props);
    if (text != null) e.textContent = text;
    return e;
  }
  for (const key of PRESET_KEYS) {
    const b = el('button', { type: 'button' }, PRESETS[key].label);
    b.dataset.preset = key;
    b.addEventListener('click', () => setPreset(key));
    presetBox.appendChild(b);
  }
  for (const [key, text] of [['vertex', '頭頂'], ['body', '身體']]) {
    const b = el('button', { type: 'button' }, text);
    b.dataset.preset = key;
    b.addEventListener('click', () => setPreset(key));
    presetBox.appendChild(b);
  }
  for (const g of GROUP_KEYS) {
    const label = el('label', { className: 'check', title: GROUPS[g].note });
    const cb = el('input', { type: 'checkbox' });
    cb.dataset.group = g;
    cb.addEventListener('change', () => {
      if (cb.checked) groups.add(g);
      else groups.delete(g);
      syncControls();
    });
    label.append(cb, ` ${GROUPS[g].label}`);
    groupBox.appendChild(label);
  }
  function setPreset(key) {
    preset = key;
    if (PRESETS[key]) groups = new Set(PRESETS[key].groups);
    syncControls();
  }
  function syncControls() {
    const manual = !PRESETS[preset];
    presetBox.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === preset)));
    groupBox.querySelectorAll('input').forEach((cb) => {
      cb.checked = groups.has(cb.dataset.group);
    });
    presetNote.textContent = manual ? MANUAL_ONLY[preset] : PRESETS[preset].note;
    document.getElementById('ai-face-controls').hidden = manual;
    document.getElementById('ai-manual').hidden = !manual;
    btn.disabled = busy || groups.size === 0;
  }

  function setStatus(text) {
    btn.textContent = text;
  }

  /** 以安全的方式（textContent）組出報告 */
  function showReport(lines, warnings = [], error = false, residuals = null) {
    report.textContent = '';
    report.classList.toggle('error', error);
    for (const line of lines) report.appendChild(el('div', {}, line));
    if (residuals) {
      report.appendChild(el('div', { className: 'res-title' }, '各部位對齊偏差（占瞳孔距離的比例，越小越好）'));
      const table = el('div', { className: 'res-table' });
      for (const g of GROUP_KEYS) {
        const r = residuals[g];
        if (!r) continue;
        const row = el('div', { className: `res-row${r.used ? '' : ' unused'}` });
        row.dataset.group = g;
        row.append(el('span', {}, `${GROUPS[g].label}${r.used ? '' : '（未使用）'}`));
        const bar = el('span', { className: 'res-bar' });
        const fill = el('i');
        fill.style.width = `${Math.min(100, (r.rms / 0.1) * 100)}%`;
        if (r.rms > 0.035) fill.className = 'high';
        bar.appendChild(fill);
        row.append(bar, el('span', { className: 'res-num' }, `${(r.rms * 100).toFixed(1)}%`));
        table.appendChild(row);
      }
      report.appendChild(table);
      report.appendChild(el('div', { className: 'fine' }, '未使用的部位偏差大是正常的：可能是表情不同，或正是治療改變的部位。'));
    }
    if (warnings.length) {
      const ul = el('ul');
      for (const w of warnings) ul.appendChild(el('li', { className: 'warn' }, w));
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
    if (!PRESETS[preset]) return null;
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
          '臉部自動對齊適用於正面或斜面的臉部照片。頭頂、身體照片請選擇上方的「頭頂」或「身體」，改用手動標記點對齊。',
        ], [], true);
        requestRender();
        return null;
      }
      const s = store.state; // 偵測期間使用者可能有操作，使用最新狀態
      const used = [...groups];
      const r = computeLandmarkAlign({
        state: s,
        layout: getLayout(),
        images: { before: getImage(s.photos.before.imageId), after: getImage(s.photos.after.imageId) },
        faces,
        groups: used,
        level: levelBox.checked,
      });
      lastUsed = used;
      store.set({
        ...s,
        photos: { before: { ...s.photos.before, ...r.before }, after: { ...s.photos.after, ...r.after } },
      });
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      const multi = ['before', 'after'].filter((k) => faces[k].faces > 1);
      const warnings = [...r.report.warnings];
      if (multi.length) warnings.push(`${multi.map((k) => LABEL[k]).join('、')}照片中有多張臉，已使用最大的一張。`);
      showReport([
        `已完成自動對齊（${PRESETS[preset].label}，${r.report.pointCount} 個特徵點，${sec} 秒）。`,
        `術前旋轉 ${r.report.rotationBefore.toFixed(2)}°；術後旋轉 ${r.report.rotationAfter.toFixed(2)}°、縮放 ${(r.report.zoomAfter * 100).toFixed(1)}%。`,
        'AI 只提供初始對齊：請用參考線或按住空白鍵確認，必要時微調。按「復原」可回到對齊前。',
      ], warnings, false, r.report.groupResiduals);
      toast(warnings.length ? '已自動對齊（有需要注意的項目）' : '已自動對齊');
      return r;
    } catch (err) {
      console.error(err);
      showReport([`自動對齊失敗：${err.message || err}`], [], true);
      return null;
    } finally {
      busy = false;
      setStatus('自動對齊');
      syncControls();
    }
  }

  btn.addEventListener('click', run);
  showBox.addEventListener('change', requestRender);
  syncControls();

  return {
    run,
    detections,
    setPreset,
    setGroups(list) {
      groups = new Set(list);
      syncControls();
    },
    get preset() {
      return preset;
    },
    get groups() {
      return [...groups];
    },
    /** 預覽要畫的偵測點（目前照片若已偵測過）：瞳孔連線、鼻尖，以及上次對齊使用的特徵點 */
    markers(state) {
      if (!showBox.checked) return null;
      const ids = lastUsed ? [...new Set(lastUsed.flatMap((g) => GROUPS[g].ids))] : [];
      const get = (k) => {
        const f = detections.get(state.photos[k].imageId);
        return f ? { ...f, dots: ids.map((id) => f.points[id]).filter(Boolean) } : null;
      };
      const m = { before: get('before'), after: get('after') };
      return m.before || m.after ? m : null;
    },
  };
}
