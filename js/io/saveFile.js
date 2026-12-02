/**
 * saveFile.js — 儲存檔案到使用者指定的位置
 *
 * Chrome／Edge：使用「另存新檔」視窗（File System Access API），可選資料夾與檔名。
 * Safari／Firefox 或不支援時：改為一般下載（存到「下載」資料夾）。
 *
 * 注意：瀏覽器要求「另存新檔」視窗必須在使用者點擊後立即開啟，
 * 所以先開視窗取得存檔位置，再產生檔案內容（產生照片資料可能需要數秒）。
 */
import { downloadBlob } from './exporter.js';

export function canPickSaveLocation() {
  return typeof window.showSaveFilePicker === 'function';
}

/**
 * @param {object} o
 * @param {string} o.suggestedName 預設檔名
 * @param {string} o.description   檔案類型說明（顯示於視窗）
 * @param {string} o.mime
 * @param {string[]} o.extensions  例如 ['.apsproj']
 * @param {() => Promise<Blob>} o.produce 產生檔案內容
 * @returns {Promise<{result:'saved'|'downloaded'|'cancelled', name:string, blob?:Blob}>}
 */
export async function saveFile({ suggestedName, description, mime, extensions, produce }) {
  if (canPickSaveLocation()) {
    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName,
        types: [{ description, accept: { [mime]: extensions } }],
      });
    } catch (err) {
      if (err && err.name === 'AbortError') return { result: 'cancelled', name: suggestedName };
      handle = null; // 例如在受限的框架中無法使用：改用下載
    }
    if (handle) {
      const blob = await produce();
      const w = await handle.createWritable();
      await w.write(blob);
      await w.close();
      return { result: 'saved', name: handle.name || suggestedName, blob };
    }
  }
  const blob = await produce();
  downloadBlob(blob, suggestedName);
  return { result: 'downloaded', name: suggestedName, blob };
}
