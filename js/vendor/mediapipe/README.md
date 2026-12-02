# MediaPipe（第三方函式庫與模型）

- 函式庫：npm `@mediapipe/tasks-vision` 0.10.21（Google，Apache-2.0）
  - `vision_bundle.mjs`、`vision_wasm_internal.js`：未修改的原始檔
  - `mp-wasm.asset.js`：`wasm/vision_wasm_internal.wasm` 經 gzip + base64 包裝（內容未修改）
- 模型：Face Landmarker `face_landmarker.task`（float16 / 版本 1，Google，Apache-2.0）
  - `mp-face-model.asset.js`：模型檔經 gzip + base64 包裝（內容未修改）
  - 模型說明：https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker
- 授權全文：同資料夾 `LICENSE`（Apache License 2.0）

所有檔案都在本機載入與執行，不連線至 Google 或任何伺服器。
更新方式見 `scripts/vendor-mediapipe.mjs` 開頭說明。
