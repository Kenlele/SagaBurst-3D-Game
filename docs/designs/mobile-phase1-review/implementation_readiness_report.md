# Stage 9: Implementation Readiness Review Report

* **Target:** `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` (`DetailedRange: L284–L489`)
* **Date:** 2026-12-06
* **Verdict:** **FAIL (Not Implementation-Ready)** — 4 Blockers, 11 Majors, 8 Nits（直接依現版實作將於角色建構期拋錯、`Player.ts` 編譯失敗、100% 吞箭／誤觸近戰，且存在多處契約缺口與未校準驗證宣稱）。

## Reviewer Status

| Reviewer | Standard | Status | Raw Counts |
| :--- | :--- | :--- | :--- |
| `egm-implementation-readiness` | `implementation-readiness-standard.md` | `completed` | 4 Blocker, 9 Major, 4 Nit |
| `egm-codebase-details` | `implementation-readiness-standard.md` | `completed` | 4 Blocker, 6 Major, 4 Nit |
| `egm-style` | None | `completed` | 0 Blocker, 7 Major, 5 Nit |

---

## 🔴 Blocker

### IR-B1. `HumanoidAssetRegistry.preloadFactions` 必然於建構 `Player` / `NPC` 時拋錯，且遺漏修改 `src/world/NPC.ts`
* **Sources:** `egm-implementation-readiness` (B1), `egm-codebase-details` (B1)
* **Affected Scope:** Item 10 (`L379–384`), Item 5 (`L335–341`), Item 17 (`L431–433`), Item 19 (`L445–446`), Target Scope (`L288–468`)
* **Codebase Evidence:**
  * `src/world/HumanoidAssetRegistry.ts:1065-1068`: `ready` 要求 `'viking'` 與 `'roman'` 皆在 `this.templates` **且** 全部 4 套 `TIERED_ORDINARY_HUMANOID_ASSETS`（`roman-t1/t2`, `viking-t1/t2`）皆在 `this.assets`。
  * `src/player/Player.ts:380, 390-395, 403` 與 `src/world/NPC.ts:1032-1036, 1045` 皆以全域 `HumanoidAssetRegistry.ready` 為守衛，為 `false` 即直接 `throw`。Item 10 跳過 4 套階級資產必然導致 `ready === false` 並 100% 崩潰。
  * `src/player/Player.ts:312` 預設 `visualTier = 2`，`QuickDuelConfig` 亦支援 `opponentTier: 1 | 2 | 3`；`resolveHumanoidAssetId()`（`HumanoidAssetRegistry.ts:231-236` → `OrdinarySoldierProfile.ts:14-16`）將 T1/T2 導向 `this.assets.get('<faction>-t1|t2')`（非 `this.templates`）。僅載入 `ORDINARY_HUMANOID_ASSETS[faction]` 至 `this.templates` 會在 `createCharacterInstance`（`L1259-1261`）拋錯。
  * `src/world/NPC.ts` 未列於 Target Files。
* **Required Fix:**
  1. 以階級感知預載介面取代 `preloadFactions`（如 `preloadOrdinaryTargets(targets: readonly { faction: CharacterFaction; tier: OrdinarySoldierTier }[], maxConcurrency = 2)`），T3 載入 `this.templates`、T1/T2 呼叫 `preloadAsset(TIERED_ORDINARY_HUMANOID_ASSETS[...])` 載入 `this.assets`（跳過已快取項目）。
  2. 於 `HumanoidAssetRegistry` 新增細粒度就緒檢查（如 `isVisualReady(config, assetId?)`）。
  3. 將 `src/world/NPC.ts` 納入 Target Files，並將 `Player.ts`（`L380, 390, 395, 403`）與 `NPC.ts`（`L1032, 1045`）改查 `isVisualReady(...)`。
  4. 於 Item 17 / Item 19 明確定義玩家的 `OrdinarySoldierTier`（例如固定 `3` 或與 `opponentTier` 一致），並將雙方 `{ faction, tier }` 傳入預載。

### IR-B2. `QuickDuelScene` 主迴圈順序提前清掉虛擬右鍵，導致 100% 吞箭且標槍誤觸近戰揮擊，並造成 1 幀瞄準延遲
* **Sources:** `egm-implementation-readiness` (B2), `egm-codebase-details` (B2)
* **Affected Scope:** Item 7 (`L359–360`), Item 19 (`L448`)
* **Codebase Evidence:**
  * `L448` 將每幀順序定為 `TouchCombatAdapter.tick()` → `Player` → `ThirdPersonCamera` → `NPC`。
  * 瀏覽器 `pointerup` 觸發於兩次 `requestAnimationFrame` 之間。若 Frame N 先執行 `TouchCombatAdapter.tick()`，`pendingReleaseRightFrames` 立刻 `1 -> 0` 並執行 `setVirtualRightButton(false)`。隨後 `Player.update()`（`src/player/Player.ts:961-1016`）看到 `rightMouseDown === false`：弓箭直接清空 `bowChargeTime` 永遠不進入 `_startBowRelease()`（`L986`）；標槍則落入非瞄準 `else` 分支消耗 `consumeLeftClick()`（`L999`）觸發近戰揮砍。
  * `Player` 先於 `ThirdPersonCamera` 亦違反既有競技場順序（`CareerDuelArenaScene.ts:388-395`、`DuelArenaPreview.ts:157-164`），使玩家使用上一幀的 `cameraYaw` 與 `aimPoint`。
* **Required Fix:**
  1. 於 Item 19（`L448`）強制規定每幀順序：`ThirdPersonCamera.update()` → `Player.update()` → `TouchCombatAdapter.tick()`（或改由 `PlayerInput` 消費驅動清除虛擬右鍵）→ `TouchStateMachine.setAiming(player.isRangedAimViewActive)` → `NPC` / 投射物 / `DamageRouter` / HUD。
  2. 於 Item 7 明確規定：當 `pendingReleaseRightFrames > 0` 期間收到新的 `secondary` 按下時必須歸零 `pendingReleaseRightFrames = 0`；且 `bow`/`pilum` 蓄力中按 `attack` 鍵須忽略，避免覆寫 `virtualLeftButton`。

### IR-B3. `PlayerInput` 與 `Player.ts` 虛擬跳躍／左鍵契約不一致，將導致 TypeScript 編譯失敗與行為未定義
* **Sources:** `egm-implementation-readiness` (B3), `egm-codebase-details` (B3), `egm-style` (M1)
* **Affected Scope:** Item 4 (`L322–333`), Item 5 (`L338–340`); cross-check `L146, L153`
* **Codebase Evidence:**
  * Item 5（`L340`）讀取 `input.isVirtualJump`，但 Item 4（`L324–333`）僅宣告 `setVirtualJump(down: boolean): void` 而漏掉唯讀 getter `isVirtualJump: boolean`；且 `L153` 又宣稱 `keys['Space']` 合併虛擬跳躍，與 `L146` / `L324` / `L340` 互相矛盾。
  * Item 5（`L338`）指稱擴充 `input` 型別於 `L1032–1058` 且僅補 `getVirtualMove?`。實際 `Player.update` 的 `input` 參數型別在 `src/player/Player.ts:869`，跳躍判斷在 `L1235`（步戰）與 `L1193`（騎乘）；缺少 `isVirtualJump?: boolean` 在 `strict: true` 下必然 `tsc` 失敗。
  * `src/player/PlayerInput.ts:22` 的 `isLeftMouseDown` 為可寫欄位，且 `consumeLeftGesture()`（`L141-144`）會重置它。Item 4 未規範拆分 `_physicalLeftButtonDown` / `_virtualLeftButtonDown` 的 `get/set` 寫法、`consumeLeftGesture()` 同步清理虛擬左鍵、`requestPointerLock()` 委派 `session.acquire()` 與 `dispose()` 生命週期。
* **Required Fix:**
  1. 在 Item 4 明確宣告 `get isVirtualJump(): boolean`（`clear()` 歸零）、`isLeftMouseDown` 改為合併 `_physicalLeftButtonDown || _virtualLeftButtonDown` 的 `get/set`、更新 `consumeLeftGesture()` 清除虛擬左鍵邊緣與狀態、`requestPointerLock(el?)` 委派 `session.acquire(el)`、`dispose()` 取消訂閱並在預設內部建立 `session` 時銷毀它（同時移除 `PlayerInput.ts:118-120` 重複的 `pointerlockchange` 監聽）。
  2. 在 Item 5 更正行號為 `L869`（型別同時補 `getVirtualMove?` 與 `readonly isVirtualJump?: boolean`）與 `L1235`（`input.keys['Space'] || input.isVirtualJump`），並修正 `L153` 移除 `keys['Space']` 合併敘述。

### IR-B4. `EquipmentUI` / `ArenaEquipmentMenu` 缺少 `session` 與回呼接線，且 `TouchControlsOverlay` `z-index: 1200` 反蓋住 `#character-modal`（`1001`）
* **Sources:** `egm-implementation-readiness` (B4), `egm-codebase-details` (B4)
* **Affected Scope:** Item 4 (`L322–333`), Item 15 (`L413–417`), Item 16 (`L422–424`), Item 19 (`L447`)
* **Codebase Evidence:**
  * `src/arena/ArenaEquipmentMenu.ts:11-26` 建構子沒有 `session`、`onEquipChanged` 或 `onVisibilityChange` 參數，且寫死 `() => input.clear()` 給 `EquipmentUI.open`；`InventoryManager` 亦無事件機制，導致 `L447`（「於 `InventoryManager` 換裝後同步呼叫 `overlay.setSecondaryMode(...)`」）與 `L417`（「若 `session.requiresPointerLock === false`」）皆無對應接線。
  * `L416` 未明定 `onClose` 是傳入 `EquipmentUI.constructor` 還是 `open()`，也未規定既有呼叫端（`Game.ts`、`TownScene.ts`）未傳入時維持 `this.close()`。
  * `ArenaEquipmentMenu.ts:31-37` 的 `window` capture 監聽僅用 `stopImmediatePropagation()`，無法阻擋傳遞給子節點的觸控事件；須改用 `stopPropagation()` + `preventDefault()` 阻擋 `#character-modal` 以外的 `pointerdown` / `touchstart`。
  * `index.html:38, 588` 將 `#hud:has(#character-modal.visible)` 與 `#character-modal` 設為 `z-index: 1001`，低於 Item 16（`L422`）`TouchControlsOverlay` 的 `z-index: 1200`，一旦透過 `Tab`/`I` 開啟或可見度未同步，觸控層會蓋住裝備彈窗。
* **Required Fix:**
  1. `EquipmentUI` 建構子新增 `onCloseRequest?: () => void`，點擊 `#character-modal-close` 時呼叫 `onCloseRequest ? onCloseRequest() : this.close()`。
  2. `ArenaEquipmentMenu` 新增選填參數 `options?: { session?: InputControlSession; onEquipChanged?: () => void; onVisibilityChange?: (visible: boolean) => void }`，統一處理開關時的 `session.release('equipment')` / `session.acquire(canvas)`、換裝回呼轉發與外部觸控阻擋。
  3. 將 `TouchControlsOverlay` 的 `z-index` 降至 `1001` 以下（例如 `900` 或 `950`），或於 `touch-controls.css` 明確提高 `#hud:has(#character-modal.visible)` 至 `1300`。

---

## 🟡 Major

### IR-M1. `TouchCombatAdapter.resolveSecondaryMode` 未檢查 `shieldEnabled` / `rangedEnabled` 與 `equippedRanged` fallback，卸盾後將與 `Player.ts` 不同步
* **Sources:** `egm-implementation-readiness` (M1), `egm-codebase-details` (M1)
* **Affected Scope:** Item 7 (`L356`), Item 19 (`L447`)
* **Codebase Evidence:** `InventoryManager.unequipShield()`（`src/rpg/InventoryManager.ts:246-250`）清掉 `equippedShieldId` 但不會設 `rangedEnabled = true`，而 `equippedRanged`（`L95-97`）在未裝備時會 fallback 回 `elven_runebow`。`Player.ts:930, 950, 961` 嚴格檢查 `shieldEnabled !== false` 與 `rangedEnabled !== false`。
* **Required Fix:** 明確固定 `resolveSecondaryMode(inv: Pick<InventoryManager, 'shieldEnabled' | 'equippedShield' | 'rangedEnabled' | 'selectedRanged'>): TouchSecondaryMode`：`inv.shieldEnabled && inv.equippedShield` → `'shield'`；否則若 `inv.rangedEnabled && inv.selectedRanged` → `inv.selectedRanged.animationKind === 'pilum' ? 'pilum' : 'bow'`；否則 `'none'`。

### IR-M2. `TouchStateMachine` 缺少公開 API、開鏡狀態輸入、取消區幾何閾值、單指 `pointercancel` 範圍與 `pilum` 取消規則
* **Sources:** `egm-implementation-readiness` (M2), `egm-codebase-details` (M6.3), `egm-style` (M2, M7)
* **Affected Scope:** Item 6 (`L343–351`), Item 7 (`L360`), Item 22 (`L465`); cross-check `L176`
* **Evidence:**
  1. 未定義方法名稱、如何輸入 `isAiming`（28° FOV）切換 `TOUCH_LOOK_SCALE = 2.8` / `TOUCH_AIM_LOOK_SCALE = 1.25`，亦未說明兩常數所乘之基準單位（CSS px 位移，供既有 `0.002 rad/px` 換算）。
  2. `L350` 寫「如向左／向上偏離超過閾值」把取消區幾何、像素閾值、是否可拖回恢復及取消中是否抑制鏡頭位移留給實作者猜測；`L360` 亦遺漏 `pilum` 的拖曳取消（與 `L176` 衝突）。
  3. `L351` 合併敘述單指 `pointercancel` 與全域 `reset()`，無法確定單指 `pointercancel` 是只清該指標槽位還是清空全指（與 `L465` 表述也不一致）。
* **Required Fix:** 明定 `TouchStateMachine` 完整公開介面（`handlePointerDown/Move/Up/Cancel`, `setAiming`, `consumeLookDelta`, `reset`, `snapshot`）、精確取消條件（例如相對起點 `dx <= -48 || dy <= -48`，放開前移出可恢復、取消區內抑制 look delta）、`pilum` 取消不觸發投擲、以及 `pointercancel`（僅清該 `pointerId` vs 全清）與 `reset()` 的明確規則並與 `L465` 對齊。

### IR-M3. `Player.ts` 虛擬移動缺少 `forward` 變數對應、死區歸 `null` 規則與類比速度決定
* **Sources:** `egm-implementation-readiness` (M3), `egm-codebase-details` (M6.2, N1)
* **Affected Scope:** Item 4 (`L325–326`), Item 5 (`L339`)
* **Evidence:** `Player.ts:1029-1058` 的攝影機前向量變數名為 `forward`（沒有 `facing`）。此外未規定 `setVirtualMove(0, 0, false)` 是否存回 `null`（避免遮蔽鍵盤 WASD），亦未定死搖桿推幅採類比倍率（`Math.min(1, Math.hypot(x, y))`）或單位正規化速度。
* **Required Fix:** 明定 `setVirtualMove(0, 0, false)` 設為 `null`；`Player.ts` 以 `forward` 傳入 `getDirectionalMovementFromVector(forward, moveDir)`，並明確選定正規化速度或類比推幅縮放。

### IR-M4. `QuickDuelConfig` 裝備池階級／雙手標示與 `WeaponDatabase.ts` 矛盾，且缺少 T1–T3 對手配置與完整背包塞入步驟
* **Sources:** `egm-implementation-readiness` (M4), `egm-codebase-details` (M2)
* **Affected Scope:** Item 17 (`L428–433`), Item 19 (`L446`), Item 22 (`L467`); cross-check `L191–193`
* **Codebase Evidence:**
  1. `recurve_longbow`（`WeaponDatabase.ts:213-226`）為 **Tier 2**（純程序化 T3 弓是 `elven_runebow`）；`runic_greatsword`（`WeaponDatabase.ts:120-132`）為 `animationKind: 'sword'` 單手劍（非雙手）；`viking_axe_t3` 持盾時單手、無盾時雙手。
  2. `L433` 未定義 `(viking | roman) × (1 | 2 | 3)` 確切武器／盾／AI 配置（或是否直接複用 `getUnitCombatProfile` + `getOrdinarySoldierHp`）。
  3. `new InventoryManager(initialLoadout, null, faction)`（`InventoryManager.ts:62-67`）只會塞入 2–3 件初始裝備，Item 19 漏寫對其餘裝備池呼叫 `inventory.addWeapon(id)`，且 `dispose()` 漏寫 `inventory.dispose()`。
* **Required Fix:** 修正武器階級與單雙手描述、明定各階對手資料表（或複用 `OrdinarySoldierProfile` / `UNIT_PRESETS`）、於 Item 19 補上 `inventory.addWeapon` 與 `inventory.dispose()`，並明定 `QuickDuelConfig.test.ts` 的精確斷言（`tier <= 3`、不在 `HIGH_TIER_WEAPON_ASSETS` / `BYZANTINE_EQUIPMENT_ASSETS`、`mountId: null`）。

### IR-M5. `QuickDuelScene` 與 `main.ts` 遺漏關鍵競技場生命週期、階梯導航、頂部 1v1 HUD、音訊解鎖與載入錯誤恢復
* **Sources:** `egm-implementation-readiness` (M5), `egm-codebase-details` (M6.5)
* **Affected Scope:** Item 14 (`L407–411`), Item 19 (`L440–449`), Item 20 (`L451–456`); cross-check `L174, L198, L210`
* **Codebase Evidence:**
  1. `NPC.respawnEnabled` 預設為 `true`（`src/world/NPC.ts:608`），未設 `false` 會導致戰敗對手 10 秒後復活；且 `NPC` 沒有 `resetForScene()`，「再戰一場」須明定 `opponent.dispose()` 後重建 `new NPC(...)`。
  2. 遺漏每幀 `navigation.beginFrame()`、`resolveEntityCollision(...)`、`arena.constrainGroundedBody(...)`、`quiver.setArrowCount(...)` 以及 `ArenaChaseRoute` + `ArenaSupportTracker`（`src/arena/DuelArenaChase.ts`，否則玩家爬上競技場階梯即卡死 AI）。
  3. 規格 `L174` 的頂部中央 1v1 血條與 `L210` 的持續 `pointerdown` → `sound.unlockAudio()` 未落實於 Items 16/19；亦未明定 `QuickDuelCallbacks` 介面、`ViewportOrientationGuard` 注入方式、桌面點擊鎖鼠／`Escape` 暫停行為，以及 `main.ts` 的載入中遮罩、重入防呆與 GLB 失敗重試／返回主選單流程。
* **Required Fix:** 於 Items 14/19/20 補齊上述所有生命週期、導航、HUD、解鎖與錯誤恢復契約。

### IR-M6. `PlatformCapabilities`、`InputControlSession` 與 `ViewportOrientationGuard` 偵測規則與初始狀態未定
* **Sources:** `egm-implementation-readiness` (M6), `egm-codebase-details` (M6.2, N3)
* **Affected Scope:** Item 1 (`L293–296`), Item 3 (`L308–317`), Item 14 (`L410–411`)
* **Evidence:** 缺少 `isIOS`（含 iPadOS `Macintosh` + `maxTouchPoints > 1`）、`isStandalonePwa`（`display-mode: standalone` 與 `navigator.standalone`）、非法 `?touch=` / 非有限 `devicePixelRatio` 回退、`createTouchControlSession().isActive` 初始值（`false` vs `true`）、`createPointerLockSession().acquire/release` 副作用，以及 `matchMedia('(orientation: portrait)')` 與 `visualViewport` 尺寸不一致時的優先規則。
* **Required Fix:** 於 Items 1/3/14 明定確切布林公式與初始狀態。

### IR-M7. Vite PWA 外掛缺 `mode !== 'test'` 守衛、圖示與 manifest 欄位未完整規格化，且 `smoke:web` / `smoke:desktop` 驗證宣稱與實作不符
* **Sources:** `egm-implementation-readiness` (M7), `egm-codebase-details` (M3, M4), `egm-style` (M3)
* **Affected Scope:** Item 12 (`L392–398`), Verification Plan (`L475, L480–482`)
* **Codebase Evidence:**
  1. `vitest.config.ts:4` 以 `mode === 'test'` 載入 `vite.config.ts`，故外掛必須守衛 `mode !== 'desktop' && mode !== 'test'`。
  2. 未明定 `icon-180.png` / `icon-512.png` 的來源圖檔（`public/favicon.svg`）、產製方式與不透明底色 `#171411`（iOS `apple-touch-icon` 透明底會變黑），以及 `manifest.webmanifest` 完整 JSON 欄位。
  3. `tests/release/smoke.mjs:40` 僅檢查 `/(?:manifest|attachment)\.json$/`，不驗 `manifest.webmanifest`，亦無檢查 `dist-desktop/index.html` 零 PWA 洩漏，且 `smoke.mjs` 未列入 Target Files。
* **Required Fix:** 補齊 `mode !== 'desktop' && mode !== 'test'`、圖示生成規格與完整 manifest JSON；並將 `tests/release/smoke.mjs` 加入 Target Files 實作兩項斷言，或校準 `L481–482` 的驗證敘述。

### IR-M8. `touch-controls.css` 遺漏定位 `#combat-equipment-hud`，導致 `#quiver-hud` 被右手戰鬥鍵遮擋
* **Sources:** `egm-implementation-readiness` (M8), `egm-codebase-details` (M5)
* **Affected Scope:** Item 16 (`L425`); cross-check `L175`
* **Codebase Evidence:** `index.html:793-827, 1055-1059` 將 `#quiver-hud` 包在 `#combat-equipment-hud` 內（固定於右下角 `bottom: 82px; right: 28px`，`<= 800px` 為 `bottom: 170px; right: 12px`，且 `#arrow-count-box` 含 `backdrop-filter: blur(4px)`）。`L425` 未覆寫 `#combat-equipment-hud`，會與右手動作鍵重疊。
* **Required Fix:** 於 Item 16（`L425`）加入 `#combat-equipment-hud` 右上 safe-area 重排規則並停用 `#arrow-count-box` 的 `backdrop-filter`。

### IR-M9. 缺少 `PlayerInput` + `InputControlSession` 生產邊界單測，且多 PR 標記與測試指令存在歧義／遺漏
* **Sources:** `egm-implementation-readiness` (M9), `egm-codebase-details` (M6.1), `egm-style` (M5, M6)
* **Affected Scope:** Items 2, 15, 20 (`L299, L414, L452`), Item 22 (`L463–468`), Verification Plan (`L471–482`)
* **Evidence:**
  1. 依 `tests/AGENTS.md:36`（「Helper／Service 通過不等於遊戲已修好」），應補上 `PlayerInput` + `InputControlSession` 的生產邊界單元測試（實體／虛擬合併、`clear()`、觸控抑制滑鼠事件、`isLocked` 同步）。
  2. `L466` 使用條件路徑（「若既有 `tests/audio/` 已有 owner suite 則併入」），應直接確認並指定精確檔名 `tests/audio/SoundManagerResume.test.ts`（`tests/audio/SoundManager.test.ts` 目前不存在）。
  3. Items 2、15、20 標示 `(PR 1 / PR 3)` 或 `(PR 2 / PR 3)`，未拆分每項異動歸屬哪個 PR；`L478` 遺漏 `tests/audio/SoundManagerResume.test.ts`，且將 `tests/AGENTS.md:9` 的軟目標 `< 70ms` 誤寫成硬規則；`L479` 宣稱本地 `npm test` 保證「無任何回歸」且遺漏 GitHub Actions CI (`logic / gate`) 為 PR 驗收基準。
* **Required Fix:** 補上 `PlayerInput` 邊界測試、定死 `tests/audio/SoundManagerResume.test.ts` 路徑、將跨 PR 檔案拆明每個 bullet 對應單一 PR、並於 Verification Plan 補上各 PR 檢查點與精準的 CI／時間門檻敘述。

### IR-M10. 模擬器驗證範圍過度宣稱涵蓋 CUJ 4
* **Sources:** `egm-style` (M4)
* **Affected Scope:** Verification Plan (`L484`)
* **Evidence:** `L484` 宣稱以 Chrome DevTools 行動模擬與 Xcode iOS Simulator 驗證 `CUJ 1–4`，但 CUJ 4 為桌面鍵鼠與 Electron 桌面版（`sagaburst://game/`），兩者皆無法以行動模擬器覆蓋。
* **Required Fix:** 改為以行動模擬與 Xcode iOS Simulator 驗證 CUJ 1–3，並另以桌面瀏覽器與 Electron 驗證 CUJ 4。

### IR-M11. `TouchStateMachine` 與 `TouchControlsOverlay` 驗證計劃未明確分離 PR 階段檢查
* **Sources:** `egm-implementation-readiness` (M9)
* **Affected Scope:** Verification Plan (`L471–482`)
* **Evidence:** `L478` 單條 `npx vitest run` 指令同時引用 PR 1/2/3 的測試檔案，在 PR 1 與 PR 2 階段無法直接執行。
* **Required Fix:** 依 PR 1、PR 2、PR 3 分列對應的建置與 `vitest` 驗證指令。

---

## 🟢 Nit

### IR-N1. `SoundManager.unlockAudio()` 的 `'interrupted'` 型別與 `'closed'` 狀態守衛（含 `ensureCareerAudioRunning` 備註）
* **Sources:** `egm-implementation-readiness` (N1), `egm-codebase-details` (N4)
* **Affected Scope:** Item 11 (`L389`); codebase `src/audio/SoundManager.ts:153, 415`
* **Guidance:** 使用 `this.ctx.state !== 'running' && this.ctx.state !== 'closed'` 以不需型別強制轉型即同時涵蓋 `'suspended'` 與 WebKit `'interrupted'`；並註記 `ensureCareerAudioRunning`（`L415`）列於 Phase 2 對齊。

### IR-N2. `bindWebGLContextLossGuard` 補 `AbortSignal` 與 `resolveRenderProfile` 零視口／resize 說明
* **Sources:** `egm-implementation-readiness` (N2), `egm-style` (N3)
* **Affected Scope:** Item 8 (`L367–372`)
* **Guidance:** `bindWebGLContextLossGuard(canvas, onLost, signal?)` 補上 `AbortSignal` 以與 `bindWindowResize` 一致；`resolveRenderProfile` 補上 `viewportWidth <= 0 || viewportHeight <= 0` 回退 `1`，修正 `L369`「自然壓至 `<= 1.25`」（實際 `1366×1024` 為 `~1.07`）並明定 `bindWindowResize` 於尺寸變動時重算像素比。

### IR-N3. `#character-modal-close` 定位、`#shield-hud` 完整內聯樣式搬移與桌面字樣
* **Sources:** `egm-implementation-readiness` (N3), `egm-codebase-details` (N2, N4)
* **Affected Scope:** Item 13 (`L404–405`), Item 16 (`L425`); codebase `index.html:1026-1028, 1051`, `src/player/Player.ts:918`
* **Guidance:** `index.html:1051` 完整 inline style 為 `position:absolute;left:24px;bottom:145px;color:#eee;pointer-events:none`（全部搬至 `<style>`）；明定 `#character-modal-close` 絕對定位與 `<h2>` 右側 padding 避免與標題重疊；註記 `Player.ts:918` 寫入 `'· 按住右鍵舉盾'` 之桌面文案待解耦或接受為 Phase 1 已知限制。

### IR-N4. 常數數值漂移（`1.25` vs `1.26`）
* **Sources:** `egm-implementation-readiness` (N4)
* **Affected Scope:** `L160` vs Item 6 (`L349`)
* **Guidance:** `L160` 寫 `2.8` 的 `0.45×`（即 `1.26`），`L349` 寫 `1.25`；統一改為 `1.25`。

### IR-N5. 絕對／誇張修飾詞與模糊動詞（`嚴格`、`絕不`、`100%`、`零破壞`、`強化`）
* **Sources:** `egm-style` (N1)
* **Affected Scope:** `L286, L317, L322, L339, L371, L390, L398, L425, L445, L475`
* **Guidance:** 改以精準客觀行為描述（如「擴充 `bindWindowResize`」、「`mode === 'desktop'` 跳過外掛，不變更 `dist-desktop/` 產物」）。

### IR-N6. DEV 單滑鼠鎖定虛擬第一指功能名稱不統一
* **Sources:** `egm-style` (N2)
* **Affected Scope:** `L178`（「鎖定虛擬第一指」）、`L426`（「釘住虛擬第一指」）、`L484`（「黏性第一指」）
* **Guidance:** 全文統一為「鎖定虛擬第一指」，並將 `L426` 的「方便」改為「供」。

### IR-N7. 口語、直譯腔與未量化修飾語
* **Sources:** `egm-style` (N4)
* **Affected Scope:** `L294`（完整）, `L323`（幽靈攻擊）, `L362`（掛起幀計數）, `L384`（過多 GLB）, `L396`（發射）, `L404`（正常）, `L425/L438`（緊湊）, `L456`（早期）, `L474`（正確輸出）
* **Guidance:** 替換為具體技術條件（如「誤觸攻擊或視角跳動」、「於建置輸出產生 `manifest.webmanifest`」、「於 `bootstrap()` 掛載 UI 與場景前呼叫」）。

### IR-N8. 分類重複與過載項目拆分
* **Sources:** `egm-style` (N5)
* **Affected Scope:** `L416, L417, L425, L445, L448`
* **Guidance:** `L445` 改為「坐騎（含巨鷹）」（巨鷹 `Xongkoro` 本即坐騎）；將 `L417` 與 `L425` 拆為較短子項；`L448` 改為「於開啟背包、開啟暫停選單、顯示直向遮罩或進入結算後暫停模擬」。
