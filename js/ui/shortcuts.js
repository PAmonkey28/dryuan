/**
 * shortcuts.js — 鍵盤快捷鍵（Mac 與 Windows 診所電腦共用）
 *
 * 重點：
 *  - Mac 用 ⌘、Windows 用 Ctrl，兩者都接受；說明文字依平台顯示。
 *  - 字母鍵以 e.code（實體按鍵位置）判斷，所以開著「注音輸入法」時也能使用。
 *  - 在輸入框打字時不攔截（避免干擾輸入療程名稱等）。
 *  - 同一份清單同時用來處理按鍵與產生「快捷鍵說明」視窗，不會說明與實際不一致。
 */

export const IS_MAC = /Mac|iPhone|iPad|iPod/i.test(
  (typeof navigator !== 'undefined' && (navigator.userAgentData?.platform || navigator.platform || navigator.userAgent)) || '',
);
export const MOD = IS_MAC ? '⌘' : 'Ctrl';
export const SHIFT = IS_MAC ? '⇧' : 'Shift';
export const ALT = IS_MAC ? '⌥' : 'Alt';

/** 快捷鍵清單：keys 為顯示用，match 判斷按鍵，run 執行動作 */
export function shortcutList(a) {
  return [
    {
      group: '檔案與編輯',
      items: [
        { keys: [MOD, 'O'], label: '開啟照片（目前調整的那張）', mod: true, match: (e) => e.code === 'KeyO', run: a.openPhoto },
        { keys: [MOD, 'S'], label: '儲存專案', mod: true, match: (e) => e.code === 'KeyS' && !e.shiftKey, run: a.saveProject },
        { keys: [MOD, 'E'], label: '輸出圖片', mod: true, match: (e) => e.code === 'KeyE', run: a.exportImage },
        { keys: [MOD, 'C'], label: '複製輸出圖片（未選取文字時）', mod: true, match: (e) => e.code === 'KeyC' && !e.shiftKey && a.canCopyNow(), run: a.copyImage },
        { keys: [MOD, 'Z'], label: '復原', mod: true, match: (e) => e.code === 'KeyZ' && !e.shiftKey, run: a.undo },
        { keys: IS_MAC ? [SHIFT, MOD, 'Z'] : ['Ctrl', 'Y'], label: '重做', mod: true, match: (e) => (e.code === 'KeyZ' && e.shiftKey) || e.code === 'KeyY', run: a.redo },
      ],
    },
    {
      group: '比較',
      items: [
        { keys: ['空白鍵（按住）'], label: '暫時切換顯示術前／術後', match: (e) => e.code === 'Space', run: a.compareStart, hold: true },
        { keys: ['1'], label: '左右並排', match: (e) => e.code === 'Digit1' || e.code === 'Numpad1', run: () => a.setMode('side') },
        { keys: ['2'], label: '上下排列', match: (e) => e.code === 'Digit2' || e.code === 'Numpad2', run: () => a.setMode('stack') },
        { keys: ['3'], label: '滑動比較', match: (e) => e.code === 'Digit3' || e.code === 'Numpad3', run: () => a.setMode('slider') },
        { keys: ['4'], label: '半透明疊合', match: (e) => e.code === 'Digit4' || e.code === 'Numpad4', run: () => a.setMode('overlay') },
      ],
    },
    {
      group: '選擇照片',
      items: [
        { keys: ['B'], label: '調整術前（Before）', match: (e) => e.code === 'KeyB', run: () => a.setActive('before') },
        { keys: ['A'], label: '調整術後（After）', match: (e) => e.code === 'KeyA', run: () => a.setActive('after') },
        { keys: ['Tab'], label: '術前／術後切換', match: (e) => e.code === 'Tab' && a.canUseTab(e), run: a.toggleActive },
      ],
    },
    {
      group: '調整（目前照片）',
      items: [
        { keys: ['← ↑ → ↓'], label: '微調位置（長邊 0.2%）', match: (e) => /^Arrow/.test(e.code) && !e.shiftKey, run: (e) => a.nudge(e.code, 1) },
        { keys: [SHIFT, '← ↑ → ↓'], label: '較大幅度移動（2%）', match: (e) => /^Arrow/.test(e.code) && e.shiftKey, run: (e) => a.nudge(e.code, 10) },
        { keys: ['+', '−'], label: '放大／縮小 5%', match: (e) => /^(Equal|Minus|NumpadAdd|NumpadSubtract)$/.test(e.code) && !e.shiftKey, run: (e) => a.zoomBy(/Equal|Add/.test(e.code) ? 0.05 : -0.05) },
        { keys: [SHIFT, '+ −'], label: '放大／縮小 1%', match: (e) => /^(Equal|Minus)$/.test(e.code) && e.shiftKey, run: (e) => a.zoomBy(/Equal/.test(e.code) ? 0.01 : -0.01) },
        { keys: ['[', ']'], label: '旋轉 −0.1° ／ +0.1°', match: (e) => /^Bracket(Left|Right)$/.test(e.code) && !e.shiftKey, run: (e) => a.rotate(e.code === 'BracketLeft' ? -0.1 : 0.1) },
        { keys: [SHIFT, '[ ]'], label: '旋轉 −1° ／ +1°', match: (e) => /^Bracket(Left|Right)$/.test(e.code) && e.shiftKey, run: (e) => a.rotate(e.code === 'BracketLeft' ? -1 : 1) },
        { keys: [SHIFT, '拖曳'], label: '慢速精細移動', info: true },
        { keys: ['滾輪'], label: '縮放（滑鼠）／移動（觸控板）', info: true },
      ],
    },
    {
      group: '輔助',
      items: [
        { keys: ['S'], label: '同步縮放及移動 開／關', match: (e) => e.code === 'KeyS', run: a.toggleSync },
        { keys: ['G'], label: '九宮格 開／關', match: (e) => e.code === 'KeyG', run: a.toggleGrid },
        { keys: ['C'], label: '中心線 開／關', match: (e) => e.code === 'KeyC', run: a.toggleCenter },
        { keys: ['?'], label: '顯示此說明', match: (e) => e.code === 'Slash' && e.shiftKey, run: a.showHelp },
      ],
    },
  ];
}

/** 正在輸入文字時不攔截快捷鍵 */
export function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select' || t.isContentEditable) return true;
  return tag === 'input' && !['range', 'checkbox', 'radio', 'button', 'color'].includes(t.type);
}

/** 依清單產生說明內容（使用 textContent，不拼接 HTML） */
export function renderShortcutHelp(container, list) {
  container.textContent = '';
  for (const g of list) {
    const box = document.createElement('div');
    box.className = 'keys-group';
    const h = document.createElement('h3');
    h.textContent = g.group;
    box.appendChild(h);
    for (const it of g.items) {
      const row = document.createElement('div');
      row.className = 'key-row';
      const label = document.createElement('span');
      label.textContent = it.label;
      const keys = document.createElement('span');
      it.keys.forEach((k, i) => {
        if (i) keys.append(' ');
        const kbd = document.createElement('kbd');
        kbd.textContent = k;
        keys.appendChild(kbd);
      });
      row.append(label, keys);
      box.appendChild(row);
    }
    container.appendChild(box);
  }
}

/** 綁定鍵盤事件 */
export function attachShortcuts(actions, target = window) {
  const list = shortcutList(actions);
  const items = list.flatMap((g) => g.items).filter((it) => it.match);

  target.addEventListener('keydown', (e) => {
    if (e.isComposing) return; // 注音輸入選字中
    const mod = e.metaKey || e.ctrlKey;
    const typing = isTypingTarget(e.target);
    if (document.querySelector('dialog[open]') && !mod) return; // 對話框開啟時只保留 ⌘/Ctrl 組合
    for (const it of items) {
      if (!!it.mod !== mod || e.altKey) continue;
      // 打字時只允許開檔與輸出（不攔截復原，讓輸入框自己復原文字）
      if (typing && !(it.mod && /KeyO|KeyE|KeyS/.test(e.code))) continue;
      if (!it.match(e)) continue;
      if (it.hold && e.repeat) {
        e.preventDefault();
        return;
      }
      if (it.hold && document.activeElement && document.activeElement !== document.body) {
        document.activeElement.blur(); // 避免空白鍵同時「按下」目前聚焦的按鈕
      }
      e.preventDefault();
      it.run(e);
      return;
    }
  });
  target.addEventListener('keyup', (e) => {
    if (e.code === 'Space') {
      if (!isTypingTarget(e.target)) e.preventDefault();
      actions.compareEnd();
    }
  });
  target.addEventListener('blur', () => actions.compareEnd());
  return list;
}
