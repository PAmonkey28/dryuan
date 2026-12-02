/**
 * projectFile.js — 專案檔的建立與開啟（瀏覽器端）
 *
 * 照片以「匯入時的原始檔案」保存（未重新壓縮，畫質不變）；
 * 程式產生的示範圖片沒有原始檔，改存 PNG。所有處理都在本機記憶體完成。
 */
import { buildProject, EMBED_MIME, parseProject, ProjectError } from '../core/project.js';
import { canvasToBlob } from './exporter.js';

/** Blob → base64（用 FileReader，不經網路） */
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function base64ToBlob(b64, mime) {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type: mime });
}

function mimeOf(blob, name) {
  if (EMBED_MIME.includes(blob.type)) return blob.type;
  const ext = (name.split('.').pop() || '').toLowerCase();
  return { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' }[ext] || null;
}

async function imageEntry(img, embed) {
  if (!img) return null;
  const entry = { name: img.name || 'image', width: img.width, height: img.height };
  if (!embed) return entry;
  let blob = img.source || null;
  let mime = blob ? mimeOf(blob, entry.name) : null;
  if (!blob || !mime) {
    blob = await canvasToBlob(img.canvas, 'image/png');
    mime = 'image/png';
  }
  return { ...entry, mime, data: await blobToBase64(blob) };
}

/**
 * 建立專案檔 Blob。
 * Logo 是診所資料、不含病人影像，因此一律保存；術前術後照片依 includePhotos 決定。
 */
export async function createProjectBlob({ state, getImage, includePhotos }) {
  const images = {
    before: await imageEntry(getImage(state.photos.before.imageId), includePhotos),
    after: await imageEntry(getImage(state.photos.after.imageId), includePhotos),
    logo: await imageEntry(getImage(state.logo.imageId), true),
  };
  const json = JSON.stringify(buildProject(state, images, { includePhotos }));
  return new Blob([json], { type: 'application/json' });
}

/**
 * 開啟專案檔：解析 → 逐張解碼照片。
 * @returns {Promise<{state, loaded:{before,after,logo}, pending:{before,after}, warnings:string[], savedAt}>}
 *   loaded：已解碼的影像（交給 registerImage）；pending：專案未含照片、需要重新匯入的照片資訊
 */
export async function readProjectFile(file, loadImageFile) {
  let text;
  try {
    text = await file.text();
  } catch {
    throw new ProjectError('無法讀取專案檔');
  }
  const p = parseProject(text);
  const loaded = { before: null, after: null, logo: null };
  const pending = { before: null, after: null };
  for (const slot of ['before', 'after', 'logo']) {
    const e = p.images[slot];
    if (!e) continue;
    if (e.data) {
      try {
        const f = new File([base64ToBlob(e.data, e.mime)], e.name, { type: e.mime });
        loaded[slot] = await loadImageFile(f, slot === 'logo' ? { maxEdge: 1200 } : undefined);
      } catch {
        p.warnings.push(`「${e.name}」無法解碼，已略過`);
      }
    }
    if (!loaded[slot] && slot !== 'logo') pending[slot] = { name: e.name, width: e.width, height: e.height };
  }
  return { state: p.state, loaded, pending, warnings: p.warnings, savedAt: p.savedAt };
}
