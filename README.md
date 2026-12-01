# Aesthetic Photo Studio — 醫美臨床影像比較工具 V1.0

術前（Before）／術後（After）照片的對齊與比較網頁 App。純前端、不需伺服器，**照片只在使用者裝置的瀏覽器內處理，不上傳、不預設儲存**。

> 本工具是臨床照片紀錄工具，不是美肌或修圖軟體：沒有美肌、瘦臉、磨皮、變形功能，也不會對術前術後套用不同濾鏡。影像比較不等於客觀療效或醫療診斷。

---

## 目錄

1. [功能總覽](#1-功能總覽)
2. [如何執行](#2-如何執行)
3. [在 iPad Safari 開啟](#3-在-ipad-safari-開啟)
4. [專案檔案架構](#4-專案檔案架構)
5. [主要模組說明](#5-主要模組說明)
6. [影像處理原理：座標、縮放、旋轉、裁切與 Canvas 輸出](#6-影像處理原理)
7. [自動化測試](#7-自動化測試)
8. [用 GitHub 管理版本與部署](#8-用-github-管理版本與部署)
9. [後續導入 AI 臉部特徵辨識](#9-後續導入-ai-臉部特徵辨識)
10. [已知限制與下一版建議](#10-已知限制與下一版建議)

---

## 1. 功能總覽

| 類別 | 功能 |
|---|---|
| 照片匯入 | 術前／術後分別匯入；JPEG、PNG、WebP；iPad/iPhone 照片圖庫；電腦拖曳匯入（可一次拖兩張）；EXIF 方向自動轉正；交換、重新匯入、清除；內建示範圖（程式繪製的線條臉，非真實患者） |
| 調整對齊 | 兩張照片獨立縮放、移動、旋轉（±0.1° 微調、90° 旋轉）、裁切、恢復；單指拖曳、雙指縮放、滑鼠滾輪／觸控板捏合；方向鍵微調；同步縮放及移動 |
| 輔助 | 九宮格、中心線、可拖曳的水平／垂直參考線（拖出畫面即刪除）；可選擇是否輸出參考線 |
| 比較模式 | 左右並排、上下排列、滑動比較（可拖曳分隔線）、半透明疊合（透明度 0–100%）；切換模式保留所有調整 |
| 版型文字 | 1:1、4:5、9:16、16:9、3:2；Before/After 標籤、日期、療程名稱、追蹤時間；背景顏色、間距、顯示／隱藏文字；診所 Logo（位置、大小） |
| 輸出 | JPEG／PNG；長邊 1080／1920／2560 px；與預覽一致；系統分享（儲存到照片）、下載、長按圖片三種方式；不含 EXIF |
| 介面 | 類 Apple 風格；iPad 橫向側邊面板、手機直式下方工具列；淺色／深色／自動；復原／重做（⌘Z / ⇧⌘Z） |
| 隱私 | Content-Security-Policy 設定 `connect-src 'none'`：頁面**無法**對外連線，從技術上保證照片不會被上傳 |

## 2. 如何執行

ES Module（`<script type="module">`）不能用 `file://` 直接開啟，需要透過 http 伺服器。專案附有不需安裝套件的小型伺服器：

```bash
# 需要 Node.js 18 以上（https://nodejs.org）
node scripts/serve.mjs          # 開啟 http://localhost:8080/
node scripts/serve.mjs --host   # 讓同一個 Wi-Fi 的 iPad 也能連線（會印出網址）
```

也可以用任何靜態伺服器，例如 `npx serve .` 或 `python3 -m http.server`。

**單檔版本**：`node scripts/build-single.mjs` 會產生 `dist/aesthetic-photo-studio.html`，所有程式與樣式都在一個檔案內，可直接雙擊開啟（Mac）。

## 3. 在 iPad Safari 開啟

**方法 A：GitHub Pages（建議，長期使用）**

1. 依照[第 8 節](#8-用-github-管理版本與部署)啟用 GitHub Pages。
2. iPad Safari 開啟 `https://<你的帳號>.github.io/<儲存庫名稱>/`。
3. 點分享按鈕 → 「加入主畫面」，之後就像 App 一樣全螢幕開啟。

**方法 B：區域網路測試（開發中）**

1. Mac 與 iPad 連同一個 Wi-Fi。
2. Mac 執行 `node scripts/serve.mjs --host`，畫面會顯示 `http://192.168.x.x:8080/`。
3. iPad Safari 輸入該網址。

> 注意：系統分享（`navigator.share`）在 iPad 上需要 HTTPS 才能使用；方法 B 是 http，請改用「長按圖片 → 加入照片」或「下載檔案」。GitHub Pages 是 HTTPS，三種方式都可用。

## 4. 專案檔案架構

```
├── index.html               介面結構（HTML）、圖示、對話框
├── css/app.css              樣式（淺色／深色主題、iPad / 手機響應式版面）
├── js/
│   ├── main.js              啟動與組裝：把各模組接起來
│   ├── core/                ★ 純邏輯，不碰 DOM，可在 Node 單元測試
│   │   ├── geometry.js      座標變換：縮放、平移、旋轉、裁切、以指定點縮放
│   │   ├── layout.js        版面：比例、各模式格子位置、輸出尺寸
│   │   ├── state.js         設定資料結構與「動作」（純函式）
│   │   ├── store.js         狀態管理＋復原／重做整合
│   │   ├── history.js       復原／重做堆疊
│   │   └── exif.js          讀取／寫入 JPEG EXIF Orientation
│   ├── io/
│   │   ├── imageLoader.js   讀取照片、EXIF 轉正、大圖縮小
│   │   ├── exporter.js      輸出 JPEG/PNG、分享、下載
│   │   └── demoImages.js    程式繪製的示範圖片
│   ├── render/renderer.js   ★ 繪製整個版面（預覽與輸出共用）
│   └── ui/
│       ├── interaction.js   觸控、滑鼠、觸控板手勢
│       └── panel.js         設定面板的資料綁定
├── tests/
│   ├── unit/                單元測試（node:test，不需瀏覽器）
│   ├── e2e/                 端對端測試（Playwright 操作真實瀏覽器）
│   └── helpers/             測試共用工具
├── scripts/
│   ├── serve.mjs            本機伺服器
│   ├── build-single.mjs     打包成單一 HTML
│   ├── make-icons.mjs       產生 PNG 圖示
│   └── playwright.mjs       載入 Playwright
├── docs/
│   ├── 開發紀錄.md            各階段學習筆記
│   └── iPad-Safari-測試清單.md 需在實機手動驗證的項目
├── manifest.webmanifest     加入主畫面設定
└── .github/workflows/ci.yml GitHub 自動測試
```

## 5. 主要模組說明

架構採「單向資料流」：

```
使用者操作 ──▶ 動作（state.js 純函式）──▶ store（新狀態＋復原紀錄）──▶ renderer 重新繪製
   ▲                                                                    │
   └──────────────────────── 畫面 ◀──────────────────────────────────────┘
```

| 模組 | 重點 |
|---|---|
| `core/geometry.js` | 所有影像數學。`photoMatrix()` 算出照片在畫布上的仿射矩陣；`zoomAt()` 讓雙指中點下的影像不動；`panBy()` 把畫布像素換成與解析度無關的單位 |
| `core/layout.js` | 依模式（並排／上下／滑動／疊合）與比例計算每個格子位置；所有尺寸以畫布比例計算，因此預覽與輸出等比例一致 |
| `core/state.js` | App 全部設定是一個 JSON 物件；`setZoom`、`nudge`、`swapPhotos` 等函式回傳新物件、不修改舊物件。同步模式在這一層處理 |
| `core/store.js` + `history.js` | 手勢進行中 `set(..., {commit:false})` 只更新畫面；手指離開才 `commit()` 存一筆紀錄 → 一次拖曳 = 一次復原。照片本體不進入紀錄，只存 ID，所以很省記憶體 |
| `io/imageLoader.js` | 讀檔 → 讀 EXIF 方向 → 偵測瀏覽器是否自動轉正 → 繪製到 Canvas（長邊上限 4096，避免 iPad 記憶體不足） |
| `render/renderer.js` | `renderComposition(ctx, W, H, state, ...)`：背景 → 照片（裁切、矩陣）→ 標籤 → 說明文字 → Logo → 輔助線。預覽與輸出呼叫同一個函式 |
| `ui/interaction.js` | Pointer Events 統一處理手指／Pencil／滑鼠。判斷優先順序：參考線 → 滑動分隔線 → 照片 |
| `ui/panel.js` | 以 `data-path="text.procedure"` 等屬性宣告式綁定，新增設定通常只需修改 HTML |

## 6. 影像處理原理

### 6.1 三種座標系統

- **影像座標**：以照片中心為原點，單位是照片像素。
- **格子（cell）**：照片顯示的區域，例如並排模式左半邊。
- **畫布座標**：Canvas 實際像素，原點在左上角。

### 6.2 從影像到畫布：一個矩陣

```
基本比例 base = min(格寬/圖寬, 格高/圖高)        ← 「完整顯示」；「填滿」改用 max
s = base × zoom

畫布點 = 格子中心 + pan × base + R(θ) · (s × 影像點)

         ┌ s·cosθ  −s·sinθ  e ┐      e = 格子中心x + panX × base
矩陣 M = │ s·sinθ   s·cosθ  f │      f = 格子中心y + panY × base
         └   0        0     1 ┘
```

Canvas 的 `ctx.transform(a, b, c, d, e, f)` 直接接受這個矩陣。因為 x、y 永遠用**同一個** `s`，照片只會等比例縮放，**不可能被拉伸變形**。

### 6.3 為什麼 pan 要除以 base？

如果 pan 用「預覽畫布像素」記錄，在 2560 px 輸出時位移會變得太小。本 App 的 pan 以「zoom=1 時的照片像素」為單位，在任何畫布大小都乘上當時的 base，所以：

- 預覽（約 1000 px）與輸出（2560 px）構圖完全相同；
- 切換模式（格子形狀改變）時，照片的相對位置被保留。

### 6.4 以手指中點縮放

雙指縮放時，希望兩指中間的影像內容不動。設 T 為照片中心相對格子中心的位移，P 為縮放中心，縮放倍率 k：

```
T' = P − (P − T) × k
```

（實作：`geometry.js` 的 `zoomAt()`；單元測試驗證縮放前後中心點下的影像座標相同。）

### 6.5 旋轉

矩陣中的 cosθ、sinθ 讓照片繞自己的中心旋轉。旋轉在同步模式下**不同步**，因為兩張照片的頭部傾斜通常不同，需要分別校正。

### 6.6 裁切

裁切以照片邊緣的百分比（上下左右）記錄，繪製時用 `drawImage` 的 9 參數版本只畫出保留的部分：

```js
ctx.drawImage(img, sx, sy, sw, sh,   // 來源：照片中要保留的矩形
                   dx, dy, sw, sh);  // 目的：在影像座標中的位置（套用矩陣後到畫布）
```

裁切只「遮住」邊緣，不改變縮放與位置，所以不會破壞已完成的對齊。

### 6.7 Retina 高解析度預覽

iPad 的 `devicePixelRatio` 為 2：CSS 顯示 800 px 寬的畫布，實際像素設成 1600，畫面才會清晰。觸控座標需換算：`畫布座標 = (clientX − 畫布左緣) × canvas.width / 顯示寬度`。

### 6.8 Canvas 輸出

輸出時建立新的 Canvas（例如 1536×1920），以同一個 `renderComposition()` 重新繪製，再用 `canvas.toBlob('image/jpeg', 0.92)` 產生檔案。新產生的像素資料**不帶任何 EXIF**，原始照片也從未被修改。滑動與疊合模式會依當下的分隔線位置與透明度輸出靜態圖。

### 6.9 EXIF 方向

手機拍攝時像素以感光元件方向儲存，再用 EXIF Orientation（1–8）標示如何旋轉。現代瀏覽器多會自動套用，但舊版 Safari 不會。本 App 會產生一張帶 Orientation=6 的 2×1 測試 JPEG，看瀏覽器解碼後是否變成 1×2，再決定是否手動轉正（`exif.js` 的 `orientationTransform()`）。

## 7. 自動化測試

```bash
npm run test:unit   # 單元測試（只需 Node.js）
npm run test:e2e    # 端對端測試（需要 Playwright：npm i -D playwright && npx playwright install chromium）
npm test            # 全部
```

| 測試檔 | 內容 |
|---|---|
| `unit/geometry.test.js` | 等比例縮放、矩陣、反矩陣、以點縮放、平移換算、裁切、角度 |
| `unit/layout.test.js` | 5 種比例 × 3 種解析度尺寸、各模式格子、預覽／輸出等比例 |
| `unit/state-history.test.js` | 獨立調整、同步縮放、交換、恢復、參考線、復原／重做 |
| `unit/exif.test.js` | 讀寫 1–8 方向、損壞檔案、寬高交換、轉換矩陣 |
| `e2e/import.test.mjs` | 直式／橫式／正方形、JPEG/PNG/WebP、EXIF 轉正、不支援格式提示、交換／清除、CSP 阻擋上傳、點擊空格開啟選擇 |
| `e2e/adjust.test.mjs` | 滑鼠拖曳獨立移動、滾輪縮放定點、同步模式、面板滑桿與微調、裁切、恢復、參考線 |
| `e2e/modes-history.test.mjs` | 四種模式切換保留設定、分隔線、透明度、復原／重做（按鈕與快捷鍵） |
| `e2e/export.test.mjs` | 15 種比例×解析度、JPEG/PNG、輸出無 EXIF、**預覽與輸出像素比對**、輸出對話框與下載 |
| `e2e/touch.test.mjs` | 模擬 iPad 單指拖曳、雙指縮放、同步縮放、iPad 橫向版面、按鈕尺寸、手機直式、深色模式 |
| `e2e/single-file.test.mjs` | 單檔打包版可運作 |

**尚未在真正的 iPad Safari 上驗證**：自動化測試使用 Chromium 模擬觸控。Safari 相關項目請參考 [`docs/iPad-Safari-測試清單.md`](docs/iPad-Safari-測試清單.md) 自行在 iPad 上檢查。GitHub Actions 另有一個 WebKit（Safari 引擎）實驗性工作，但 Linux 上的 WebKit 仍不等同 iPadOS Safari。

## 8. 用 GitHub 管理版本與部署

### 8.1 基本觀念

| 名詞 | 說明 |
|---|---|
| commit | 一次存檔點，附帶說明文字，可隨時回到這個版本 |
| branch（分支） | 平行的開發線。`main` 放穩定版，新功能在其他分支開發 |
| pull request（PR） | 請求把分支合併到 `main`，可先檢視差異、跑自動測試 |
| tag | 給某個 commit 一個版本名稱，例如 `v1.0.0` |

### 8.2 常用指令

```bash
git status                       # 看哪些檔案改了
git add -A                       # 把變更加入下一次 commit
git commit -m "新增：疊合模式透明度快捷鍵"
git push                         # 上傳到 GitHub

git switch -c feature/ai-landmarks   # 建立新分支開發新功能
git log --oneline                    # 看版本歷史
git tag v1.0.0 && git push --tags    # 標記正式版本
```

也可以使用 [GitHub Desktop](https://desktop.github.com/)（圖形介面）完成以上操作。

### 8.3 部署到 GitHub Pages（免費 HTTPS 網址）

1. 把開發分支合併到 `main`（在 GitHub 網頁上開 Pull Request → Merge）。
2. 儲存庫 → **Settings → Pages** → Source 選 **Deploy from a branch** → Branch 選 `main`、資料夾 `/ (root)` → Save。
3. 約 1 分鐘後網址為 `https://<帳號>.github.io/<儲存庫>/`。之後每次合併到 `main` 都會自動更新。

> 如果儲存庫是私人的，GitHub Pages 需要付費方案；也可以把網頁部署到 Netlify、Cloudflare Pages 等免費服務（同樣只需上傳整個資料夾）。

### 8.4 自動測試（CI）

`.github/workflows/ci.yml` 會在每次 push 時自動執行所有測試，結果顯示在 GitHub 的 **Actions** 分頁。

## 9. 後續導入 AI 臉部特徵辨識

目標：自動找出眼角、鼻尖、下巴等特徵點，一鍵完成術前術後對齊。

**建議方案：Google MediaPipe Face Landmarker（瀏覽器端、離線）**

1. **在裝置上執行**：MediaPipe 以 WebAssembly＋WebGL 在瀏覽器內運算，照片不需上傳。模型檔（約 3–4 MB）與 WASM 檔放在本專案中自行提供（不從 CDN 載入），維持 CSP 的 `connect-src 'self'` 限制。
2. **取得特徵點**：輸出 478 個 3D 臉部特徵點，例如內外眼角（33、133、362、263）、鼻尖（1）、下巴（152）。
3. **計算對齊變換**：取兩張照片的對應特徵點，用最小平方法求「相似變換」（只含縮放、旋轉、平移，Umeyama／Procrustes 演算法），再換算成本 App 的 `zoom`、`rotation`、`panX/panY`。只用相似變換而不用透視變形，才不會改變臉部形狀，符合醫療影像真實性原則。
4. **頭部姿勢檢查**：由 3D 特徵點估算 yaw／pitch／roll，若兩張照片角度差異過大（例如 > 5°），提示「拍攝角度不一致，比較結果可能失真」。
5. **介面**：「自動對齊」按鈕 → 顯示偵測到的特徵點供醫師確認 → 套用（可復原）。
6. **模組位置**：新增 `js/ai/landmarks.js`（偵測）與 `js/core/align.js`（純數學，可單元測試）。

注意：AI 特徵點只用於「對齊輔助」，不應自動產生療效數值或診斷；若未來加入測量（例如眼瞼高度），需標示誤差來源並進行臨床驗證。

## 10. 已知限制與下一版建議

**已知限制**

- 匯入的照片長邊超過 4096 px 會先縮小處理（輸出最大 2560 px，不影響輸出品質）。
- HEIC：iOS 從照片圖庫選取時通常會自動轉成 JPEG；直接從「檔案」選 HEIC 時，是否可讀取取決於 Safari 版本。
- 本 App 不儲存作業進度；重新整理頁面後需重新匯入照片（隱私設計）。
- 同一次使用中匯入過的照片會保留在記憶體（供復原使用），直到關閉頁面。
- 真正的 iPad Safari 尚未經過自動化測試，請依手動清單驗證。

**下一版（V1.1 / V2）建議**

- 離線使用（Service Worker），加入主畫面後無網路也能開啟。
- 兩指旋轉手勢、Apple Pencil 精細拖曳模式。
- 多時間點比較（術前／術後 1 個月／3 個月／6 個月）。
- 雙張照片的「差異檢視」（以邊緣線條疊合，觀察輪廓變化）。
- 匯出／匯入對齊設定（JSON，不含照片），方便日後重現同一版面。
- AI 特徵點自動對齊（第 9 節）。
- 浮水印與病人同意書紀錄欄位。
