/**
 * project.js — 專案檔格式（純函式，不依賴 DOM，可單元測試）
 *
 * 專案檔（.apsproj）是 JSON 文字檔，內容：
 *   app / format / savedAt     檔案識別與版本
 *   state                      版面、對齊、文字等設定（不含照片 ID）
 *   images.before/after/logo   照片資訊；選擇「包含照片」時另含原始檔案（base64）
 *
 * ★ 開啟的專案檔視為「不可信的輸入」：每個欄位都重新檢查型別與範圍，
 *   未知欄位一律忽略，避免損壞或惡意檔案造成錯誤。
 */
import { clamp, MAX_ZOOM, MIN_ZOOM, normalizeAngle, normalizeCrop } from './geometry.js';
import { ASPECTS, MODES } from './layout.js';
import { createInitialState, TRANSIENT_KEYS } from './state.js';

export const PROJECT_APP = 'aesthetic-photo-studio';
export const PROJECT_FORMAT = 1;
export const PROJECT_EXT = '.apsproj';
export const PROJECT_MAX_BYTES = 400 * 1024 * 1024;
export const EMBED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const SLOTS = ['before', 'after', 'logo'];

export class ProjectError extends Error {}

const num = (v, fallback, min, max) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback);
const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
const oneOf = (v, list, fallback) => (list.includes(v) ? v : fallback);
// 移除控制字元並限制長度
const str = (v, fallback, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : fallback);

/** 依預設值逐欄檢查，回傳安全的 state（照片 ID 一律為 null，由開啟流程重新指定） */
export function sanitizeState(raw) {
  const d = createInitialState();
  const r = raw && typeof raw === 'object' ? raw : {};
  const s = d;
  s.mode = oneOf(r.mode, Object.keys(MODES), d.mode);
  s.aspect = oneOf(r.aspect, Object.keys(ASPECTS), d.aspect);
  s.fit = oneOf(r.fit, ['contain', 'cover'], d.fit);
  s.sync = bool(r.sync, d.sync);
  for (const k of ['before', 'after']) {
    const p = (r.photos && r.photos[k]) || {};
    s.photos[k] = {
      imageId: null,
      zoom: num(p.zoom, 1, MIN_ZOOM, MAX_ZOOM),
      panX: num(p.panX, 0, -1e6, 1e6),
      panY: num(p.panY, 0, -1e6, 1e6),
      rotation: normalizeAngle(num(p.rotation, 0, -360, 360)),
      crop: normalizeCrop(p.crop && typeof p.crop === 'object' ? p.crop : {}),
    };
  }
  s.slider = { pos: num(r.slider?.pos, 0.5, 0, 1) };
  s.overlay = { opacity: num(r.overlay?.opacity, 0.5, 0, 1) };
  const g = r.guides || {};
  s.guides = {
    grid: bool(g.grid, false),
    center: bool(g.center, false),
    export: bool(g.export, false),
    lines: (Array.isArray(g.lines) ? g.lines : [])
      .filter((l) => l && (l.type === 'h' || l.type === 'v'))
      .slice(0, 50)
      .map((l, i) => ({ id: `p${i}`, type: l.type, pos: num(l.pos, 0.5, 0, 1) })),
  };
  const t = r.text || {};
  const date = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  s.text = {
    show: bool(t.show, d.text.show),
    beforeLabel: str(t.beforeLabel, d.text.beforeLabel, 30),
    afterLabel: str(t.afterLabel, d.text.afterLabel, 30),
    beforeDate: date(t.beforeDate),
    afterDate: date(t.afterDate),
    procedure: str(t.procedure, '', 60),
    followUp: str(t.followUp, '', 40),
  };
  s.style = {
    bg: typeof r.style?.bg === 'string' && /^#[0-9a-f]{6}$/i.test(r.style.bg) ? r.style.bg : d.style.bg,
    gap: num(r.style?.gap, d.style.gap, 0, 0.08),
  };
  const v = r.view || {};
  s.view = {
    gray: bool(v.gray, false),
    brightness: Math.round(num(v.brightness, 0, -100, 100)),
    contrast: Math.round(num(v.contrast, 0, -100, 100)),
    export: bool(v.export, false),
  };
  const hr = (r.hair && r.hair.roi) || {};
  const rw = num(hr.w, d.hair.roi.w, 0.05, 1);
  const rh = num(hr.h, d.hair.roi.h, 0.05, 1);
  s.hair = {
    roi: { x: num(hr.x, d.hair.roi.x, 0, 1 - rw), y: num(hr.y, d.hair.roi.y, 0, 1 - rh), w: rw, h: rh, shape: oneOf(hr.shape, ['ellipse', 'rect'], 'ellipse') },
    showRoi: bool(r.hair?.showRoi, false),
    showMask: bool(r.hair?.showMask, true),
    exportMask: bool(r.hair?.exportMask, false),
  };
  s.logo = {
    imageId: null,
    position: oneOf(r.logo?.position, ['tl', 'tr', 'bl', 'br'], d.logo.position),
    size: num(r.logo?.size, d.logo.size, 0.05, 0.45),
  };
  return s;
}

/** 存檔用的 state：移除介面暫存欄位與照片 ID */
export function serializableState(state) {
  const s = JSON.parse(JSON.stringify(state));
  for (const k of TRANSIENT_KEYS) delete s[k];
  s.photos.before.imageId = null;
  s.photos.after.imageId = null;
  s.logo.imageId = null;
  return s;
}

/** 檔名只含日期時間，不放病人資訊 */
export function projectFilename(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `APS_project_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}${PROJECT_EXT}`;
}

/**
 * 組出專案物件。
 * @param {object} state
 * @param {object} images  { before|after|logo: {name,width,height,mime?,data?} | null }
 */
export function buildProject(state, images, { includePhotos, savedAt = new Date().toISOString() } = {}) {
  return {
    app: PROJECT_APP,
    format: PROJECT_FORMAT,
    savedAt,
    includesPhotos: !!includePhotos,
    state: serializableState(state),
    images,
  };
}

function sanitizeImage(e, slot, warnings) {
  if (!e || typeof e !== 'object') return null;
  const info = {
    name: str(e.name, slot, 200) || slot,
    width: Math.round(num(e.width, 0, 0, 100000)),
    height: Math.round(num(e.height, 0, 0, 100000)),
    mime: null,
    data: null,
  };
  if (typeof e.data === 'string' && e.data.length) {
    if (!EMBED_MIME.includes(e.mime)) warnings.push(`「${info.name}」的影像格式不支援，已略過`);
    else if (!/^[A-Za-z0-9+/]+={0,2}$/.test(e.data.slice(0, 1000)) || e.data.length % 4 !== 0) warnings.push(`「${info.name}」的影像資料損壞，已略過`);
    else {
      info.mime = e.mime;
      info.data = e.data;
    }
  }
  return info;
}

/** 解析專案檔文字；格式錯誤時拋出 ProjectError（訊息為中文，可直接顯示） */
export function parseProject(text) {
  if (typeof text !== 'string' || !text.length) throw new ProjectError('專案檔是空的');
  if (text.length > PROJECT_MAX_BYTES) throw new ProjectError('專案檔太大，無法開啟');
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new ProjectError('這不是有效的專案檔（內容無法解析）');
  }
  if (!obj || typeof obj !== 'object' || obj.app !== PROJECT_APP) throw new ProjectError('這不是 Aesthetic Photo Studio 的專案檔');
  if (typeof obj.format !== 'number' || obj.format > PROJECT_FORMAT) {
    throw new ProjectError('此專案檔由較新版本建立，請更新 App 後再開啟');
  }
  const warnings = [];
  const images = {};
  for (const slot of SLOTS) images[slot] = sanitizeImage(obj.images && obj.images[slot], slot, warnings);
  return {
    state: sanitizeState(obj.state),
    images,
    savedAt: typeof obj.savedAt === 'string' ? obj.savedAt.slice(0, 40) : '',
    warnings,
  };
}
