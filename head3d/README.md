# 雄性禿 3D 頭部模型（第一版）

放入正面、頭頂、左右側面（後面選填）的照片，得到一個可以用滑鼠或手指轉動的粗略 3D 頭部，並在上面標示掉髮範圍。

> 這是粗略示意，不是診斷，也不是精準測量。頭部是通用頭型加上照片投影，不是真正的 3D 掃描。

![示範照片與掉髮標示](docs/desktop.jpg)

## 執行

```bash
cd head3d
npm start                   # http://localhost:8090/
npm start -- --host         # 讓同一個 Wi-Fi 的手機或平板連線
npm install && npm run build:single   # 產生 dist/head3d.html，可直接雙擊開啟
```

執行網頁本身不需要安裝套件；打包與測試才需要 `npm install`。

## 使用方式

1. 點各角度的格子放入照片（電腦也可以直接拖進去）。
2. 把標記拖到照片上對應的位置。拖空白處會移動整組標記；滾輪或雙指可縮放，雙指也可旋轉。
   - 頭頂照片請讓額頭朝下，方向不同時按「照片轉 90°」。
   - 自拍照片若左右相反，按「左右翻轉」。
3. 選一個相近的 Hamilton–Norwood 型態當起點，再用筆刷塗抹或擦除。
4. 「照片」顯示投影結果，沒有照片的部位與頸部為灰色；「示意頭髮」依標示畫出剩餘頭髮。

沒有照片時可以按「用示範照片試試看」，圖片由程式繪製，不是真人。

## 隱私

照片只在瀏覽器記憶體中處理，關閉頁面就清除。頁面的 Content-Security-Policy 設定 `connect-src 'none'`，瀏覽器會擋下對外連線。**請勿把真實病人照片放進這個儲存庫。**

## 程式結構

| 檔案 | 內容 |
|---|---|
| `js/core/headShape.js` | 以數學式產生的通用頭型、頭型比例 |
| `js/core/views.js` | 每個照片角度的方向與標記 |
| `js/core/warp.js` | 標記對位（薄板樣條）與比例估計（仿射） |
| `js/core/scalp.js` | 有髮區、掉髮程度、型態樣板、筆刷 |
| `js/core/tone.js` | 平衡各張照片的色調 |
| `js/core/headModel.js` | 上述資料的統一入口，含復原／重做 |
| `js/render/` | three.js 場景與著色器 |
| `js/ui/alignEditor.js` | 照片對位畫面 |
| `js/io/` | 讀取照片、示範照片 |

`core/` 不依賴瀏覽器，可以直接用 Node 測試。

### 之後加入頭髮生長模擬與植髮設計

- 頭型網格的頂點編號固定，`HeadModel.hair[i]`（原本有髮的程度）與 `HeadModel.loss[i]`（掉髮程度）就是每個位置的資料。毛囊或植髮點可用「三角形編號＋重心座標」記錄，改變頭型比例後仍會跟著頭皮移動。
- 新的 3D 圖層用 `HeadScene.addLayer(object)` 加入，不需要修改頭部的著色器。
- 資料改變時會呼叫 `HeadModel.onChange(kind)`，新圖層可據此更新。

## 測試

```bash
npm install && npx playwright install chromium
npm test
```

## 已知限制

- 照片當作沒有透視變形處理；近距離自拍的五官比例會偏差。
- 長髮或蓬鬆的頭髮會讓頭頂、頭側的標記不好判斷，請估計頭皮的位置。
- 照片之間若頭部角度差異較大，接縫會看得出來。
- Chrome 與 Edge 不能直接讀取 HEIC，請先轉成 JPEG。
- 目前不能儲存進度，只能儲存畫面圖片。
- 掉髮範圍由人工標示，不會自動判讀。百分比依通用頭型估算。

第三方程式：[three.js](https://threejs.org/) 0.188.0（MIT），位於 `js/vendor/three/`。
