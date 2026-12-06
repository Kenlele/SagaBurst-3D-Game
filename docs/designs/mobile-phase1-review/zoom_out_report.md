# Stage 5: Initial Zoom Out Review Report

*   **Target:** `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` (`L1–L489`)
*   **Date:** 2026-12-06
*   **Goldfish Context:** `ai_share/AGENTS.md`, `ai_share/ARCHITECTURE.md`, `tests/AGENTS.md`

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-zoom-out` | completed |
| `egm-inventive-catalyst` | completed |

---

## Prioritized Findings (Blocker → Major → Nit)

### 1. `HumanoidAssetRegistry.preloadFactions` 與既有階級資產契約衝突，會導致 `Player` / `NPC` 建構直接拋錯 — Severity: 🔴 Blocker
*   **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
*   **Affected Scope:** `L185–196`, `L279`, `L379–385`, `L431–433`, `L445`
*   **Codebase Evidence:** `src/world/HumanoidAssetRegistry.ts` (L231–236, L1054–1068, L1258–1261)、`src/player/Player.ts` (L311–312, L380–395)、`src/world/NPC.ts` (L1022–1036)、`src/combat/OrdinarySoldierProfile.ts` (L14–16)
*   **Discrepancy Description:**
    *   設計提議新增 `preloadFactions(factions)`，只呼叫 `loadTemplate` 載入 `ORDINARY_HUMANOID_ASSETS`（T3 模板）至 `this.templates`。
    *   但實際上：(1) `HumanoidAssetRegistry.ready` 要求同時載齊 `viking`、`roman` 及全部 4 套 `TIERED_ORDINARY_HUMANOID_ASSETS`，`Player._buildMesh` 與 `NPC` 建構子皆檢查全域 `ready`，缺任一套會直接 `throw Error`；(2) `Player` 預設 `visualTier = 2` 且 `QuickDuelConfig` 支援 `opponentTier: 1 | 2 | 3`，依 `resolveHumanoidAssetId()` 規則 T1/T2 實際讀取 `this.assets` 的 `roman-t1/t2`、`viking-t1/t2`，而非 `this.templates`；(3) `preloadFactions` 與既有 `loadAll()` 缺乏共用 in-flight Promise 去重，且無法被 Phase 2 的 `Game.create()` 複用。
*   **Rationale & Recommendation:**
    *   改為宣告式 `HumanoidAssetRegistry.preloadRequired(specs, maxConcurrency)`（以既有 `resolveHumanoidAssetId(spec)` 推導實際所需的 1–2 套模板鍵並共用 in-flight 去重 Map），搭配細粒度就緒檢查 `isReadyFor(...)` 供 `Player` / `NPC` 驗證自身所需模板而非全域 `ready`。如此無論選 T1/T2/T3，1v1 皆嚴格只載 3–6 個 GLB 且符合階級外觀契約。

---

### 2. `TouchCombatAdapter` 以跨幀計數（`pendingReleaseRightFrames = 1`）釋放右鍵存在時序自相矛盾與脆弱耦合 — Severity: 🟡 Major
*   **Reviewer Lens:** `egm-inventive-catalyst`, `egm-zoom-out`
*   **Affected Scope:** `L110–116`, `L156–168`, `L341`, `L343–363`, `L448`, `L465`
*   **Codebase Evidence:** `src/player/Player.ts` (L883, L934, L961–996)、`src/player/RangedAimGate.ts` (L26–34)
*   **Discrepancy Description:**
    *   設計將觸控邏輯拆成 `TouchStateMachine` 與 `TouchCombatAdapter` 兩層，並以 `pendingReleaseRightFrames = 1` 搭配每幀 `tick()` 延遲 1 幀釋放 `virtualRightButton`。
    *   文件 L448 寫明每幀依序推進 `TouchCombatAdapter.tick()`、`Player`——若 `pointerup` 發生在兩幀之間，下一幀 `tick()` 先於 `Player.update()` 執行，當幀就會先把 `virtualRightButton` 清成 `false`，直接觸發 `Player.ts` 清空 `bowChargeTime` 導致吞箭；且拆分兩層對單一消費者 `TouchControlsOverlay` 徒增狀態同步面。
*   **Rationale & Recommendation:**
    *   **TRIZ 消費驅動反轉（Inversion）**：在 `PlayerInput` 實作消費驅動的虛擬右鍵鎖存（`releaseVirtualRangedOnConsume('leftRelease' | 'leftClick')`）——當 `Player.ts:978/985`（或 L883）實際呼叫 `consumeLeftClickRelease()` / `consumeLeftClick()` 時自動清除 `_virtualRightButtonDown = false`（`clear()` 亦清除鎖存）。完全移除 `pendingReleaseRightFrames` 與 `TouchCombatAdapter.tick()`，不依賴迴圈順序也不改 `Player.ts` 戰鬥邏輯；同時可將 `TouchStateMachine` 與 `TouchCombatAdapter` 合併為單一純 TS 模組（如 `TouchInputController.ts`）。

---

### 3. `QuickDuelScene` 重複造輪子且遺漏既有競技場核心元件（`ArenaChaseRoute`、`UNIT_PRESETS`、`ArenaPanel`、`CombatTargetHud`） — Severity: 🟡 Major
*   **Reviewer Lens:** `egm-zoom-out`
*   **Affected Scope:** `L174`, `L185`, `L195–199`, `L428–433`, `L440–449`
*   **Codebase Evidence:** `src/arena/DuelArenaChase.ts` (L54–143)、`src/arena/CareerDuelArenaScene.ts` (L458–471)、`src/battle/UnitPresetCatalog.ts` (L90–102, L170–182)、`src/combat/OrdinarySoldierProfile.ts` (L10–12)、`src/arena/CareerArenaSession.ts` (L59–93 `ArenaPanel`)、`src/ui/CombatTargetHud.ts`
*   **Discrepancy Description:**
    *   `QuickDuelScene` 僅規劃 `NavigationWorld` 而遺漏 `ArenaChaseRoute` + `ArenaSupportTracker`；在 `roman-colosseum`（看台階梯）與 `viking-valhalla`（王座高台）中，若玩家走上階梯，AI 會卡在平地無法追擊。
    *   `QuickDuelConfig` 另寫 `quickDuelOpponentLoadout` 定義對手 T1–T3 裝備與 HP，重複 `UNIT_PRESETS` 與 `OrdinarySoldierProfile`；結果／暫停面板與血條亦重複既有零 Career 依賴的 `ArenaPanel` 與 `CombatTargetHud`。
*   **Rationale & Recommendation:**
    *   對手裝備直接讀 `UNIT_PRESETS`（`roman_heavy_infantry` / `viking_berserker`）的 `tierLoadouts[tier]`、HP 交由 `NPC` 既有 `OrdinarySoldierProfile`；`QuickDuelScene` 明確複用 `ArenaChaseRoute`、`ArenaSupportTracker`、`ArenaPanel` 與 `CombatTargetHud`。

---

### 4. `src/main.ts` 啟動自動恢復會繞過 `MobileFeatureGate`，且頂層靜態引入全量桌面巨石模組 — Severity: 🟡 Major
*   **Reviewer Lens:** `egm-inventive-catalyst`
*   **Affected Scope:** `L13`, `L89–90`, `L131–133`, `L298–304`, `L451–457`
*   **Codebase Evidence:** `src/main.ts` (L1–40, L405–475, L554–560)
*   **Discrepancy Description:**
    *   `MobileFeatureGate` 僅守衛 `MainMenuUI` 卡片，但 `main.ts` 的 `bootstrap()` 在呼叫 `showHome()` 前會自動恢復 `careerResume`、`savedCampaign`、`savedConfig`、`requestedCampaignSetup`；帶有殘留存檔或使用 `?touch=1` 測試時，行動端會直接跳進桌面限定的 `Game.ts` / `TownScene` 而卡死。
    *   `main.ts` 頂層靜態 `import` 整包 5,498 行 `Game.ts`、5,400 行 `BattleSetupUI` 與 `CareerTownEntry`，使行動端首開仍須下載並解析完整桌面 JS/CSS 依賴圖。
*   **Rationale & Recommendation:**
    *   將觸控模式啟動守衛上移至 `main.ts` `bootstrap()`（行動模式保留存檔不刪除，但略過非開放模式的自動恢復，直接落至 `showHome()`）；並對 `QuickDuel*` 與桌面模式（`Game` / `BattleSetupUI` / `CareerTownEntry`）採用動態 `import()` 切分 chunk。

---

### 5. `InputControlSession.ts` 與 `MobileFeatureGate.ts` 過度抽象（YAGNI） — Severity: 🟡 Major
*   **Reviewer Lens:** `egm-zoom-out`
*   **Affected Scope:** `L105–116`, `L131–133`, `L139–154`, `L298–304`, `L305–334`, `L451–456`
*   **Codebase Evidence:** `src/player/PlayerInput.ts` (L19–48)、`src/ui/MainMenuUI.ts` (L1–72)
*   **Discrepancy Description:**
    *   Phase 1 只有新建的 `QuickDuelScene` 一個場景使用觸控模式，卻為推測性的 Phase 2 提前抽出獨立多型模組 `InputControlSession.ts` 並在 `PlayerInput` 新增 8 個平行虛擬方法＋額外 `Player.ts` 跳躍欄位。
    *   `MobileFeatureGate.ts` 僅服務 72 行的 `MainMenuUI.ts`，將按鈕 ID 與中文標題拆散在兩個目錄。
*   **Rationale & Recommendation:**
    *   移除 `InputControlSession.ts`，在 `PlayerInput` 以最小選項（`{ touchMode?: boolean }` + `setTouchActive(active)`）與精簡虛擬注入（跳躍沿用 `keys['Space']`）實現；`MobileFeatureGate` 邏輯內聚至 `MainMenuUI.ts`（或單一輕量設定表同時服務 `main.ts` 與 `MainMenuUI.ts`）。

---

### 6. 全域 `KTX2Loader` Worker 突變錯置於單一場景，且 `SceneRenderer` 像素比上限未隨動態 Resize 更新 — Severity: 🟡 Major
*   **Reviewer Lens:** `egm-zoom-out`, `egm-inventive-catalyst`
*   **Affected Scope:** `L190`, `L202–207`, `L261`, `L364–378`, `L444–445`
*   **Codebase Evidence:** `src/world/RuntimeGltfLoader.ts` (L10–46)、`src/rendering/SceneRenderer.ts` (L5, L43–48)
*   **Discrepancy Description:**
    *   在 `QuickDuelScene.create()` 呼叫 `configureSharedKtx2WorkerLimit(1)` 會突變全頁單例 `sharedKtx2`，若單例已初始化或切換場景將造成跨場景副作用。
    *   `resolveRenderProfile` 僅在建構期計算一次 `pixelRatio`，`bindWindowResize` 未隨旋轉或 iPad Split View 展開重算（例如從窄 Split View 拉開至 1366×1024 會使 backing store 飆升至 ~3.15M px，突破 1.6M px 紅線）；且 `webglcontextlost` 呼叫了 `preventDefault()` 卻僅做被動全頁刷新按鈕，未嘗試就地以保留的 `QuickDuelConfig` 重建場景。
*   **Rationale & Recommendation:**
    *   KTX2 worker 上限改於 `RuntimeGltfLoader.ts` 首次建構單例時（或 `main.ts` bootstrap）依平台能力一次決定。
    *   在 `bindWindowResize` 支援依最新視口尺寸同步重設 `pixelRatio`（或觸控端採簡潔固定常數上限並於實機驗證），並在 `webglcontextlost` 優先支援就地釋放重建，失敗才退回重載提示。

---

### 7. `Technical Plan` 與 `Detailed Implementation Plan` 內容大幅重複且過早陷入實作細節 — Severity: 🟢 Nit
*   **Reviewer Lens:** `egm-zoom-out`
*   **Affected Scope:** `L121–217` vs. `L284–468`
*   **Discrepancy Description:** `Technical Plan` 寫入大量像素常數、方法簽章、武器 ID 與內部欄位名，與 `Detailed Implementation Plan` 重複率高，後續修改易不同步。
*   **Rationale & Recommendation:** `Technical Plan` 收斂至高階模組責任與資料流，具體常數、簽章與清單單一留存於 `Detailed Implementation Plan`。

---

### 8. `SoundManager` `preloadOnStart: boolean` 二元開關導致首擊音效延遲 — Severity: 🟢 Nit
*   **Reviewer Lens:** `egm-inventive-catalyst`
*   **Affected Scope:** `L208–210`, `L386–390`, `L446`
*   **Codebase Evidence:** `src/audio/SoundManager.ts` (L142–186)
*   **Discrepancy Description:** 設為 `false` 時首次揮砍／射箭／命中會非同步 `fetch + decodeAudioData`，造成數百毫秒首擊延遲。
*   **Rationale & Recommendation:** 改為 `preloadAssets?: readonly AudioAsset[]`（預設全量 17 支），`QuickDuelScene` 僅預載步戰核心 3 支音效（`['swordHit', 'bowRelease', 'projectileImpact']`）。

---

### 9. 正式 `TouchControlsOverlay` 混入 DEV `Alt` 黏性指邏輯，且 `vite.config.ts` 自製 `serve` middleware 偏重 — Severity: 🟢 Nit
*   **Reviewer Lens:** `egm-zoom-out`
*   **Affected Scope:** `L178`, `L211–215`, `L392–398`, `L426`, `L484`
*   **Discrepancy Description:** 正式觸控元件混入 `import.meta.env.DEV` 特判；9 行 `vite.config.ts` 同時實作 bundle emitter + dev middleware + HTML transform 維護成本偏高。
*   **Rationale & Recommendation:** 移出正式元件內的 `Alt` 黏性指分支；評估是否僅保留 `mode !== 'desktop'` 的 `transformIndexHtml` 條件注入。
