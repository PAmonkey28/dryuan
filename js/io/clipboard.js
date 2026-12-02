/**
 * clipboard.js — 把輸出圖片複製到剪貼簿（可直接貼到 PowerPoint、Keynote、LINE、Word）
 *
 * 瀏覽器剪貼簿只普遍支援 PNG，因此一律以 PNG 複製。
 * Safari 要求在點擊的當下建立 ClipboardItem，所以傳入的是「之後才完成的 Promise」，
 * 讓圖片可以在建立剪貼簿項目後才產生（Chrome 也支援這種寫法）。
 */

export function canCopyImage() {
  return !!(window.isSecureContext && navigator.clipboard && navigator.clipboard.write && window.ClipboardItem);
}

/** @param {Promise<Blob>|Blob} pngBlob */
export async function copyImageToClipboard(pngBlob) {
  if (!canCopyImage()) {
    throw new Error('此瀏覽器或連線方式不支援複製圖片（需要 https 或本機開啟）。請在輸出預覽圖上按右鍵 →「複製圖片」。');
  }
  const promise = Promise.resolve(pngBlob).then((b) => (b.type === 'image/png' ? b : new Blob([b], { type: 'image/png' })));
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': promise })]);
}
