# Mobile & Tablet Web Playability (Phase 1: Standalone Lightweight 1v1 Arena)

* **Author:** kenlai
* **Date:** 2026-12-06

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-design` | completed |
| `egm-codebase-details` | completed |
| `egm-zoom-out` | completed |
| `egm-comprehension` | completed |
| `egm-implementation-readiness` | completed |
| `egm-structural` | completed |
| `egm-inventive-catalyst` | completed |

## Overview

本階段目標是在 **SagaBurst-3D-Game**（TypeScript + Vite + 原生 Three.js r167 + 原生 HTML/CSS DOM）中建立第一階段的手機與平板網頁可玩層，鎖定橫向 **iOS 15 Pro+ 與 iPad 瀏覽器**及 **輕量 Standalone PWA 模式（加入主畫面以移除 Safari 網址列）**，直向時顯示強制轉橫遮罩並暫停遊戲。

經 Goldfish 多視角審查與作者收斂後，Phase 1 不改動龐大的 `Game.ts`（5,498 行）與 `BattleSetupUI.ts`（1,970 行），改為主選單新增一個**獨立、極簡、步戰專用的 1v1 競技場模式（`QuickDuelScene`）**：直接複用現成程序化競技場 `createDuelArena`（羅馬競技場／維京英靈殿，零 64 塊 `Meadow` 草地開銷）、`Player`、`NPC`、`ThirdPersonCamera`、`DamageRouter`、`ArrowProjectile` 與 `ArenaEquipmentMenu` / `EquipmentUI`。如此可天然避開全量 357 MB 預載造成的 iOS Jetsam OOM，並將桌面鍵鼠、Electron 桌面包與既有 CI 的回歸風險壓至最低。

## Analysis

整合 7 位獨立 Goldfish 審查員的程式碼稽核與作者拍板後的架構收斂結果如下：

### 1. [Blocker] Pointer Lock 硬耦合解除與跨場景控制抽象
* **程式碼現況**：iOS / iPadOS Safari 完全不支援 Pointer Lock API（`document.pointerLockElement` 永遠為 `null`）。`src/player/PlayerInput.ts`（L17, L43-48, L52, L70, L99, L112）與各場景直接以 `document.pointerLockElement` 作為輸入與暫停閘門；`index.html`（L1026-1048）的 `#character-modal` 沒有關閉（`×`）按鈕。
* **Phase 1 解決方案**：
  * 建立 `src/input/InputControlSession.ts`（區分 `pointer-lock` 與 `touch-active`）與 `src/platform/PlatformCapabilities.ts`（優先序：排除 Electron `sagaburst:` / `window.sagaburstCoop` → 開發覆寫 `?touch=1|0` → `(pointer: coarse) and (hover: none)`）。
  * `PlayerInput` 消費 `InputControlSession` 並新增獨立的虛擬輸入通道（不寫入實體 `keys` 以避免 `keyup`/`blur`/iOS 相容滑鼠事件覆蓋），桌面 `'pointer-lock'` 路徑逐位元維持原行為。
  * Phase 1 不更動 `TownScene`、`CareerDuelArenaScene`、`CareerArenaCombatScene` 等 10+ 個非範圍檔案，避免與上游產生合併衝突；僅由新場景 `QuickDuelScene` 率先使用 `InputControlSession`，介面同時對齊未來 Phase 2 擴展至 `Game.ts` / `TownScene`。

### 2. [Blocker] 雙拇指觸控與「背包切裝」簡化設計（解決盾弓互斥與拉弓時序）
* **程式碼現況**：
  * `src/rpg/InventoryManager.ts`（L61, L217-236）與 `src/player/Player.ts`（L950-966）規定盾牌與遠程互斥。
  * **同幀釋放射不出箭陷阱**：`Player.ts`（L966-996）在拉弓時若同一幀同時將 `isRightMouseDown = false` 與 `leftClickReleased = true`，`this.aiming` 會先歸 `false` 並清空 `bowChargeTime`，導致箭矢無法擊發。
  * `src/camera/ThirdPersonCamera.ts`（L11）寫死 `MOUSE_SENSITIVITY = 0.002` rad/px，在手機右半螢幕拖曳不足以轉身。
* **Phase 1 解決方案（作者決策 + TRIZ 轉換）**：
  * **盾／弓切換交給「背包按鈕」**：不在戰鬥 HUD 做複雜的自動卸盾或滾輪武器輪盤。觸控 HUD 放置一顆明確的**背包按鈕**，點擊即開啟復用既有 `EquipmentUI`（參考 `src/arena/ArenaEquipmentMenu.ts`，開啟時凍結戰鬥模擬並清空輸入），讓玩家在背包中自由裝備近戰武器、盾牌或弓／標槍；同時為 `#character-modal` 補齊 ≥44×44 CSS px 的 `×` 關閉按鈕並針對矮橫螢幕調整捲動高度。
  * **右側動態副動作鍵**：
    * 裝備盾牌時：顯示「**舉盾**（按住舉盾，支援同指拖曳轉視角）」。
    * 裝備弓箭時：顯示「**拉弓射擊**（單指按住即進入瞄準＋蓄力、**同指拖曳微調準星**、放開射擊且**延遲 1 幀才解除 `isRightMouseDown`** 避開 `Player.ts` 取消陷阱；拖入取消區可中止）」。
    * 裝備標槍（Pilum）時：配合 `src/player/RangedAimGate.ts`（L26-34）在投出後自動重設瞄準狀態。
  * **左搖桿＋右鏡頭＋基本鍵**：左半區浮動虛擬搖桿（外圈推滿自動觸發衝刺，復用 `src/movement/DirectionalMovement.ts:90` `getDirectionalMovementFromVector` 或虛擬通道）；右半區拖曳轉視角（套用獨立觸控靈敏度常數與開鏡降速倍率）；右側保留**攻擊**、**舉盾／拉弓（動態）**、**跳躍**三顆核心戰鬥鍵，頂部提供**背包**與**暫停／退出**按鈕。
  * **中斷防卡鍵**：以 `PointerEvent.pointerId` 嚴格隔離搖桿、鏡頭拖曳與各按鍵；`pointercancel`、`lostpointercapture`、`visibilitychange` 與轉直向時強制歸零全部觸控狀態。

### 3. [Blocker] iOS Safari Jetsam OOM（1.0–1.5 GB）與 GPU 過載防護
* **程式碼現況**：`Game.ts:521` 無條件並行預載 21 個 GLB 人形、所有坐騎（普通馬、重甲馬、5 種貓、雪豹、柯基、未壓縮 PNG 巨鷹）、高階裝備與 17 支未壓縮 WAV；`SceneRenderer.ts` 設 `maxPixelRatio = 2` + `antialias: true`（iPad Pro 13" 達 560 萬像素 × MSAA）；`Meadow.ts` 繪製 64 塊雙面草地；HUD 疊加 `backdrop-filter: blur()`；且全專案無 `webglcontextlost` 處理。
* **Phase 1 解決方案**：
  * **獨立 1v1 場景天然零多餘載入**：`QuickDuelScene` 採宣告式最小預載（參照 `src/arena/ArenaCombatPreloadPlan.ts`），**只載入玩家與 1 名步戰 AI 實際需要的 1–2 套人形與基礎武器／弓／盾**，完全不載入任何坐騎、巨鷹、貓科、柯基、重甲馬或無關語音；並使用 `createDuelArena` 程序化競技場（無 64 塊 `Meadow` 草地）。
  * 預載採有界並發（max 2–3），行動端設定 `ktx2Loader.setWorkerLimit(1)` 壓低 WASM 解碼峰值；新增 `webglcontextlost` 監聽與恢復提示。
  * 在 `src/rendering/SceneRenderer.ts` 加入行動 `RenderProfile`（依 backing store 像素上限動態限制 DPR：手機 ≤ 1.5、大平板 ≤ 1.25，行動端關閉 MSAA，移除戰鬥中 HUD 的 `backdrop-filter: blur()`）。

### 4. [Blocker / Major] 輕量 PWA（雙 Base / CI `smoke.mjs` 相容）、橫屏安全區與 iOS 音效修復
* **PWA 與 Electron 隔離**：
  * **Phase 1 明確禁止加入 357 MB 資產快取 Service Worker**（iOS Standalone 獨立視窗只需要 manifest + Apple meta tags）。
  * 透過 `vite.config.ts` 條件式 plugin 僅在 `mode !== 'desktop'` 時注入相對路徑 `manifest.webmanifest`（`start_url: "./"`, `scope: "./"`, `display: "standalone"`）與 `apple-mobile-web-app-capable` / `apple-mobile-web-app-status-bar-style` / icon，避免汙染 Electron `dist-desktop/` 與打爆 `tests/release/smoke.mjs`（`smoke:web` 與 `smoke:desktop` 皆須零 4xx、零 console error）。
* **橫屏鎖定與安全區**：
  * `src/platform/ViewportOrientationGuard.ts` 掛載於 `src/main.ts` 頂層（`z-index: 20000`，高於 `MainMenuUI: 10000` 與 `ArenaPanel: 10002`），直向時強制顯示旋轉提示、執行 `input.clear()` 並暫停 1v1 模擬。
  * `index.html` 補齊 `viewport-fit=cover`；獨立行動樣式檔（以 `html[data-input-mode="touch"]` 作用域隔離，不依賴會漏掉 852px/932px iPhone 15 Pro 橫向的 `max-width: 800px`）套用 `100dvh`、`env(safe-area-inset-*)`、`touch-action: none`、`overscroll-behavior: none`、將血條／耐力移至左上安全區、隱藏桌面按鍵提示、修正 `#main-menu-container` 短橫屏頂部裁切問題，並讓 `bindWindowResize` 監聽 `visualViewport.resize`。
* **iOS Web Audio 中斷修復**：修正 `src/audio/SoundManager.ts:153`，將原本僅檢查 `'suspended'` 的邏輯擴展為 `ctx.state !== 'running'`（涵蓋 iOS 背景切回的 `'interrupted'`），並改用常駐輕量手勢喚醒而非 `{ once: true }`。

### 5. [Major] 模擬器驗證盲區與 `tests/AGENTS.md` CI 規範
* **CI 測試約束**：Vitest 跑在純 Node 環境（禁止實例化 Three.js / `Player` / `Game`，亦禁止 layout / viewport / HUD 座標測試；全庫 ≤ 1,000 cases、單 case ≤ 100ms）。
* **驗證策略**：
  1. **純邏輯單元測試（Vitest）**：將 `PlatformCapabilities`、虛擬搖桿、多指 `pointerId` 隔離、拉弓延遲 1 幀釋放時序與 `pointercancel` 重置實作為零 DOM／零 Three.js 純 TypeScript 狀態機，納入 Vitest 契約測試。
  2. **開發期模擬器內測**：在個人 Fork 中使用桌面瀏覽器行動模擬與 Xcode iOS Simulator（並可在 `import.meta.env.DEV` 提供輕量「黏性虛擬第一指」輔助單滑鼠測試雙指操作）跑通完整 1v1 流程。
  3. **上游 PR 合併前實機冒煙**：因模擬器無法驗證真實雙拇指併發、iOS Jetsam OOM 與 A17 Pro 溫控降頻，正式提 PR 回上游前須經由 HTTPS（如 Fork GitHub Pages）於實體 iPhone 15 Pro / iPad 完成至少一次冒煙測試。

## Goals vs. Non-Goals

* **In-Scope Goals（Phase 1）**
  * 主選單提供獨立的「**快速 1v1 競技場（Quick Duel）**」入口，複用 `createDuelArena`（羅馬競技場／維京英靈殿）、`Player`、`NPC`、`ThirdPersonCamera`、`DamageRouter`、`ArrowProjectile` 與 `EquipmentUI`。
  * 支援橫向 iOS 15 Pro+ / iPad 瀏覽器與無 Service Worker 的輕量 Standalone PWA（僅 Web 建置注入，Electron 完全隔離）。
  * 全站直立模式阻擋遮罩（`z-index: 20000`，同步清空輸入與暫停 1v1 模擬）。
  * 獨立 `src/platform/` 與 `src/input/` 模組：`PlatformCapabilities`、`InputControlSession`、`PlayerInput` 虛擬輸入通道、PUBG 風格雙拇指觸控 HUD（左搖桿＋自動衝刺、右拖曳視角、攻擊、動態舉盾／拉弓鍵、跳躍、**背包按鈕**、暫停／離開鈕）與 `#character-modal` 觸控關閉按鈕。
  * `QuickDuelScene` 最小化步戰預載、`SceneRenderer` 行動 `RenderProfile`、`visualViewport` resize、`webglcontextlost` 防護與 iOS Audio `'interrupted'` 恢復。
  * 純邏輯多指觸控狀態機 Vitest 測試，且 `npm run build`、`npm run test`、`smoke:web`、`smoke:desktop` 零回歸。
* **Out-of-Scope Non-Goals（留待 Phase 2+）**
  * 從零新建全新 3D 地圖模型與碰撞佈局（直接複用現成 `DuelArena`）。
  * 改造 `Game.ts`（5,498 行）大戰場、Training Ground 行動化、改造 `BattleSetupUI.ts`（5,400 行）或更動 `BattleConfig` 驗證契約。
  * Career 生涯城鎮（`TownScene`）、四門 280 人守城戰、Defense Campaign、競技場軍團試煉、越獄。
  * 坐騎騎乘與巨鷹（Xongkoro）飛行操控、軍隊編組與列陣指令、手機端 LAN Co-op、藍牙手把（Gamepad API）。
  * 原生 App 封裝（Capacitor）與 357 MB 離線 Service Worker 資產快取。

## Alternatives Weighed

1. **從零建立一張全新 1v1 3D 地圖**
   * *Rejected after codebase audit*：專案已內建兩座純程序化、零草地開銷、自帶圍牆與雙人出生點的 `DuelArena`（`roman-colosseum`、`viking-valhalla`），重刻地圖屬於重複造輪子且無助於解決 OOM 與觸控問題。
2. **直接改造 `Game.ts` 與 `BattleSetupUI.ts` 並放寬 `BattleConfig` 驗證**
   * *Rejected by author & Goldfish review（`egm-zoom-out` / `egm-structural`）*：`Game.ts` 與 `BattleSetupUI.ts` 體積龐大且持續迭代，直接塞入行動端分支與修改驗證規則會造成高風險回歸與上游合併衝突；獨立 `QuickDuelScene` 隔離度最高。
3. **在戰鬥 HUD 設計複雜的自動卸盾／滾輪武器輪盤來解盾弓互斥**
   * *Rejected by author*：玩家透過觸控 HUD 的「背包按鈕」開啟裝備介面自行裝備盾牌或弓箭即可，直接沿用既有 `InventoryManager` 規則，無須破壞原有裝備契約。
4. **Service Worker 離線快取全量 357 MB 資產**
   * *Rejected by Goldfish review（`egm-design` / `egm-structural`）*：會觸發 iOS Cache Storage 配額上限與 `smoke.mjs` 風險；iOS Standalone 去網址列僅需條件式 Manifest + Apple Meta。
5. **封裝原生 iOS / Android App（Capacitor）或只支援外接手把（Gamepad API）**
   * *Rejected by author & Goldfish review*：Phase 1 目標為瀏覽器直開可玩，觸控是必要基礎設施。

## Key Decisions & Staging for Next Steps

* **已拍板核心決策（帶入 `/egm-draft`）**：
  1. **Phase 1 單一核心入口**：主選單新增獨立輕量步戰「快速 1v1 競技場（`QuickDuelScene`）」，複用現成 `DuelArena` 與既有戰鬥核心，Phase 1 不更動 `Game.ts` 大戰場、`BattleSetupUI` 與 `Career`。
  2. **裝備與盾弓切換**：觸控 HUD 提供「背包按鈕」開啟 `EquipmentUI`（附觸控關閉鈕與暫停模擬），右側副動作鍵依當前裝備動態顯示「舉盾」或「單指拉弓拖曳射擊（延遲 1 幀釋放瞄準）」。
  3. **行動端架構隔離與零回歸**：所有新程式碼集中於 `src/platform/`、`src/input/` 與獨立場景檔；PWA 採「無 Service Worker 的條件式 Manifest + Apple Meta（`mode !== 'desktop'`）」，Electron 完全不受影響。
  4. **效能與驗證**：`QuickDuelScene` 僅預載步戰 2 名角色與武器、套用行動 `RenderProfile` 與 iOS Audio `'interrupted'` 修復；純邏輯多指狀態機納入 Vitest，開發期在個人 Fork 以模擬器內測，發上游 PR 前補一次實體 iOS（HTTPS）冒煙測試。

* **建議上游 PR 拆分順序（供 `/egm-draft` 細化）**：
  1. **PR 1 — 平台與輸入基礎層**：`PlatformCapabilities`、`InputControlSession`、`PlayerInput` 虛擬輸入通道、純邏輯多指觸控狀態機（含 Vitest 測試）、`SceneRenderer` 行動 `RenderProfile` + `visualViewport` resize、iOS Audio `'interrupted'` 修復。
  2. **PR 2 — 行動網頁外殼與橫屏守衛**：`ViewportOrientationGuard`（掛於 `main.ts`）、條件式 Web PWA manifest（排除 `dist-desktop`）、`#character-modal` 觸控關閉按鈕與行動安全區樣式（驗證 `smoke:web` / `smoke:desktop`）。
  3. **PR 3 — 觸控 HUD 與獨立 1v1 競技場（`QuickDuelScene`）**：`TouchControlsOverlay`、`TouchCombatAdapter`、`QuickDuelScene`（複用 `createDuelArena` + 最小預載 + 背包切換 + 勝負重賽）、`MainMenuUI` 行動入口與 `MobileFeatureGate`。
