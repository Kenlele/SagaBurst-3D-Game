# Stage 8: Intermediate Zoom Out Review Report

*   **Target:** `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` (`L1–L489`)
*   **Date:** 2026-12-06
*   **Baseline:** `/Users/yonglinlai/Desktop/saga/zoom_out_report.md`
*   **Reviewer:** `egm-zoom-out` (`completed`)
*   **Gate Status:** **Not Ready for Stage 9**（Stage 5 全數 9 項問題尚未寫入 `TargetFile`，另新增識別 3 項 🟡 Major 與 2 項 🟢 Nit 架構簡化／複用缺口）。

---

## Blocker

### 1. [Stage 5 Open] `HumanoidAssetRegistry.preloadFactions` 與既有階級資產契約衝突
*   **Affected Scope:** `L185–196`, `L279`, `L379–385`, `L431–433`, `L445`
*   **Simplicity Rationale:** `TargetFile` 仍保留僅載入 `ORDINARY_HUMANOID_ASSETS` 至 `this.templates` 的 `preloadFactions`。實作中 `HumanoidAssetRegistry.ready` 檢查全域模板（含 4 套 `TIERED_ORDINARY_HUMANOID_ASSETS`），且 `Player`（預設 T2）與 `QuickDuelConfig`（`opponentTier: 1 | 2 | 3`）透過 `resolveHumanoidAssetId()` 讀取 `this.assets` 的 `roman-t1/t2`、`viking-t1/t2`。未改為宣告式 `preloadRequired(specs, maxConcurrency)` + 細粒度就緒檢查前，建構角色會直接拋錯。

---

## Major

### 2. [Stage 5 Open] `TouchCombatAdapter` 跨幀延遲釋放與雙層拆分過度設計
*   **Affected Scope:** `L110–116`, `L156–168`, `L341`, `L343–363`, `L448`, `L465`
*   **Simplicity Rationale:** 仍維持 `TouchStateMachine` + `TouchCombatAdapter` 雙層與 `pendingReleaseRightFrames = 1` + `tick()`，且 L448 迴圈順序（`tick()` 先於 `Player`）會提前清掉 `virtualRightButton` 導致吞箭。應改由 `PlayerInput` 消費驅動清除虛擬右鍵，並合併兩層為單一純 TS 控制器。

### 3. [Stage 5 Open] `QuickDuelScene` 遺漏既有競技場導航與兵種資料來源
*   **Affected Scope:** `L174`, `L185`, `L195–199`, `L428–433`, `L440–449`
*   **Simplicity Rationale:** 仍只規劃 `NavigationWorld`（缺 `ArenaChaseRoute` + `ArenaSupportTracker`，玩家上階梯即卡死 AI），且在 `QuickDuelConfig` 另寫 `quickDuelOpponentLoadout` 重複 `UNIT_PRESETS` 與 `OrdinarySoldierProfile`，亦未複用既有零 Career 依賴的 `ArenaPanel`。

### 4. [Stage 5 Open] `src/main.ts` 啟動自動恢復繞過門禁且靜態引入全量桌面模組
*   **Affected Scope:** `L13`, `L89–90`, `L131–133`, `L298–304`, `L451–457`
*   **Simplicity Rationale:** `bootstrap()` 在 `showHome()` 前會自動恢復既有存檔進入 `Game.ts`／`TownScene`，且頂層靜態引入 5,498 行 `Game.ts` 與 5,400 行 `BattleSetupUI`。應於 `bootstrap()` 守衛行動端自動恢復並對桌面／QuickDuel 入口採動態 `import()`。

### 5. [Stage 5 Open] `InputControlSession.ts` 與 `MobileFeatureGate.ts` 屬 YAGNI 過度抽象
*   **Affected Scope:** `L105–116`, `L131–133`, `L139–154`, `L298–304`, `L305–334`, `L451–456`
*   **Simplicity Rationale:** Phase 1 僅 `QuickDuelScene` 一個場景使用觸控，卻提前抽出多型 `InputControlSession` 與 8 個平行虛擬輸入方法（含額外 `Player.ts` 跳躍欄位），並為 72 行 `MainMenuUI.ts` 另拆 `MobileFeatureGate.ts`。應以 `PlayerInput` 最小選項與單一輕量設定表取代。

### 6. [Stage 5 Open] `KTX2Loader` 單例突變錯置於單一場景且 Resize 未重算像素上限
*   **Affected Scope:** `L190`, `L202–207`, `L261`, `L364–378`, `L444–445`
*   **Simplicity Rationale:** 於 `QuickDuelScene.create()` 呼叫 `configureSharedKtx2WorkerLimit(1)` 會污染全域 `sharedKtx2` 單例；`SceneRenderer.bindWindowResize` 僅更新尺寸未重算 `pixelRatio`，iPad Split View 展開或旋轉時會突破 1.6M px 紅線。

### 7. [New] `MOBILE_PHASE1_MODES` 開放 `reference`（`BattleReferenceUI`）屬 YAGNI 且遺漏行動端版面適配
*   **Affected Scope:** `L90`, `L131–133`, `L298–304`, `L425`, `L455`（`BattleReferenceUI.ts:20-36, 82-120`、`battle-setup.css:2-46`）
*   **Simplicity Rationale:** CUJ 1–4 與 Goals 完全未涵蓋圖鑑頁，且其內容主要為 Non-Goals 的 T4/T5 英雄、坐騎與大戰場數值。該頁有短橫屏頂部裁切與 `.setup-back-btn` 過小問題。Phase 1 行動端應僅開放 `quick-duel`（亦可省去獨立 `MobileFeatureGate.ts`）。

### 8. [New] 戰鬥 HUD 規劃與既有系統重疊（雙重玩家血條）且遺漏統一投射物查詢元件
*   **Affected Scope:** `L173–175`, `L197`, `L446–448`（`index.html:85-93, 982-1015, 1051-1059`、`CombatTargetHud.ts`、`Player.ts:916-920`、`ARCHITECTURE.md:86`）
*   **Simplicity Rationale:** 左上保留 `#vital-bars` 又在中上自建「雙方血條」造成 393px 矮橫屏重複顯示兩份玩家血條並重造 `#enemy-hud`；且遺漏架構契約指定的 `ProjectileContactQuery`、`ProjectileAdmission` 與 `Player.ts:918` 桌面字樣解耦。建議直接複用 `#vital-bars`（玩家）＋ `CombatTargetHud`（對手）＋ `QuiverUI`＋ `DamageNumbers`＋ `ProjectileContactQuery`。

### 9. [New] `ArenaEquipmentMenu` 重複攔截觸控且 `TouchControlsOverlay` `z-index: 1200` 反壓在 `#character-modal`（`1001`）之上
*   **Affected Scope:** `L177`, `L413–425`（`ArenaEquipmentMenu.ts:11-43`、`index.html:31-39`）
*   **Simplicity Rationale:** `index.html:38` 定義 `#hud:has(#character-modal.visible) { z-index: 1001; }`，`TouchControlsOverlay` 設為 `1200` 會蓋住裝備視窗；且開啟 modal 時已隱藏觸控覆蓋層，不需在共用的 `ArenaEquipmentMenu` 重複加 capture 觸控攔截。應將觸控層 `z-index` 置於 `1001` 以下（例如 `900`）。

---

## Nit

### 10. [Stage 5 Open] `Technical Plan` 與 `Detailed Implementation Plan` 大幅重複且過早陷入實作細節
*   **Affected Scope:** `L121–217` vs. `L284–468`

### 11. [Stage 5 Open] `SoundManager` `preloadOnStart: boolean` 二元開關會造成首擊音效延遲
*   **Affected Scope:** `L208–210`, `L386–390`, `L446`

### 12. [Stage 5 Open] 正式 `TouchControlsOverlay` 混入 DEV `Alt` 黏性指邏輯，且 `vite.config.ts` 自製 middleware 偏重
*   **Affected Scope:** `L178`, `L211–215`, `L392–398`, `L426`, `L484`

### 13. [New] 虛擬移動先轉世界向量再反算 `getDirectionalMovementFromVector` 屬多餘轉換
*   **Affected Scope:** `L154`, `L338–339`（`Player.ts:1029-1051`、`DirectionalMovement.ts:48-138`）
*   **Simplicity Rationale:** 搖桿輸出 `(x, y)` 已在攝影機空間，先轉世界向量再反算方向政策多餘且易因 `facing` 傳入角色朝向而與桌面側移／倒退倍率分歧。

### 14. [New] 背包卸盾與遠程啟用的契約描述與 `InventoryManager` 實際行為未對齊
*   **Affected Scope:** `L57`, `L163`, `L356`（`InventoryManager.ts:61, 217-224, 246-250`、`Player.ts:930`）
*   **Simplicity Rationale:** `InventoryManager.equipWeapon(bow)` 會自動卸盾並開啟 `rangedEnabled = true`，單獨 `unequipShield()` 不會重啟 `rangedEnabled`；副動作鍵模式應嚴格檢查 `rangedEnabled && equippedRanged && !equippedShield`。
