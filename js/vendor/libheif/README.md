# libheif（第三方函式庫）

- 來源：npm 套件 [`libheif-js`](https://github.com/catdad-experiments/libheif-js) 1.19.8，檔案 `libheif-wasm/libheif-bundle.js`（未修改）
- 原始專案：[strukturag/libheif](https://github.com/strukturag/libheif)
- 授權：LGPL-3.0（全文見同資料夾的 `LICENSE`）
- 用途：Chrome 等不支援 HEIC 的瀏覽器，在本機用 WebAssembly 解碼 iPhone 的 HEIC 照片。
  WebAssembly 程式已內嵌在檔案中，不會從網路下載任何東西。只有匯入 HEIC 時才會載入。

更新方式：`npm pack libheif-js@<版本>`，解壓後把 `libheif-wasm/libheif-bundle.js` 與 `LICENSE` 複製到此資料夾。
