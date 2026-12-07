import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProject, parseProject, projectFilename, ProjectError, sanitizeState, serializableState, PROJECT_APP,
} from '../../js/core/project.js';
import { createInitialState, setImage, setPath, setRotation, setZoom } from '../../js/core/state.js';

function edited() {
  let s = createInitialState();
  s = setImage(s, 'before', 'img1');
  s = setImage(s, 'after', 'img2');
  s = setZoom(s, 'after', 1.6);
  s = setRotation(s, 'after', -3.25);
  s = setPath(s, 'mode', 'overlay');
  s = setPath(s, 'aspect', '16:9');
  s = setPath(s, 'text.procedure', '下眼瞼整形');
  s = setPath(s, 'text.beforeDate', '2026-01-15');
  s = setPath(s, 'guides.lines', [{ id: 'x', type: 'h', pos: 0.42 }]);
  return { ...s, active: 'after' };
}

test('存檔再讀回：所有設定相同，照片 ID 與介面暫存欄位不寫入檔案', () => {
  const s = edited();
  const text = JSON.stringify(buildProject(s, { before: null, after: null, logo: null }, { includePhotos: false }));
  assert.ok(!text.includes('img1') && !text.includes('"active"'));
  const p = parseProject(text);
  const expected = serializableState(s);
  expected.guides.lines = [{ id: 'p0', type: 'h', pos: 0.42 }];
  assert.deepEqual(p.state, { ...expected, active: 'before' });
  assert.deepEqual(p.warnings, []);
});

test('不是專案檔、JSON 損壞、較新版本：清楚的中文錯誤', () => {
  assert.throws(() => parseProject('not json'), (e) => e instanceof ProjectError && /無法解析/.test(e.message));
  assert.throws(() => parseProject('{"app":"other"}'), /不是 Aesthetic Photo Studio/);
  assert.throws(() => parseProject(JSON.stringify({ app: PROJECT_APP, format: 99 })), /較新版本/);
  assert.throws(() => parseProject(''), /空的/);
});

test('惡意或損壞的設定值會被修正為安全範圍', () => {
  const s = sanitizeState({
    mode: '<script>', aspect: '7:1', fit: 'stretch', sync: 'yes',
    photos: { before: { zoom: 'abc', panX: Infinity, rotation: 720, crop: { l: 5, r: -1 } }, after: { zoom: 1e9, imageId: 'evil' } },
    slider: { pos: 3 }, overlay: { opacity: -1 },
    guides: { lines: [...Array(100)].map(() => ({ type: 'h', pos: 9 })).concat([{ type: 'x' }]) },
    text: { procedure: 'a'.repeat(500), beforeLabel: 'B\u0000\u0007efore', beforeDate: '2026/1/1', show: 1 },
    style: { bg: 'red; background:url(x)', gap: 1 },
    logo: { position: 'center', size: 99, imageId: 'evil' },
    __proto__: { polluted: true },
  });
  assert.equal(s.mode, 'side');
  assert.equal(s.aspect, '3:2');
  assert.equal(s.fit, 'contain');
  assert.equal(s.sync, false);
  assert.equal(s.photos.before.zoom, 1);
  assert.equal(s.photos.before.panX, 0);
  assert.equal(s.photos.before.rotation, 0);
  assert.ok(s.photos.before.crop.l + s.photos.before.crop.r <= 0.95);
  assert.equal(s.photos.after.zoom, 20);
  assert.equal(s.photos.after.imageId, null);
  assert.equal(s.slider.pos, 1);
  assert.equal(s.overlay.opacity, 0);
  assert.equal(s.guides.lines.length, 50);
  assert.equal(s.guides.lines[0].pos, 1);
  assert.equal(s.text.procedure.length, 60);
  assert.equal(s.text.beforeLabel, 'Before');
  assert.equal(s.text.beforeDate, '');
  assert.equal(s.text.show, true);
  assert.equal(s.style.bg, '#ffffff');
  assert.equal(s.style.gap, 0.08);
  assert.equal(s.logo.position, 'br');
  assert.equal(s.logo.size, 0.45);
  assert.equal(s.logo.imageId, null);
  assert.equal({}.polluted, undefined);
});

test('照片資料：不支援的格式與損壞的 base64 會略過並提出警告', () => {
  const text = JSON.stringify({
    app: PROJECT_APP, format: 1, state: {},
    images: {
      before: { name: 'a.svg', width: 10, height: 10, mime: 'image/svg+xml', data: 'PHN2Zz4=' },
      after: { name: 'b.jpg', width: 10, height: 10, mime: 'image/jpeg', data: '@@@@' },
      logo: { name: 'logo.png', width: 5, height: 5, mime: 'image/png', data: 'iVBORw0KGgo=' },
    },
  });
  const p = parseProject(text);
  assert.equal(p.images.before.data, null);
  assert.equal(p.images.after.data, null);
  assert.equal(p.images.logo.data, 'iVBORw0KGgo=');
  assert.equal(p.images.before.width, 10, '保留尺寸資訊以便重新連結');
  assert.equal(p.warnings.length, 2);
});

test('專案檔名不含病人資訊', () => {
  assert.match(projectFilename(new Date(2026, 11, 2, 9, 5, 7)), /^APS_project_20261202-090507\.apsproj$/);
});
