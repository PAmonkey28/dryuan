# Aesthetic Photo Studio — 醫美臨床影像比較工具 V1.0

術前（Before）／術後（After）照片的對齊與比較網頁 App。純前端、不需伺服器，**照片只在使用者裝置的瀏覽器內處理，不上傳、不預設儲存**。

**目標使用環境**：診所桌上型電腦（Windows）的 **Google Chrome**；開發與編輯以 MacBook Pro 為主。iPad／iPhone 的 Safari 也可使用，但不是主要目標。

> 本工具是臨床照片紀錄工具，不是美肌或修圖軟體：沒有美肌、瘦臉、磨皮、變形功能，也不會對術前術後套用不同濾鏡。影像比較不等於客觀療效或醫療診斷。

---

## 目錄

1. [功能總覽](#1-功能總覽)（含[滑鼠、觸控板與鍵盤操作](#11-滑鼠觸控板與鍵盤操作)）
2. [如何執行](#2-如何執行)
3. [在 iPad Safari 開啟](#3-在-ipad-safari-開啟)
4. [專案檔案架構](#4-專案檔案架構)
5. [主要模組說明](#5-主要模組說明)
6. [影像處理原理：座標、縮放、旋轉、裁切與 Canvas 輸出](#6-影像處理原理)
7. [自動化測試](#7-自動化測試)
8. [用 GitHub 管理版本與部署](#8-用-github-管理版本與部署)
9. [AI 自動對齊（瀏覽器端 MediaPipe）](#9-ai-自動對齊瀏覽器端-mediapipe)
10. [已知限制與下一版建議](#10-已知限制與下一版建議)

---

## 1. 功能總覽

| 類別 | 功能 |
|---|---|
| 照片匯入 | 術前／術後分別匯入；JPEG、PNG、WebP、**HEIC（iPhone，Chrome 也能讀）**；iPad/iPhone 照片圖庫；電腦拖曳匯入（可一次拖兩張）；EXIF 方向自動轉正；交換、重新匯入、清除；內建示範圖（程式繪製的線條臉，非真實患者） |
| 調整對齊 | 兩張照片獨立縮放、移動、旋轉（±0.1° 微調、90° 旋轉）、裁切、恢復；**數字直接輸入**（縮放 %、角度、位置）；拖曳、Shift 慢速拖曳、滑鼠滾輪、觸控板滑動與捏合、觸控雙指縮放；同步縮放及移動 |
| 比較檢查 | **按住空白鍵（或「按住比較」按鈕）暫時切換術前／術後**，快速檢查對齊 |
| 鍵盤 | 完整快捷鍵（模式、選照片、旋轉、縮放、開檔、輸出…），Windows 用 Ctrl、Mac 用 ⌘；開著注音輸入法也能用；按 `?` 顯示說明 |
| 輔助 | 九宮格、中心線、可拖曳的水平／垂直參考線（拖出畫面即刪除）；可選擇是否輸出參考線 |
| 比較模式 | 左右並排、上下排列、滑動比較（可拖曳分隔線）、半透明疊合（透明度 0–100%）；切換模式保留所有調整 |
| 版型文字 | 1:1、4:5、9:16、16:9、3:2；Before/After 標籤、日期、療程名稱、追蹤時間；背景顏色、間距、顯示／隱藏文字；診所 Logo（位置、大小） |
| 輸出 | JPEG／PNG；長邊 1080／1920／2560 px；與預覽一致；系統分享（儲存到照片）、下載、長按圖片三種方式；不含 EXIF |
| 複製圖片 | 一鍵（或 Ctrl/⌘+C）把目前畫面以 PNG 複製到剪貼簿，直接貼到 PowerPoint、Keynote、LINE、Word |
| 專案檔 | 儲存／開啟 `.apsproj`：對齊、版面、文字、Logo，可選擇是否包含照片（原始檔、不重新壓縮）；Chrome 可選擇存檔位置；未儲存提醒；開錯檔案可復原（見 [6.11](#611-專案檔與剪貼簿)） |
| 介面 | 類 Apple 風格；iPad 橫向側邊面板、手機直式下方工具列；淺色／深色／自動；復原／重做（⌘Z / ⇧⌘Z） |
| AI 自動對齊 | 本機 MediaPipe 偵測瞳孔與鼻尖，自動計算旋轉、縮放、位置；顯示偵測點與頭部角度警告；可一次復原（見[第 9 節](#9-ai-自動對齊瀏覽器端-mediapipe)） |
| 隱私 | Content-Security-Policy 設定 `connect-src blob:`：頁面**無法**對任何伺服器連線（只能讀取本機記憶體），從技術上保證照片不會被上傳 |

### 1.1 滑鼠、觸控板與鍵盤操作

| 操作 | 滑鼠（診所桌機） | 觸控板（MacBook） |
|---|---|---|
| 移動照片 | 拖曳；Shift+拖曳為慢速 | 拖曳，或兩指滑動 |
| 縮放 | 滾輪（以游標位置為中心） | 兩指捏合 |
| 一律縮放 | Ctrl／Alt + 滾輪 | ⌘／⌥ + 兩指滑動 |
| 左右移動 | Shift + 滾輪 | 兩指左右滑動 |

「調整」面板的「滑鼠滾輪／觸控板」可改為固定「滾輪縮放」或「滾輪移動」，設定會記在該瀏覽器中。

主要快捷鍵（完整清單按 `?` 或工具列鍵盤圖示）：

| 按鍵 | 功能 | 按鍵 | 功能 |
|---|---|---|---|
| 按住 空白鍵 | 暫時切換術前／術後 | `1`–`4` | 並排／上下／滑動／疊合 |
| `B` / `A` / `Tab` | 調整術前／術後／切換 | `[` `]`（Shift） | 旋轉 ±0.1°（±1°） |
| `+` `−`（Shift） | 縮放 ±5%（±1%） | 方向鍵（Shift） | 微調位置 |
| `S` / `G` / `C` | 同步／九宮格／中心線 | Ctrl(⌘)+O / E | 開啟照片／輸出 |
| Ctrl(⌘)+S | 儲存專案 | Ctrl(⌘)+C | 複製輸出圖片（未選取文字時） |
| Ctrl(⌘)+Z | 復原 | Ctrl+Y（⇧⌘Z） | 重做 |

## 2. 如何執行

ES Module（`<script type="module">`）不能用 `file://` 直接開啟，需要透過 http 伺服器。專案附有不需安裝套件的小型伺服器：

```bash
# 需要 Node.js 18 以上（https://nodejs.org）
node scripts/serve.mjs          # 開啟 http://localhost:8080/
node scripts/serve.mjs --host   # 讓同一個 Wi-Fi 的 iPad 也能連線（會印出網址）
```

也可以用任何靜態伺服器，例如 `npx serve .` 或 `python3 -m http.server`。

**單檔版本**：`node scripts/build-single.mjs` 會產生 `dist/aesthetic-photo-studio.html`（約 10 MB，含 HEIC 解碼器與 AI 模型），所有程式與樣式都在一個檔案內，可直接雙擊開啟。

### 2.1 在診所桌機的 Chrome 使用

診所電腦通常不方便安裝 Node.js，有兩種方式：

| 方式 | 做法 | 適合 |
|---|---|---|
| A. GitHub Pages 網址（建議） | Chrome 開啟網址，加入書籤；或 Chrome 選單（⋮）→「投放、儲存及分享」→ 將網頁安裝為應用程式（各版本名稱略有不同），桌面會出現圖示 | 有網路、希望自動取得新版 |
| B. 單檔 HTML | 把 `dist/aesthetic-photo-studio.html` 用隨身碟複製到診所電腦，在 Chrome 中開啟（拖進 Chrome 視窗即可） | 無法連外網、資訊安全限制較嚴 |

兩種方式的照片都只在該電腦的 Chrome 中處理。方式 A 只有「開啟網頁」需要網路，開啟後所有影像處理都不連網。

建議的 Chrome 設定：「設定 → 下載」開啟「下載前詢問每個檔案的儲存位置」，輸出時就能自行選擇資料夾。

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
│   │   ├── exif.js          讀取／寫入 JPEG EXIF Orientation
│   │   ├── input.js         分辨滑鼠滾輪與觸控板、決定縮放或移動
│   │   ├── autoAlign.js     由瞳孔與鼻尖計算自動對齊（純數學）
│   │   └── project.js       專案檔格式、驗證與清理（純函式）
│   ├── io/
│   │   ├── imageLoader.js   讀取照片、EXIF 轉正、大圖縮小
│   │   ├── heicDecoder.js   Chrome 中解碼 iPhone HEIC（需要時才載入）
│   │   ├── projectFile.js   建立／開啟專案檔（照片 base64）
│   │   ├── saveFile.js      Chrome「另存新檔」視窗，其他瀏覽器改為下載
│   │   └── clipboard.js     複製 PNG 到剪貼簿
│   │   ├── exporter.js      輸出 JPEG/PNG、分享、下載
│   │   └── demoImages.js    程式繪製的示範圖片
│   ├── render/renderer.js   ★ 繪製整個版面（預覽與輸出共用）
│   └── ui/
│       ├── interaction.js   觸控、滑鼠、觸控板手勢
│       ├── panel.js         設定面板的資料綁定
│       ├── shortcuts.js     鍵盤快捷鍵（清單同時產生說明視窗）
│       └── autoAlignPanel.js AI 自動對齊按鈕與結果報告
│   ├── ai/faceLandmarker.js 載入本機 MediaPipe、偵測瞳孔與鼻尖、估計頭部姿勢
│   └── vendor/
│       ├── libheif/         第三方 HEIC 解碼器（LGPL-3.0，未修改）
│       └── mediapipe/       MediaPipe 函式庫與臉部模型（Apache-2.0）
├── tests/
│   ├── unit/                單元測試（node:test，不需瀏覽器）
│   ├── e2e/                 端對端測試（Playwright 操作真實瀏覽器）
│   ├── fixtures/            測試用檔案（HEIC 範例）
│   └── helpers/             測試共用工具
├── scripts/
│   ├── serve.mjs            本機伺服器
│   ├── build-single.mjs     打包成單一 HTML
│   ├── make-icons.mjs       產生 PNG 圖示
│   ├── vendor-mediapipe.mjs 產生 MediaPipe 本機資源檔
│   └── playwright.mjs       載入 Playwright
├── docs/
│   ├── 開發紀錄.md            各階段學習筆記
│   ├── 診所桌機-Chrome-測試清單.md 主要目標環境的手動驗證項目
│   └── iPad-Safari-測試清單.md     iPad 的手動驗證項目（次要）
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
| `ui/panel.js` | 以 `data-path="text.procedure"` 等屬性宣告式綁定，新增設定通常只需修改 HTML；`data-num` 處理數字輸入 |
| `core/input.js` | 滑鼠滾輪與觸控板都送出 wheel 事件；依 `wheelDeltaY`、`deltaX`、`deltaMode` 分辨來源，決定縮放或移動（純函式，有單元測試） |
| `ui/shortcuts.js` | 一份快捷鍵清單同時負責「處理按鍵」與「產生說明視窗」；以 `e.code`（實體按鍵）判斷，不受注音輸入法影響 |
| `io/heicDecoder.js` | 先讓瀏覽器自己解碼（Safari 可以）；失敗且檔頭是 HEIF 時，才載入內建的 libheif WebAssembly 在本機解碼 |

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

### 6.9 HEIC 與安全設定

Chrome 不支援 HEIC，所以 App 內建 libheif 的 WebAssembly 版本（解碼程式已內嵌在 JS 檔中，不需下載）。WebAssembly 需要 CSP 加上 `'wasm-unsafe-eval'`；這只允許「編譯 WebAssembly」，不允許一般的 `eval()`。上傳封鎖沒有改變（目前為 `connect-src blob:`，見第 9.3 節）。另外選用的是 libheif 而不是 heic2any，因為後者需要 `unsafe-eval` 與 blob Worker，會削弱安全設定。

### 6.10 EXIF 方向

手機拍攝時像素以感光元件方向儲存，再用 EXIF Orientation（1–8）標示如何旋轉。現代瀏覽器多會自動套用，但舊版 Safari 不會。本 App 會產生一張帶 Orientation=6 的 2×1 測試 JPEG，看瀏覽器解碼後是否變成 1×2，再決定是否手動轉正（`exif.js` 的 `orientationTransform()`）。

### 6.11 專案檔與剪貼簿

**專案檔（`.apsproj`）** 是 JSON 文字檔：

```json
{ "app": "aesthetic-photo-studio", "format": 1, "savedAt": "…", "includesPhotos": true,
  "state": { "mode": "overlay", "photos": { "before": { "zoom": 1, "panX": 0, … } }, … },
  "images": { "before": { "name": "IMG_0101.HEIC", "width": 4032, "height": 3024, "mime": "image/heic", "data": "<base64>" }, … } }
```

- 照片存的是**匯入時的原始檔案**（HEIC 就存 HEIC），不重新壓縮，畫質不變；開啟時重新解碼並處理 EXIF 方向。
- 不含照片時只存檔名與尺寸。開啟後重新匯入**相同尺寸**的照片，會自動套回原本的對齊設定。
- 開啟的檔案視為不可信輸入：`js/core/project.js` 的 `sanitizeState()` 逐欄檢查型別與範圍、限制文字長度、只接受圖片格式。
- 儲存位置：Chrome／Edge 使用「另存新檔」視窗（File System Access API，先開視窗再產生檔案，避免瀏覽器的使用者操作時限）；其他瀏覽器改為下載。
- 有尚未儲存的變更時，「照片」面板顯示「尚未儲存」、分頁標題出現 ●，關閉分頁前瀏覽器會提醒。
- 開啟專案是一般操作，按「復原」可回到開啟前的編輯。

**複製圖片**：以 `navigator.clipboard.write()` 寫入 PNG（剪貼簿普遍只支援 PNG），尺寸依「輸出」面板的解析度。需要安全連線（https、localhost 或本機檔案）；用區域網路 http 開啟時無法使用，可在輸出預覽圖上按右鍵複製。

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
| `unit/input.test.js` | 以真實瀏覽器數值分辨 Windows 滑鼠、Mac 滑鼠、Firefox、觸控板、捏合；各種修飾鍵 |
| `e2e/desktop.test.mjs` | 觸控板滑動移動、捏合與滾輪縮放、滾輪設定記憶、Shift 慢速拖曳、數字輸入、所有快捷鍵、注音輸入法、打字時不觸發、Ctrl+O/E、按住比較（空白鍵與按鈕）、1366×768 與 1920×1080 版面 |
| `unit/autoAlign.test.js` | 模擬已知旋轉／縮放／位移的臉部特徵點，驗證對齊後瞳孔與鼻尖完全重合；水平校正；並排模式；各種警告 |
| `e2e/ai-align.test.mjs` | 示範圖片以「繪製時的真實座標」驗證對齊誤差 < 瞳孔距離 3%、無任何對外連線、一次復原、偵測不到臉的提示、偵測點不會輸出 |
| `unit/project.test.js` | 存檔再讀回相同、錯誤檔案的中文訊息、惡意／損壞數值的清理、不支援格式與損壞 base64、檔名 |
| `e2e/project-clipboard.test.mjs` | 含照片存檔→新頁面開啟後設定與畫面相同（含 Logo）、不含照片的重新連結與尺寸不符、另存新檔視窗與下載備援、Ctrl+S、無效檔案、開啟後復原、拖曳開啟、離開提醒、剪貼簿 PNG 尺寸與 Ctrl+C |
| `e2e/single-file.test.mjs` | 單檔打包版可運作（含 AI 自動對齊） |

以 `APS_BROWSER=chrome npm run test:e2e` 可改用電腦上安裝的 Google Chrome 測試（例如在診所電腦或 Mac 上）。

**自動化測試的範圍**：開發環境是 Linux 上的 Chromium（與 Chrome 同核心）。GitHub Actions 另外在 **Windows + 正式版 Google Chrome** 上執行全部測試，最接近診所桌機。仍需人工確認的項目（真實滑鼠／觸控板手感、印表機、診所網路與資安限制等）見 [`docs/診所桌機-Chrome-測試清單.md`](docs/診所桌機-Chrome-測試清單.md)；iPad 見 [`docs/iPad-Safari-測試清單.md`](docs/iPad-Safari-測試清單.md)。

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

`.github/workflows/ci.yml` 會在每次 push 時自動執行所有測試，結果顯示在 GitHub 的 **Actions** 分頁：

- Linux + Chromium（含觸控模擬）
- **Windows + Google Chrome**（對應診所桌機）
- Linux + WebKit（實驗性，失敗不阻擋）

## 9. AI 自動對齊（瀏覽器端 MediaPipe）

「調整」面板最上方的 **AI 自動對齊**：偵測兩張照片的雙眼瞳孔與鼻尖，自動計算術後照片的旋轉、縮放與位置。所有運算都在這台電腦的瀏覽器中完成，**照片 100% 不上傳**。

### 9.1 使用方式

1. 匯入術前與術後臉部照片（正面或斜面）。
2. 調整 →「自動對齊」。第一次約需 1 秒載入模型，之後更快。
3. 畫面上會標出偵測點（術前橘色、術後綠色：瞳孔圓圈、瞳孔連線、鼻尖），只在預覽中顯示，不會出現在輸出圖片。
4. 閱讀結果報告與警告，用參考線或「按住空白鍵」確認；不滿意按「復原」（一次即可回到對齊前），或手動微調。

選項「同時將術前照片的雙眼連線校正為水平」：開啟時，術前照片會繞瞳孔中點旋轉到雙眼水平（瞳孔中點的畫面位置不變）；關閉時術前照片完全不動，只調整術後照片。

### 9.2 計算方法（`js/core/autoAlign.js`）

| 步驟 | 方法 |
|---|---|
| 特徵點 | MediaPipe Face Landmarker 478 點模型：虹膜中心（468、473）、鼻尖（1）；以靠近哪一側外眼角（33、263）判斷左右眼 |
| 旋轉 | 術前：瞳孔連線角度 θ → 旋轉 −θ 使其水平。術後：旋轉到與術前相同的畫面角度 |
| 縮放 | 讓畫面上的「瞳孔距離」與「瞳孔中點→鼻尖距離」都與術前一致，兩個比例取幾何平均 |
| 位置 | 術後的瞳孔中點移到術前瞳孔中點的相對位置（`placePoint()` 解出 pan） |
| 警告 | 兩個縮放比例相差 > 8%（抬頭低頭或表情不同）；鼻尖相對雙眼的偏移不同（轉頭）；MediaPipe 估計的頭部姿勢相差 > 5°；接近側面（> 30°）；多張臉 |

只使用**相似變換**（平移、等比縮放、旋轉），不做透視校正或變形，符合臨床照片真實性。

### 9.3 隱私與安全設計

| 項目 | 做法 |
|---|---|
| 程式與模型 | `js/vendor/mediapipe/`：`@mediapipe/tasks-vision` 0.10.21 與 `face_landmarker.task`（皆 Apache-2.0）放在專案內，不從 Google CDN 載入 |
| 載入方式 | wasm（9 MB）與模型（3.6 MB）經 gzip＋base64 包成 `.asset.js`，以 `<script>` 載入，在記憶體中用 `DecompressionStream` 解壓，再建立 `blob:` 網址交給 MediaPipe |
| CSP | `connect-src blob:`：只允許讀取「本機記憶體中的 blob 網址」，任何 http/https 連線（包括同一網站）都會被瀏覽器拒絕 |
| 驗證 | 自動化測試記錄所有網路請求，確認 AI 對齊過程中沒有任何對外連線 |
| 何時載入 | 只在按下「自動對齊」時載入，平常開啟 App 不受影響 |

更新 MediaPipe：見 `scripts/vendor-mediapipe.mjs` 開頭說明。

### 9.4 準確度與限制

- 以程式繪製、已知真實座標的示範圖片測試：瞳孔對齊誤差約為瞳孔距離的 1–2%，旋轉誤差約 0.2°。
- **真實臨床照片的準確度尚未驗證**（本專案不使用真實病人照片測試）。請在診所以實際照片評估，並以目視確認每次結果。
- 不適用：側面 90° 照片、頭頂（植髮）、身體部位（抽脂）——偵測不到臉時會提示改用手動對齊。
- 眼瞼手術後腫脹、閉眼、強烈表情可能影響虹膜偵測。
- AI 結果只用於「對齊輔助」，不產生任何療效數值或診斷。

## 10. 已知限制與下一版建議

第三方授權：`js/vendor/libheif/` 為 libheif（LGPL-3.0），`js/vendor/mediapipe/` 為 MediaPipe 函式庫與模型（Apache-2.0），皆以未修改的獨立檔案形式提供，授權全文見各資料夾 `LICENSE`。


**已知限制**

- 匯入的照片長邊超過 4096 px 會先縮小處理（輸出最大 2560 px，不影響輸出品質）。
- Safari 中滑鼠滾輪與觸控板的事件數值幾乎相同，「自動」模式可能把滑鼠滾輪當成觸控板（變成移動）。在 Safari 使用滑鼠時，請於「調整」面板改為「滾輪縮放」。Chrome 不受影響（已在 Windows + Chrome 測試）。
- HEIC 由內建解碼器處理；第一次匯入 HEIC 時需載入約 1.4 MB 的解碼器（本機檔案），會稍慢一兩秒。HEIC 內的動態照片、景深等附加資料不會使用。
- 本 App 不儲存作業進度；重新整理頁面後需重新匯入照片（隱私設計）。
- 同一次使用中匯入過的照片會保留在記憶體（供復原使用），直到關閉頁面。
- 真正的 iPad Safari 尚未經過自動化測試，請依手動清單驗證。

**下一版（V1.1 / V2）建議**

- 輸出圖片也使用 Chrome「另存新檔」視窗；3840 px 輸出。
- 專案檔加密（以密碼保護含病人影像的專案）。

- 離線使用（Service Worker），加入主畫面後無網路也能開啟。
- 兩指旋轉手勢、Apple Pencil 精細拖曳模式。
- 多時間點比較（術前／術後 1 個月／3 個月／6 個月）。
- 雙張照片的「差異檢視」（以邊緣線條疊合，觀察輪廓變化）。
- 匯出／匯入對齊設定（JSON，不含照片），方便日後重現同一版面。
- AI：以更多特徵點（眼角、下巴）做最小平方對齊；術前術後頭部姿勢差異的視覺化。
- 浮水印與病人同意書紀錄欄位。
