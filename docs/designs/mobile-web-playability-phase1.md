# Mobile & Tablet Web Playability (Phase 1: Standalone Lightweight 1v1 Arena)

*   **Author:** kenlai
*   **Status:** Proposed (Post-EGM Review Revision)
*   **Date:** 2026-12-07

--------------------------------------------------------------------------------

## Overview

本設計文件定義 **SagaBurst-3D-Game** 第一階段的手機與平板網頁遊玩能力，目標環境為橫向 **iPhone 15 Pro+（iOS Safari）、iPad 瀏覽器**，以及透過「加入主畫面」啟動的 **Standalone PWA 模式**。

為避免直接改動 5,498 行的 `Game.ts` 大戰場、5,400 行的 `BattleSetupUI` 與複雜的 Career 存檔系統，Phase 1 在主選單新增一個**獨立、輕量、步戰專用的 1v1 競技場模式（`QuickDuelScene`）**。此模式直接複用現有程序化競技場（`createDuelArena`）、玩家與 AI 角色、攝影機、傷害路由、目標 HUD（`CombatTargetHud`）、競技場階梯追蹤（`ArenaChaseRoute`）與裝備背包介面，並搭配獨立的觸控操作層、強制橫屏遮罩與行動端預載／渲染預算控制，讓開發者能在個人 Fork 中獨立驗證 1v1 實戰流程，再拆分為低衝突的 3 份小型 PR 推回上游 `Kenlele/SagaBurst-3D-Game`，同時維持桌面鍵鼠、Electron 桌面包與既有 CI 行為不變。

## The Problem

目前 SagaBurst 僅能在桌面電腦（鍵鼠＋瀏覽器或 Electron）遊玩，手機與平板網頁版面臨四項結構性阻斷：

1. **輸入與介面鎖死**：`PlayerInput.ts` 與多個場景依賴桌面 Pointer Lock API（`document.pointerLockElement`）才啟用輸入，並依賴 `Escape` / `Tab` 鍵進行暫停與關閉裝備欄（`#character-modal` 無觸控關閉按鈕）。iOS / iPadOS Safari 不支援 Pointer Lock，導致行動端進場後無法移動、轉視角或退出視窗。
2. **觸控操作與戰鬥契約不匹配**：桌面戰鬥同時需要鍵盤移動、滑鼠轉視角、右鍵舉盾／瞄準與左鍵蓄力釋放。雙拇指觸控無法 1:1 對應鍵鼠並聯操作；同時 `ThirdPersonCamera.ts` 的滑鼠靈敏度（`0.002 rad/px`）在手機半屏拖曳下不足以轉身，既有 HUD（如右下 `#combat-equipment-hud` 與左下 `#shield-hud`）也會直接與左右拇指熱區重疊。
3. **行動端記憶體與渲染過載**：`Game.ts` 進入任何戰鬥前均並行預載 21 個 GLB 人形、所有坐騎（普通／重甲馬、5 種貓、雪豹、柯基、巨鷹）、高階裝備與 17 支未壓縮 WAV，加上 2× DPR、4× MSAA 與 64 塊雙面草地（`Meadow`），容易觸發 iOS WebKit 單分頁 Jetsam OOM 強制重載；背景切回後 Web Audio 也會因未處理 `'interrupted'` 狀態而永久靜音。
4. **缺少純 1v1 輕量驗證入口**：現行 Custom Battle（`BattleConfig.ts`）要求雙方各至少 1 名 AI（玩家參戰實際最小為 2v1），且預設為 10v10；Career 單挑則緊綁生涯存檔與城鎮場景，無法做為低風險的行動端第一階段切入點。

**解決方向**：建立隔離的行動平台與觸控輸入基礎層，並透過獨立步戰 1v1 競技場入口（複用現成程序化競技場與階級感知最小步戰預載）打通「打開網頁 → 強制橫屏 → 進入 1v1 實戰 → 背包切換劍盾／弓箭 → 勝負結算與再戰」完整閉環。

## Goals

*   **行動端可玩閉環**：在橫向 iPhone 15 Pro+ / iPad 瀏覽器與 Standalone PWA 模式下，玩家可從主選單進入獨立步戰 1v1 競技場，完成移動、轉視角、近戰攻擊、舉盾格擋、拉弓蓄力射擊、跳躍、背包換裝、暫停退出與勝負重賽。
*   **強制橫屏與安全區適配**：直立持握時顯示全站最高層級（`z-index: 20000`）的旋轉提示遮罩並清空輸入／暫停 1v1 戰鬥；橫向時套用 `100dvh`、safe-area 與防瀏覽器手勢劫持，確保雙拇指區不被既有 HUD、Dynamic Island 或 Home Indicator 遮擋。
*   **輕量 Standalone PWA 且隔離 Electron**：Web 建置支援「加入主畫面」移除 Safari 網址列（僅注入條件式 Manifest 與 Apple Meta，不引入 357 MB Service Worker 快取），Electron `dist-desktop/` 不含 PWA 標籤或行動資源。
*   **記憶體與效能節制**：`QuickDuelScene` 僅載入步戰 1v1 實際所需的 1–2 套人形與純程序化武器／弓／盾，排除所有坐騎與 64 塊草地，並套用行動渲染檔位（像素總量上限 `1.6M px`、關閉 MSAA、移除戰鬥 HUD 模糊濾鏡）與 `webglcontextlost` 保護。
*   **桌面與 CI 無回歸**：桌面鍵鼠、Electron 桌面版、`npm run build:web`、`npm run build:desktop`、`npm test`、`smoke:web` 與 `smoke:desktop` 行為維持不變；新增純邏輯多指觸控與平台能力單元測試（遵守 `tests/AGENTS.md` 硬上限：全庫 ≤ 1,000 unique leaf cases、單 leaf ≤ 100ms）。

## Non-Goals

*   不從零建立全新 3D 競技場或戰場地圖（直接複用現有 `createDuelArena`）。
*   不改造 `Game.ts`（5,498 行）大戰場、`TrainingGroundUI` 行動化、`BattleSetupUI.ts`（5,400 行）、`BattleReferenceUI` 圖鑑頁行動適配，或不修改 `BattleConfig` 驗證契約。
*   不涵蓋 Career 生涯城鎮（`TownScene`）、四門 280 人守城戰、Defense Campaign、競技場軍團試煉與戰俘越獄。
*   不涵蓋坐騎騎乘、巨鷹（Xongkoro）飛行操控、軍隊編組／列陣（Formation）指令、手機端 LAN Co-op 或藍牙手把（Gamepad API）。
*   不封裝原生 App（Capacitor / Cordova），也不引入 Service Worker 離線快取 357 MB 遊戲資產。

## Open Questions

無未決開放問題；所有架構決策（1 頁式開戰面板、行動主選單僅開放 `quick-duel` 並附底部桌面限定提示、精簡純程序化 T3 步戰裝備池、階級感知預載與主迴圈順序）皆已定案並落實於下方技術與實作計畫。

## Critical User Journeys (CUJs)

### CUJ 1: 手機橫屏進入 1v1 競技場並完成近戰對決

*   **Given**: 使用者以 iPhone 15 Pro（橫向 Safari 或 Standalone PWA）開啟 SagaBurst 網頁，且未連接鍵鼠。
*   **When**: 使用者在主選單點擊「快速 1v1 競技場」入口，於 1 頁開戰面板選擇陣營、場地與對手難度後開戰；待輕量步戰資源載入完成，左手操作虛擬搖桿移動／推滿衝刺、右手拖曳右半螢幕旋轉視角，並點擊攻擊、舉盾與跳躍鍵與 1 名 AI 對手交戰至任一方倒下。
*   **Then**: 全程不出現桌面「點擊鎖定滑鼠」阻斷層、不觸發頁面捲動或縮放、音效在首觸後正常播放；任一方 HP 歸零後顯示勝負結算畫面，提供「再戰一場」、「更換設定」與「返回主選單」按鈕且皆可正常觸控。

### CUJ 2: 戰鬥中透過背包按鈕切換盾牌與弓箭並蓄力射擊

*   **Given**: 玩家正在 1v1 競技場中手持近戰武器與盾牌（右側副鍵顯示「舉盾」）。
*   **When**: 玩家點擊右上「背包」按鈕，在 `#character-modal` 中裝備弓箭（`InventoryManager.equipWeapon(bow)` 自動卸盾並啟用 `rangedEnabled`），點擊觸控 `×` 關閉按鈕返回戰鬥，接著長按右側動態切換出的「拉弓」按鈕蓄力、按住同時微調手指方向瞄準 AI，再放開按鈕。
*   **Then**: 開啟背包期間 AI 行動與計時暫停、既有觸控輸入歸零、觸控覆蓋層隱藏且不遮擋 `#character-modal`；關閉背包後右側副鍵自動更新為「拉弓」；按住時間越長蓄力越滿，放開按鈕射出箭矢並能對 AI 造成傷害；拖入取消區放開則中止射擊不耗箭。

### CUJ 3: 戰鬥途中將手機轉為直立或切換 App 後返回

*   **Given**: 玩家正在橫向 1v1 競技場中進行移動或按住舉盾／蓄力。
*   **When**: 玩家將手機轉為直立方向，或切換至其他 App 再切回 Safari／PWA。
*   **Then**: 轉為直立時立即覆蓋最高層級旋轉提示遮罩（高於所有選單與 HUD）、清空所有進行中的觸控狀態避免卡鍵、並暫停 AI 與戰鬥計時；轉回橫向後恢復可操作狀態，切回 App 後首次觸碰可自動喚醒處於 `'interrupted'` 狀態的 iOS Web Audio。

### CUJ 4: 桌面鍵鼠與 Electron 桌面版無回歸

*   **Given**: 開發者或一般玩家在桌面瀏覽器（鍵鼠）或 Electron 桌面版（`sagaburst://game/`）開啟遊戲。
*   **When**: 啟動主選單、進入自訂戰鬥、訓練場或生涯模式，或執行 `npm run build:web`、`npm run build:desktop`、`npm test`、`smoke:web`、`smoke:desktop`。
*   **Then**: 桌面端與 Electron 不掛載觸控 HUD 或直立阻擋層、Electron 打包產物不含 PWA manifest／meta，原本 Pointer Lock 與鍵鼠操作以及所有自動化測試與冒煙驗證全數通過。

## Technical Plan (Architecture)

### 系統整體架構與資料流

Phase 1 將行動平台偵測、橫屏守衛、多指觸控狀態機與輕量 1v1 場景隔離於獨立模組（`src/platform/`、`src/input/`、`src/arena/QuickDuel*`），透過 `InputControlSession` 與 `PlayerInput` 虛擬輸入通道接軌既有戰鬥核心，不修改 `Game.ts`、`TownScene.ts`、`BattleSetupUI.ts` 與 `BattleConfig.ts`。

```text
[ index.html + vite.config.ts (mode !== 'desktop' && mode !== 'test' 條件式 PWA) ]
                                    │
                                    ▼
                             [ src/main.ts ]
                   (觸控端跳過既有存檔自動恢復至 Game/Town)
                    ┌───────────────┴────────────────┐
                    ▼                                ▼
  [ PlatformCapabilities ]              [ ViewportOrientationGuard ]
  (排除 Electron / ?touch / coarse)     (z-index: 20000 直立遮罩 + pause 回呼)
                    │
                    ▼
          [ MobileFeatureGate ] ──▶ [ MainMenuUI ]
          (Phase 1 僅開放 quick-duel)  (主網格：快速 1v1；底部單行桌面限定提示)
                                          │
                                          ▼
                                 [ QuickDuelSetupUI ]
                          (1 頁橫屏：陣營 / 競技場 / T1-T3)
                                          │
                                          ▼
                                  [ QuickDuelScene ]
       ┌──────────────────┬───────────────┴───────────────┬──────────────────┐
       ▼                  ▼                               ▼                  ▼
[ Tier-Aware Preload ] [ SceneRenderer ]          [ 既有戰鬥核心 ]      [ ArenaEquipmentMenu ]
HumanoidAssetReg       RenderProfile(DPR/no-MSAA) createDuelArena       EquipmentUI + 觸控 × 鍵
.preloadOrdinaryTargets visualViewport resize     ArenaChaseRoute       (onCloseRequest /
.isVisualReady         dynamic pixelRatio         Player / NPC          onEquipChanged /
(僅1-2套目標階級,0坐騎) webglcontextlost 處理      CombatTargetHud       onVisibilityChange)
ktx2 worker=1                                     ProjectileContactQuery
                                                  DamageRouter / SoundManager
                                                        ▲
                                                        │ (每幀順序: Camera → Player → Adapter.tick)
                                                 [ PlayerInput ]
                                                ▲               ▲
                                                │               │
                                     [ InputControlSession ]  [ TouchCombatAdapter ]
                                     (pointer-lock | touch)   ▲ (後置 tick 釋放虛擬右鍵)
                                                              │
                                                     [ TouchStateMachine ] (純 TS, 無 DOM)
                                                              ▲
                                                   [ TouchControlsOverlay ] (z-index: 950)
                                                   (左搖桿 / 右視角 / 攻 / 舉盾或拉弓 / 跳 / 背包 / 暫停)
```

---

### 核心模組設計

#### 1. 平台能力偵測與功能閘門（`src/platform/`）
*   **`PlatformCapabilities.ts`**（純函式解析，可於 Node Vitest 測試）：
    *   回傳唯讀能力物件：`{ isElectron, isTouchMode, isIOS, isStandalonePwa, devicePixelRatio }`。
    *   `isTouchMode` 判定優先序固定：
        1. 若為 Electron（`protocol === 'sagaburst:'` 或 `hasElectronBridge === true`），一律為 `false`。
        2. 若 URL 含有效 `?touch=1`（`true`）或 `?touch=0`（`false`），依參數覆寫（無效值忽略）。
        3. 否則檢查 `(pointer: coarse) and (hover: none)`，避免誤判 Windows 觸控筆電。
    *   `isIOS`：`/iPad|iPhone|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)`（含 iPadOS 13+）。
    *   `isStandalonePwa`：`displayModeStandalone || navigatorStandalone === true`。
    *   `devicePixelRatio`：若非有限正數則回退為 `1`。
    *   啟動時於 `document.documentElement` 寫入 `data-input-mode="touch" | "desktop"` 與 `data-standalone-pwa="1" | "0"`。
*   **`MobileFeatureGate.ts`**：
    *   宣告行動觸控模式 Phase 1 開放入口（`MOBILE_PHASE1_MODES` 僅包含 `'quick-duel'`）與桌面限定清單（`'career'`, `'custom'`, `'campaign'`, `'reference'`, `'training'`, `'coop'`），避免未適配短橫屏與返回鍵的 `BattleReferenceUI` 暴露給行動端。
    *   `MainMenuUI` 查詢此閘門：行動模式主網格僅渲染開放入口，底部附單行提示列自動由桌面限定清單組合文案；桌面模式維持原有 6 張卡片並追加「快速 1v1 競技場」入口。
*   **`ViewportOrientationGuard.ts` + `orientation-guard.css`**：
    *   於 `src/main.ts` 頂層掛載單一覆蓋層（`z-index: 20000`，高於 `MainMenuUI: 10000` 與 `ArenaPanel: 10002`）。
    *   僅在 `isTouchMode === true` 時生效，監聽 `matchMedia('(orientation: portrait)')`、`window.resize` 與 `visualViewport.resize`。直向判定採有效視口尺寸 `height > width`（優先取 `visualViewport.height / width`，不可用時退回 `innerHeight / innerWidth`），並與 `matchMedia('(orientation: portrait)')` 保持一致處理軟鍵盤／iPad Split View 變化。

#### 2. 跨場景控制會話與 `PlayerInput` 虛擬輸入通道（`src/input/`、`src/player/`）
*   **`InputControlSession.ts`**：
    *   封裝控制焦點契約：`readonly mode: 'pointer-lock' | 'touch-active'`、`readonly isActive: boolean`、`readonly requiresPointerLock: boolean`、`acquire(target?: Element)`、`release(reason?: string)`、`onActiveChange(listener)`、`dispose()`。
    *   `'pointer-lock'` 模式封裝既有 `document.pointerLockElement !== null || allowUnlockedInput` 與 `pointerlockchange` 監聽，`acquire(target?)` 呼叫 `requestPointerLock()`、`release()` 呼叫 `document.exitPointerLock?.()`。
    *   `'touch-active'` 模式初始 `isActive = false`（待場景就緒呼叫 `acquire()` 後啟用；開啟背包、暫停選單、結算畫面或直向遮罩時 `release()` 變為 `false`），不呼叫 Pointer Lock API。
*   **`PlayerInput.ts` 最小增量擴充**：
    *   新增選填建構參數 `session?: InputControlSession`（未傳入時內部建立預設 `createPointerLockSession(this.allowUnlockedInput)` 並於 `dispose()` 銷毀；若由外部注入則僅取消訂閱不代為銷毀）。移除重複的 `pointerlockchange` 監聽，統一由 `session.onActiveChange` 同步 `isLocked` 並於轉為 `false` 時呼叫 `clear()`。
    *   虛擬通道欄位與實體鍵鼠完全分離：
        *   `setVirtualMove(x, y, sprint)`（`x === 0 && y === 0` 時存為 `null` 以保留鍵盤回退）、`getVirtualMove()`
        *   `addVirtualLookDelta(dx, dy)`
        *   `setVirtualLeftButton(down)` / `triggerVirtualLeftClick()` / `triggerVirtualLeftRelease()`
        *   `setVirtualRightButton(down)`
        *   `setVirtualJump(down)` 與唯讀 getter `isVirtualJump: boolean`（不寫入實體 `keys['Space']`）
    *   將 `isLeftMouseDown` 改為 `get/set`（合併 `_physicalLeftButtonDown || _virtualLeftButtonDown`），同步更新 `isRightMouseDown`、`consumeLeftClick()`、`consumeLeftClickRelease()`、`consumeLeftGesture()`、`consumeMouseDelta()` 與 `clear()`。`session.mode === 'touch-active'` 時跳過實體 `mousedown` / `mouseup` / `mousemove` 監聽，避免瀏覽器補發相容滑鼠事件。
    *   `Player.ts`（`L869`, `L1029–1058`, `L1235`）：擴充 `update()` 的 `input` 參數型別納入 `getVirtualMove?` 與 `readonly isVirtualJump?: boolean`；非空虛擬移動向量依攝影機 `forward`/`right` 轉為單位正規化 `moveDir` 並呼叫 `getDirectionalMovementFromVector(forward, moveDir)`；步戰跳躍改判 `input.keys['Space'] || input.isVirtualJump`。

#### 3. 純邏輯多指觸控狀態機與戰鬥轉接（`src/input/TouchStateMachine.ts`、`TouchCombatAdapter.ts`、`TouchControlsOverlay.ts`）
*   **`TouchStateMachine.ts`**（零 DOM、零 Three.js，可直接於 Node Vitest 驗證）：
    *   獨立追蹤各區域 `pointerId`（`joystick`、`look`、`attack`、`secondary`、`jump`）。
    *   左搖桿：死區 `0.15`、最大半徑 `56 CSS px`，輸出正規化 `(x, y)`，當 `magnitude >= 0.85 && y > 0.4` 時輸出 `sprint = true`。
    *   右區鏡頭拖曳：將 CSS px 位移乘以倍率輸出 `(lookDx, lookDy)`（常態 `TOUCH_LOOK_SCALE = 2.8`、開鏡 28° FOV 時 `TOUCH_AIM_LOOK_SCALE = 1.25`，沿用既有 `0.002 rad/px` 相機換算；由 `setAiming(boolean)` 切換）。
    *   副動作鍵（`secondary`）：按住同指拖曳同時輸出微調鏡頭增量；相對按下起點滿足取消區條件（`dx <= -48 || dy <= -48` CSS px）時回報 `secondaryCancelled = true`（放開前拖回有效區可恢復，取消區內不輸出鏡頭增量）。
    *   中斷規則：單指 `pointercancel` 僅釋放該 `pointerId` 並歸零該槽位輸出；呼叫 `reset()`（`visibilitychange`、直向鎖定或開啟 Modal）釋放全部 `pointerId` 並歸零全部輸出。
*   **`TouchCombatAdapter.ts`**：
    *   `resolveSecondaryMode(inv)` 嚴格對齊 `Player.ts:930, 950`：`inv.shieldEnabled && inv.equippedShield` → `'shield'`；否則若 `inv.rangedEnabled && inv.selectedRanged` → `inv.selectedRanged.animationKind === 'pilum' ? 'pilum' : 'bow'`；否則 `'none'`。
    *   `bow`／`pilum` 釋放契約：正常放開當幀先觸發釋放邊緣（弓：`setVirtualLeftButton(false)` + `triggerVirtualLeftRelease()`；標槍：`triggerVirtualLeftClick()`）並設定 `pendingReleaseRightFrames = 1`；若於取消區放開則立即清零左右鍵且不發射／不投擲；若在 `pendingReleaseRightFrames > 0` 期間重新按下 `secondary` 則清零 `pendingReleaseRightFrames = 0`；`bow`/`pilum` 蓄力期間忽略 `attack` 按鈕，避免覆寫 `virtualLeftButton`。
    *   **關鍵每幀順序（避免吞箭與 1 幀瞄準延遲）**：`ThirdPersonCamera.update()` → `Player.update()` → `TouchCombatAdapter.tick()`（於 `Player.update()` 消費釋放邊緣後才扣減 `pendingReleaseRightFrames` 並清除 `virtualRightButton`）→ `TouchStateMachine.setAiming(player.isRangedAimViewActive)` → `NPC` / 碰撞 / `DamageRouter` / HUD。
*   **`TouchControlsOverlay.ts` + `touch-controls.css`**：
    *   `z-index: 950`（明確低於 `#lock-overlay: 1000` 與 `#character-modal: 1001`，避免任何路徑下遮蓋裝備彈窗）。
    *   重排 `#vital-bars` 與 `#shield-hud` 至左上安全區、重排 `#combat-equipment-hud`（內含 `#quiver-hud`）至右上安全區（位於背包與暫停鈕下方，並移除 `#arrow-count-box` 的 `backdrop-filter`）；複用既有 `CombatTargetHud` 顯示對手血條，不重複自建第二條玩家血條。
    *   僅於 `import.meta.env.DEV` 支援按住 `Alt` 點擊左搖桿鎖定虛擬第一指，供桌面單滑鼠模擬器測試雙指併發操作。

#### 4. 獨立輕量 1v1 競技場模式（`src/arena/QuickDuelConfig.ts`、`QuickDuelSetupUI.ts`、`QuickDuelScene.ts`）
*   **階級感知預載與就緒守衛（修復 `HumanoidAssetRegistry.ready` 崩潰）**：
    *   `HumanoidAssetRegistry` 新增 `preloadOrdinaryTargets(targets: readonly { faction: CharacterFaction; tier: OrdinarySoldierTier }[], maxConcurrency = 2): Promise<void>`（T3 載入 `ORDINARY_HUMANOID_ASSETS[faction]` 至 `this.templates`；T1/T2 呼叫 `preloadAsset(TIERED_ORDINARY_HUMANOID_ASSETS[\`${faction}-t${tier}\`])` 至 `this.assets`，跳過已快取項目）與 `isVisualReady(config: CharacterVisualConfig, assetId?: string): boolean`（有 `resolveHumanoidAssetId` 時查 `this.assets.has(id)`，否則查 `this.templates.has(config.faction)`）。
    *   同步更新 `Player.ts`（`L380, L390, L395, L403`）與 `NPC.ts`（`L1032, L1045`），改以 `HumanoidAssetRegistry.isVisualReady(...)` 取代全域 `HumanoidAssetRegistry.ready`，保留既有全量 `preload()` 路徑行為不變。
*   **精簡純程序化步戰裝備池（零外部武器 GLB）**：
    *   維京：`viking_axe_t3`（斧，持盾單手／無盾雙手）、`runic_greatsword`（符文長劍，單手劍）、`round_shield_t3`（T3 圓盾）、`elven_runebow`（T3 純程序化弓）；開局預設 `viking_axe_t3` + `round_shield_t3`。
    *   羅馬：`centurion_blade`（單手劍）、`runic_greatsword`（符文長劍，單手劍）、`scutum_t3`（T3 方盾）、`elven_runebow`（T3 純程序化弓）、`legionary_pilum`（T3 標槍）；開局預設 `centurion_blade` + `scutum_t3`。
    *   玩家固定 `visualTier = 3` 與 T3 裝備池對齊；對手由 `getUnitCombatProfile(opponentFaction, 'infantry', tier)` 與 `getOrdinarySoldierHp(opponentFaction, tier)` 推導 T1–T3 裝備與基礎 HP。
*   **競技場實戰與完整生命週期**：
    *   `QuickDuelScene` 複用 `createDuelArena`、`NavigationWorld`、`ArenaChaseRoute` + `ArenaSupportTracker`（處理競技場階梯追擊避免卡死 AI）、`resolveEntityCollision`、`arena.constrainGroundedBody`、`ProjectileContactQuery`、`DamageRouter`、`CombatTargetHud`、`QuiverUI`、`DamageNumbers`、`ArenaPanel`、`ArenaEquipmentMenu`。
    *   建立 `InventoryManager` 後對其餘裝備池呼叫 `inventory.addWeapon(id)`；設定 `opponent.respawnEnabled = false` 防止戰敗復活；「再戰一場」以 `opponent.dispose()` 後自快取模板重建 `new NPC(...)` 並原地重設 `Player`、箭袋與投射物；`dispose()` 完整釋放所有場景專屬物件（含 `inventory.dispose()`）並保留共享模型資產。

#### 5. 渲染檔位、iOS Web Audio 與條件式 Web PWA 隔離
*   **`src/rendering/SceneRenderer.ts`**：
    *   `resolveRenderProfile(caps, viewportWidth, viewportHeight, desktopMaxPixelRatio)`：桌面端維持原 `desktopMaxPixelRatio` 與 `antialias: true`；觸控端若視口無效回退 `1`，否則以 `Math.sqrt(1_600_000 / (viewportWidth * viewportHeight))` 夾於 `[1, 1.5]`（如 1366×1024 約為 `1.07`），並設 `antialias: false`。
    *   擴充 `bindWindowResize` 監聽 `window.resize` 與 `visualViewport.resize`，支援選填 `resolvePixelRatio` 回呼於旋轉或 iPad Split View 尺寸改變時動態重算 `pixelRatio`。
    *   新增 `bindWebGLContextLossGuard(canvas, onLost, signal?)` 攔截 `webglcontextlost`（`preventDefault()`）通知場景暫停迴圈並顯示重載按鈕。
*   **`src/audio/SoundManager.ts`**：
    *   `unlockAudio()`（`L153`）改為 `this.ctx.state !== 'running' && this.ctx.state !== 'closed'`，無須強制轉型即可涵蓋 `'suspended'` 與 WebKit `'interrupted'`；新增選填建構參數 `options?: { preloadOnStart?: boolean }`（預設 `true`）。
*   **`vite.config.ts`（條件式 PWA，隔離 Electron 與 Vitest）**：
    *   僅於 `mode !== 'desktop' && mode !== 'test'` 啟用內嵌 PWA plugin：以 `public/favicon.svg` 產出不透明 `#171411` 底色的 `src/platform/pwa/icon-180.png` 與 `icon-512.png`（置於 `src/` 而非 `public/`，避免自動複製進 `dist-desktop/`），於建置輸出與 `serve` middleware 提供 `manifest.webmanifest` 與 `./icons/*`，並注入 HTML PWA meta/link 標籤。
    *   更新 `tests/release/smoke.mjs`：Web 模式加驗 `dist/manifest.webmanifest` 為合法 JSON 且圖示可載入；Desktop 模式加驗 `dist-desktop/index.html` 不含 `manifest.webmanifest` 與 `apple-mobile-web-app-*` 標籤。

## Risks & Mitigations

| 風險項目 | 影響 | 緩解策略 |
| :--- | :--- | :--- |
| **`src/main.ts` 啟動自動恢復繞過行動門禁** | 若既有瀏覽器 `localStorage` 存有 Career 進度，`bootstrap()` 會在顯示主選單前自動進 `Game.ts` / `TownScene`，於手機端觸發全量預載 OOM 與 Pointer Lock 鎖死。 | 在 `main.ts` `bootstrap()` 檢查 `platformCapabilities().isTouchMode`：觸控模式下跳過自動恢復至桌面限定場景，直接進入主選單（保留存檔不刪除）。 |
| **PWA 圖示外洩至 Electron `dist-desktop/`** | 若將圖示放進 `public/`，Vite 會無條件複製至 `dist-desktop/`，違反 Electron 零行動資源汙染目標。 | 圖示原檔置於 `src/platform/pwa/`，僅由 `mode !== 'desktop' && mode !== 'test'` 的 Vite plugin 發射至 `dist/icons/`，並於 `tests/release/smoke.mjs` 強制斷言隔離。 |
| **GLB 網路預載失敗或重複點擊重入** | 行動網路抖動可能造成預載失敗卡死在載入畫面，或連點「開始對決」同時建立兩個 `WebGLRenderer`。 | `main.ts` `launchQuickDuel` 加入重入鎖（`launching` flag）、顯示進度與失敗重試／返回主選單遮罩；`HumanoidAssetRegistry` 失敗時清除 pending promise 供重試。 |
| **`webglcontextlost` 造成黑屏或 RAF 凍結** | iOS 背景切回或記憶體壓力會遺失 WebGL context，若未攔截並暫停迴圈將持續噴錯。 | `bindWebGLContextLossGuard` 攔截事件、立即停止場景模擬並顯示「重新整理畫面」操作層；且 `QuickDuelScene` 先建立 renderer 並完成 `registerTextureRenderer(renderer)` 再啟動預載，避免建立臨時 detection renderer。 |
| **行動端啟動引入大型桌面模組包** | `main.ts` 頂層靜態匯入 `Game.ts` / `BattleSetupUI` 會增加首頁剖析與記憶體負擔。 | `QuickDuelSetupUI` / `QuickDuelScene` 採獨立模組並於點擊時動態 `import()`（保留既有桌面模組行為不破壞現有 chunk 結構）。 |

## Alternatives Considered

### Alternative A: 從零新建一張全新的 1v1 3D 競技場地圖
*   **Pros**: 可完全客製化極簡平面場地幾何與尺寸。
*   **Cons**: 需從頭開發與測試 3D 視覺、碰撞體、出生點、邊界約束與導航相容性；對核心瓶頸無助益。
*   **Reason for Rejection**: Rejected after codebase audit: 專案已內建兩座純程序化、無 64 塊 `Meadow` 草地開銷的 `DuelArena`（`roman-colosseum` 與 `viking-valhalla`）。

### Alternative B: 直接改造 `Game.ts` 與 `BattleSetupUI.ts`
*   **Pros**: 訓練場與自訂戰鬥在 Phase 1 即可直接上線行動版。
*   **Cons**: `Game.ts`（5,498 行）與 `BattleSetupUI.ts`（5,400+ 行）耦合全量預載與戰役系統，修改 `BattleConfig` 驗證風險與合併衝突極高。
*   **Reason for Rejection**: Rejected by author: Phase 1 以獨立輕量 `QuickDuelScene` 隔離驗證，大戰場行動化留待 Phase 2。

### Alternative C: 戰鬥 HUD 內建自動卸盾／武器輪盤
*   **Pros**: 無須開背包即可切換盾牌與弓箭。
*   **Cons**: 佔用橫屏觸控空間且介入 `InventoryManager` 互斥邏輯。
*   **Reason for Rejection**: Rejected by author: 透過「背包」按鈕開啟既有 `EquipmentUI`（補觸控 `×` 鍵並暫停模擬）自由換裝即可。

### Alternative D: 使用 Service Worker 離線快取完整 357 MB 資產
*   **Pros**: 理論上支援完全離線啟動。
*   **Cons**: 撞爆 iOS Cache Storage 配額並引發雙 base 路徑衝突；Standalone 去網址列不需 Service Worker。
*   **Reason for Rejection**: Rejected after technical audit: 改採無 Service Worker 的條件式 Manifest + Apple Meta。

### Alternative E: 封裝原生 App（Capacitor）或僅支援藍牙手把
*   **Pros**: 原生外殼可繞過部分 Safari 限制。
*   **Cons**: 導入上架維護成本或排除無手把手機玩家。
*   **Reason for Rejection**: Rejected by author: Phase 1 以「手機瀏覽器直開可觸控操作」為首要目標。

### Alternative F: 一鍵直進固定 1v1 或預載全套 T1–T5 外部武器 GLB
*   **Pros**: 省掉設定頁或涵蓋英雄武器。
*   **Cons**: 無法切換陣營／場地／難度，或拉高 iOS 首載流量與 VRAM 峰值。
*   **Reason for Rejection**: Rejected by author: 採用 1 頁開戰面板搭配精簡純程序化 T3 步戰裝備池（4–5 件，零外部武器 GLB）。

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Performance & Memory（iOS WebKit Jetsam 防護）**：
    *   `QuickDuelScene` 僅載入 1–2 套對應階級普通人形模板與純程序化武器／競技場，排除全部坐騎（含巨鷹）與 64 塊草地；`KTX2Loader` 行動端 worker 限制為 `1`；backing store 像素壓制於 `<= 1.6M px` 並關閉 MSAA 與戰鬥 HUD `backdrop-filter: blur()`。
    *   「再戰一場」不重複建立 `WebGLRenderer` 或重新解碼 GLB。
*   **Compatibility & Zero Regression**：
    *   Electron（`sagaburst://game/`）與桌面鍵鼠瀏覽器維持原路徑，不掛載觸控覆蓋層與直立阻擋層。
    *   所有純邏輯測試運行於 Node Vitest 環境，遵守 `tests/AGENTS.md`（單 leaf ≤ 100ms、全庫 ≤ 1,000 unique leaf cases、不實例化 Three.js / `Player` / `Game`、不測 DOM layout 像素）。
*   **Rollout & Rollback**：
    *   依 PR 1（平台與輸入／渲染／預載／音訊基礎層）、PR 2（PWA／安全區／直立守衛／裝備彈窗觸控化）、PR 3（觸控覆蓋層與獨立 1v1 `QuickDuelScene`）三階段切分，任一 PR 可獨立合入與回滾。

--------------------------------------------------------------------------------

### Additional Resources

*   專案規則與架構文件：[ai_share/AGENTS.md](../../ai_share/AGENTS.md)、[ai_share/ARCHITECTURE.md](../../ai_share/ARCHITECTURE.md)
*   測試規範：[tests/AGENTS.md](../../tests/AGENTS.md)
*   參考現有競技場實作：`src/arena/DuelArena.ts`、`src/arena/DuelArenaChase.ts`、`src/arena/ArenaEquipmentMenu.ts`、`src/arena/CareerDuelArenaScene.ts`、`src/debug/DuelArenaPreview.ts`

### Future Improvements

*   **Phase 2 — 既有場景觸控擴展**：將已驗證的 `InputControlSession`、`TouchControlsOverlay` 與 `TouchCombatAdapter` 接入 `Game.ts`（Training Ground 與小規模自訂戰鬥）與 `TownScene`（Career 城鎮），並對齊 `SoundManager.ensureCareerAudioRunning` 的 `'interrupted'` 狀態處理與 `#shield-hud` 行動端提示文案解耦。
*   **Phase 2+ — 進階操作與平台能力**：評估外接藍牙手把（Gamepad API）、自訂觸控鍵位與靈敏度滑桿、坐騎騎乘／巨鷹飛行觸控映射，以及跨網路 WebSocket (`wss://`) 多人合作。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

所有實作遵守 **TypeScript + Vite + 原生 Three.js r167 + 原生 HTML/CSS DOM** 約束，以下檔案清單明確標註單一所屬 PR（PR 1 → PR 2 → PR 3），僅列介面、簽章與行為契約。

### Target Files to Create/Modify

#### 1. `src/platform/PlatformCapabilities.ts` (Create — PR 1)
*   **Type / Scope**: Pure TypeScript Platform Policy Module
*   **Proposed Changes**:
    *   定義介面 `PlatformCapabilities`：`{ readonly isElectron: boolean; readonly isTouchMode: boolean; readonly isIOS: boolean; readonly isStandalonePwa: boolean; readonly devicePixelRatio: number }`。
    *   定義輸入快照 `PlatformEnvSnapshot`：`{ protocol: string; hasElectronBridge: boolean; search: string; userAgent: string; maxTouchPoints: number; coarsePointer: boolean; hoverNone: boolean; displayModeStandalone: boolean; navigatorStandalone: boolean; devicePixelRatio: number }`。
    *   匯出純函式 `detectPlatformCapabilities(env: PlatformEnvSnapshot): PlatformCapabilities`：
        *   `isElectron = env.protocol === 'sagaburst:' || env.hasElectronBridge`。
        *   `isTouchMode`：若 `isElectron` 為真則 `false`；否則若 URL query `touch` 為 `'1'` 則 `true`、為 `'0'` 則 `false`（其他無效值忽略）；否則 `env.coarsePointer && env.hoverNone`。
        *   `isIOS = /iPad|iPhone|iPod/.test(env.userAgent) || (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1)`。
        *   `isStandalonePwa = env.displayModeStandalone || env.navigatorStandalone`。
        *   `devicePixelRatio = Number.isFinite(env.devicePixelRatio) && env.devicePixelRatio > 0 ? env.devicePixelRatio : 1`。
    *   匯出 `platformCapabilities()`（瀏覽器單例快取）與 `applyPlatformDocumentAttributes(caps)`（設定 `document.documentElement.dataset.inputMode = caps.isTouchMode ? 'touch' : 'desktop'` 與 `dataset.standalonePwa = caps.isStandalonePwa ? '1' : '0'`）。

#### 2. `src/platform/MobileFeatureGate.ts` (Create — PR 1)
*   **Type / Scope**: Pure TypeScript Feature Policy Module
*   **Proposed Changes**:
    *   定義型別 `MainMenuModeId = 'quick-duel' | 'career' | 'custom' | 'campaign' | 'reference' | 'training' | 'coop'`。
    *   匯出唯讀表 `MOBILE_PHASE1_MODES: ReadonlySet<MainMenuModeId>`（僅包含 `'quick-duel'`）與各模式中文顯示名稱對應表。
    *   匯出 `isModeEnabledOnPlatform(mode: MainMenuModeId, caps: Pick<PlatformCapabilities, 'isTouchMode'>): boolean` 與 `desktopOnlyFooterLabel(caps): string | null`（觸控模式動態組出桌面限定模式清單文案；桌面模式回傳 `null`）。

#### 3. `src/input/InputControlSession.ts` (Create — PR 1)
*   **Type / Scope**: Cross-Scene Input Focus Abstraction
*   **Proposed Changes**:
    *   定義型別 `InputControlMode = 'pointer-lock' | 'touch-active'`。
    *   定義介面 `InputControlSession`：`readonly mode: InputControlMode`、`readonly isActive: boolean`、`readonly requiresPointerLock: boolean`、`acquire(target?: Element): void`、`release(reason?: string): void`、`onActiveChange(listener: (active: boolean) => void): () => void`、`dispose(): void`。
    *   匯出 `createPointerLockSession(allowUnlockedInput: boolean)`：監聽 `document` `pointerlockchange` 同步 `document.pointerLockElement !== null || allowUnlockedInput`；`acquire(target?)` 對目標或 `document.querySelector('canvas') || document.body` 呼叫 `requestPointerLock?.()`；`release()` 呼叫 `document.exitPointerLock?.()`；`dispose()` 透過 `AbortController` 解除監聽。
    *   匯出 `createTouchControlSession()`：初始 `isActive = false`、`requiresPointerLock = false`，僅由 `acquire()` / `release()` 切換 `isActive` 並通知訂閱者，不呼叫 Pointer Lock API。

#### 4. `src/player/PlayerInput.ts` (Modify — PR 1)
*   **Type / Scope**: Core Input Manager
*   **Proposed Changes**:
    *   建構子新增選填參數 `constructor(session?: InputControlSession)`；未傳入時建立預設 `createPointerLockSession(this.allowUnlockedInput)` 並標記自有以於 `dispose()` 銷毀（外部注入者僅取消訂閱）。
    *   移除原有重複 `pointerlockchange` 監聽，改訂閱 `session.onActiveChange(active => { if (!active) this.clear(); this.isLocked = active })` 並於建構末初始化 `this.isLocked = this.session.isActive`。`requestPointerLock(element?)` 委派至 `this.session.acquire(element)`。
    *   當 `session.mode === 'touch-active'` 時，跳過實體 `mousedown` / `mouseup` / `mousemove` 監聽，防止瀏覽器補發相容滑鼠事件造成誤觸攻擊或視角跳動。
    *   新增與實體分離的虛擬通道與方法：
        *   `setVirtualMove(x: number, y: number, sprint: boolean): void`（當 `x === 0 && y === 0` 時將內部虛擬移動設為 `null`）
        *   `getVirtualMove(): Readonly<{ x: number; y: number; sprint: boolean }> | null`
        *   `addVirtualLookDelta(dx: number, dy: number): void`
        *   `setVirtualLeftButton(down: boolean): void` / `triggerVirtualLeftClick(): void` / `triggerVirtualLeftRelease(): void`
        *   `setVirtualRightButton(down: boolean): void`
        *   `setVirtualJump(down: boolean): void` 與唯讀屬性 `get isVirtualJump(): boolean`
    *   將 `isLeftMouseDown` 轉為 `get/set`（合併 `_physicalLeftButtonDown || _virtualLeftButtonDown`），同步更新 `isRightMouseDown`、`consumeLeftGesture()`（同步清除虛擬左鍵與邊緣）、`consumeMouseDelta()` 與 `clear()`（歸零實體與虛擬全部狀態含 `isVirtualJump` 與虛擬移動）。

#### 5. `src/player/Player.ts` & `src/world/NPC.ts` (Modify — PR 1)
*   **Type / Scope**: Player Input Contract & Scoped Humanoid Readiness Guard
*   **Proposed Changes**:
    *   `src/player/Player.ts:869`：`update()` 的 `input` 參數型別擴充選填 `getVirtualMove?: () => Readonly<{ x: number; y: number; sprint: boolean }> | null` 與 `readonly isVirtualJump?: boolean`。
    *   `src/player/Player.ts:1029–1058`：當 `input.getVirtualMove?.()` 回傳非空向量時，計算單位正規化 `moveDir = forward * y + right * x`，呼叫 `getDirectionalMovementFromVector(forward, moveDir)` 取得速度倍率與 `canSprint`，以 `virtualMove.sprint && policy.canSprint` 決定衝刺；為 `null` 時沿用既有 `getDirectionalMovementFromKeyboard`。
    *   `src/player/Player.ts:1235`：步戰跳躍條件改為 `(input.keys['Space'] || input.isVirtualJump) && this.onGround`。
    *   `src/player/Player.ts:380, 390, 395, 403` 與 `src/world/NPC.ts:1032, 1045`：將全域 `HumanoidAssetRegistry.ready` 檢查改為細粒度 `HumanoidAssetRegistry.isVisualReady(config, assetId)`，使按需預載 1–2 套目標階級人形時可正常建構角色。

#### 6. `src/input/TouchStateMachine.ts` (Create — PR 1)
*   **Type / Scope**: Pure TypeScript Multi-Touch State Machine
*   **Proposed Changes**:
    *   零 DOM、零 Three.js 依賴。匯出常數：`TOUCH_JOYSTICK_DEADZONE = 0.15`、`TOUCH_JOYSTICK_MAX_RADIUS_PX = 56`、`TOUCH_SPRINT_THRESHOLD = 0.85`、`TOUCH_SPRINT_MIN_FORWARD = 0.4`、`TOUCH_LOOK_SCALE = 2.8`、`TOUCH_AIM_LOOK_SCALE = 1.25`、`TOUCH_SECONDARY_CANCEL_OFFSET_PX = 48`。
    *   公開介面：`handlePointerDown(slot, pointerId, x, y)`、`handlePointerMove(pointerId, x, y)`、`handlePointerUp(pointerId, x, y)`、`handlePointerCancel(pointerId)`、`setAiming(aiming: boolean)`、`consumeLookDelta(): { dx: number; dy: number }`、`reset()`、`snapshot()`。
    *   左搖桿規則：計算相對起點向量，小於死區輸出 `(0, 0, false)`，否則輸出單位正規化方向與 `sprint = magnitude >= 0.85 && y > 0.4`。
    *   右區鏡頭拖曳：將 `pointermove` CSS px 位移乘以倍率（常態 `2.8`、開鏡 `1.25`，供既有 `0.002 rad/px` 相機換算）累積至 look delta。
    *   副動作鍵（`secondary`）：按下記錄起點 `(originX, originY)`；拖曳時若 `dx <= -48 || dy <= -48` 則設 `secondaryCancelled = true`（放開前拖回即恢復 `false`）；未進入取消區時同指位移亦累加至 look delta。
    *   中斷規則：單指 `handlePointerCancel(pointerId)` 僅釋放該 `pointerId` 並歸零該槽位輸出；`reset()` 釋放全部 `pointerId` 並歸零全部輸出。

#### 7. `src/input/TouchCombatAdapter.ts` (Create — PR 1)
*   **Type / Scope**: Pure TypeScript Combat Gesture Translator
*   **Proposed Changes**:
    *   定義 `TouchSecondaryMode = 'shield' | 'bow' | 'pilum' | 'none'`。
    *   匯出 `resolveSecondaryMode(inv: Pick<InventoryManager, 'shieldEnabled' | 'equippedShield' | 'rangedEnabled' | 'selectedRanged'>): TouchSecondaryMode`：`inv.shieldEnabled && inv.equippedShield` → `'shield'`；否則若 `inv.rangedEnabled && inv.selectedRanged` → `inv.selectedRanged.animationKind === 'pilum' ? 'pilum' : 'bow'`；否則 `'none'`。
    *   透過窄介面驅動 `PlayerInput` 虛擬通道：
        *   `shield`：按住維持 `setVirtualRightButton(true)`，放開歸零。
        *   `bow`：按下送 `setVirtualRightButton(true)` + `setVirtualLeftButton(true)` 並歸零 `pendingReleaseRightFrames = 0`；取消區放開立即清零兩鍵不觸發釋放；有效區放開當幀送 `setVirtualLeftButton(false)` + `triggerVirtualLeftRelease()` 並設 `pendingReleaseRightFrames = 1`，於 `Player.update()` 之後呼叫的 `tick()` 中清除 `setVirtualRightButton(false)`。
        *   `pilum`：按下送 `setVirtualRightButton(true)` 並歸零 `pendingReleaseRightFrames = 0`；取消區放開立即清零右鍵不投擲；有效區放開當幀送 `triggerVirtualLeftClick()` 並設 `pendingReleaseRightFrames = 1`，於後置 `tick()` 清除右鍵。
        *   `attack`：按下送 `triggerVirtualLeftClick()`（當 `secondary` 處於 `bow`／`pilum` 按住中時忽略，避免覆寫 `virtualLeftButton`）；`jump`：按住設 `setVirtualJump(true)`。
        *   `reset()`：清除 `pendingReleaseRightFrames` 並歸零全部虛擬輸出。

#### 8. `src/rendering/SceneRenderer.ts` (Modify — PR 1)
*   **Type / Scope**: Shared Renderer Policy & Resize Lifecycle
*   **Proposed Changes**:
    *   匯出純函式 `resolveRenderProfile(caps: Pick<PlatformCapabilities, 'isTouchMode' | 'devicePixelRatio'>, viewportWidth: number, viewportHeight: number, desktopMaxPixelRatio: number): { maxPixelRatio: number; antialias: boolean }`：桌面端回傳 `{ maxPixelRatio: desktopMaxPixelRatio, antialias: true }`；觸控端於無效視口回退 `1`，否則以 `Math.sqrt(1_600_000 / (viewportWidth * viewportHeight))` 夾於 `[1, 1.5]`（如 1366×1024 約 `1.07`），並設 `antialias: false`。
    *   `SceneRendererOptions` 新增選填 `antialias?: boolean`（預設 `true`）。
    *   擴充 `bindWindowResize(camera, renderer, signal, resolvePixelRatio?)`：同時監聽 `window.resize` 與 `window.visualViewport?.addEventListener('resize', ...)`，以去重後寬高呼叫 `renderer.setSize` 並於提供 `resolvePixelRatio` 時更新 `renderer.setPixelRatio`。
    *   新增 `bindWebGLContextLossGuard(canvas, onLost, signal?)` 攔截 `webglcontextlost`（`preventDefault()`）通知場景顯示可重載提示層。

#### 9. `src/world/RuntimeGltfLoader.ts` (Modify — PR 1)
*   **Type / Scope**: Shared Asset Loader Configuration
*   **Proposed Changes**:
    *   新增 `configureSharedKtx2WorkerLimit(limit: number): void`，於首次建立／使用共用 `KTX2Loader` 時呼叫 `setWorkerLimit(Math.max(1, limit))`。

#### 10. `src/world/HumanoidAssetRegistry.ts` (Modify — PR 1)
*   **Type / Scope**: Tier-Aware Scoped Humanoid Asset Preload
*   **Proposed Changes**:
    *   新增 `isVisualReady(config: CharacterVisualConfig, assetId?: string): boolean`：計算 `resolved = resolveHumanoidAssetId(config, assetId)`，若定義則檢查 `this.assets.has(resolved)`，否則檢查 `this.templates.has(config.faction)`。
    *   新增 `preloadOrdinaryTargets(targets: readonly { faction: CharacterFaction; tier: OrdinarySoldierTier }[], maxConcurrency = 2): Promise<void>`：去重請求清單，T3 載入 `ORDINARY_HUMANOID_ASSETS[faction]` 至 `this.templates`（已存在跳過，載入失敗清除 pending 供重試），T1/T2 呼叫 `preloadAsset(TIERED_ORDINARY_HUMANOID_ASSETS[\`${faction}-t${tier}\`])` 至 `this.assets`；以有界並發佇列執行，不影響既有全量 `preload()`。

#### 11. `src/audio/SoundManager.ts` (Modify — PR 1)
*   **Type / Scope**: iOS Web Audio Interrupt Recovery & Optional Lazy Preload
*   **Proposed Changes**:
    *   修正 `unlockAudio()`（`L153`）：將 `this.ctx.state === 'suspended'` 改為 `this.ctx.state !== 'running' && this.ctx.state !== 'closed'`，涵蓋 `'suspended'` 與 WebKit `'interrupted'` 且不對已關閉 context 呼叫 `resume()`。
    *   建構子新增選填參數 `options?: { preloadOnStart?: boolean }`（預設 `true`，不影響既有呼叫端）。

#### 12. `vite.config.ts` (Modify — PR 2), `src/platform/pwa/icon-180.png` / `icon-512.png` (Create — PR 2) & `tests/release/smoke.mjs` (Modify — PR 2)
*   **Type / Scope**: Web-Only PWA Build Config, Opaque Icons & Release Smoke Assertions
*   **Proposed Changes**:
    *   以 `public/favicon.svg` 產出不透明 `#171411` 底色之 `src/platform/pwa/icon-180.png`（180×180）與 `icon-512.png`（512×512）。
    *   在 `vite.config.ts` 加入條件式 plugin（僅於 `mode !== 'desktop' && mode !== 'test'` 啟用）：建置輸出與 `serve` middleware 提供 `manifest.webmanifest`（`name: "SagaBurst"`, `short_name: "SagaBurst"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `orientation: "landscape"`, `background_color: "#171411"`, `theme_color: "#171411"`, `icons: [{ src: "./icons/icon-180.png", sizes: "180x180", type: "image/png", purpose: "any" }, { src: "./icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" }]`）與兩張圖示檔，並以 `transformIndexHtml` 注入 PWA manifest 與 Apple meta/icon 標籤。
    *   `tests/release/smoke.mjs`：Web 模式驗證 `dist/manifest.webmanifest` 可存取且為合法 JSON、兩張圖示非空可載入；Desktop 模式斷言 `dist-desktop/index.html` 不含 `manifest.webmanifest` 與 `apple-mobile-web-app-*` 標籤。

#### 13. `index.html` (Modify — PR 2)
*   **Type / Scope**: Shell Markup & Safe-Area Viewport
*   **Proposed Changes**:
    *   更新 L5 `<meta name="viewport">` 加入 `viewport-fit=cover`。
    *   將 L1051 `#shield-hud` 完整 inline style（`position:absolute;left:24px;bottom:145px;color:#eee;pointer-events:none`）搬移至 `<style>` 區段，使行動端 CSS 可覆寫定位。
    *   在 `#character-modal`（L1026–1048）新增絕對定位關閉鈕 `<button type="button" id="character-modal-close" aria-label="關閉裝備視窗">×</button>`（≥44×44 CSS px）並於 `<h2>` 右側留白避免標題重疊。

#### 14. `src/platform/ViewportOrientationGuard.ts` & `src/platform/orientation-guard.css` (Create — PR 2)
*   **Type / Scope**: Global Portrait Blocker
*   **Proposed Changes**:
    *   掛載於 `document.body` 的全螢幕遮罩（`id="orientation-guard"`，`z-index: 20000`），僅於 `isTouchMode` 且直向時顯示。
    *   匯出 `ViewportOrientationGuard`（提供 `readonly blocked: boolean`、`subscribe(listener)`、`dispose()`）及單例存取函式供 `QuickDuelScene` 與 `TouchControlsOverlay` 訂閱。

#### 15. `src/ui/EquipmentUI.ts` (Modify — PR 2) & `src/arena/ArenaEquipmentMenu.ts` (Modify — PR 2)
*   **Type / Scope**: Touch-Accessible Equipment Modal & Session Plumbing
*   **Proposed Changes**:
    *   `EquipmentUI`：建構子新增 `onCloseRequest?: () => void`，點擊 `#character-modal-close` 時呼叫 `onCloseRequest ? onCloseRequest() : this.close()`（未傳入時維持既有呼叫端行為）。
    *   `ArenaEquipmentMenu`：建構子新增選填第 7 參數 `options?: { session?: InputControlSession; onEquipChanged?: () => void; onVisibilityChange?: (visible: boolean) => void }`；新增公開 `open(): void` 與 `toggle(): void`；開啟時 `session?.release('equipment')` 並通知 `onVisibilityChange(true)`，關閉時若 `session?.requiresPointerLock !== false` 則恢復鎖鼠、否則呼叫 `session.acquire(canvas)` 並通知 `onVisibilityChange(false)`；轉發 `options?.onEquipChanged?.()`；於 `visible === true` 時以 `stopPropagation()` + `preventDefault()` 攔截 `#character-modal` 外部的 `pointerdown` / `touchstart`。

#### 16. `src/input/TouchControlsOverlay.ts` & `src/input/touch-controls.css` (Create — PR 3)
*   **Type / Scope**: Dual-Thumb Touch HUD & Mobile HUD Layout Overrides
*   **Proposed Changes**:
    *   建立雙拇指操作層（`z-index: 950`，低於 `#lock-overlay: 1000` 與 `#character-modal: 1001`）：左搖桿感應區與浮動視覺搖桿、右區視角拖曳區、右下 3 顆戰鬥鈕（`攻擊`、動態 `舉盾 / 拉弓 / 投擲` 含取消區指示、`跳躍`）、右上 2 顆功能鈕（`背包`、`暫停`）。
    *   監聽 `pointercancel`、`lostpointercapture`、`visibilitychange` 與 `ViewportOrientationGuard` 自動重置。
    *   `touch-controls.css` 限定於 `html[data-input-mode="touch"]` 作用域：
        *   視口與手勢：`100dvh`、`env(safe-area-inset-*)`、`touch-action: none`、`overscroll-behavior: none`。
        *   戰鬥 HUD 重排：左上 `#vital-bars` 與 `#shield-hud`；右上 `#combat-equipment-hud`（置於背包與暫停鈕下方，移除 `#arrow-count-box` 的 `backdrop-filter`）；隱藏 `#controls-hint`。
        *   彈窗與選單矮橫屏適配：調整 `#character-modal` 在 393px 高度的捲動清單與 `.btn-equip` 高度；修正 `#main-menu-container` 短橫屏頂部裁切。
    *   僅於 `import.meta.env.DEV` 支援按住 `Alt` 點擊左搖桿鎖定虛擬第一指，供桌面單滑鼠模擬器測試雙指併發操作。

#### 17. `src/arena/QuickDuelConfig.ts` (Create — PR 3)
*   **Type / Scope**: Pure TypeScript 1v1 Setup & Loadout Spec
*   **Proposed Changes**:
    *   定義 `QuickDuelConfig`: `{ playerFaction: CharacterFaction; arenaId: DuelArenaId; opponentTier: 1 | 2 | 3 }` 與預設值（`viking`、`roman-colosseum`、`2`）。
    *   匯出 `quickDuelPlayerInventorySpec(faction)` 回傳純程序化 T3 步戰裝備池（維京：`viking_axe_t3`、`runic_greatsword`、`round_shield_t3`、`elven_runebow`；羅馬：`centurion_blade`、`runic_greatsword`、`scutum_t3`、`elven_runebow`、`legionary_pilum`）與開局預設配裝（`playerVisualTier: 3`）。
    *   匯出 `quickDuelOpponentLoadout(opponentFaction, tier)`：委派 `getUnitCombatProfile(opponentFaction, 'infantry', tier)` 與 `getOrdinarySoldierHp(opponentFaction, tier)` 回傳對立陣營 T1–T3 步戰配置（無坐騎、無外部武器 GLB）。

#### 18. `src/arena/QuickDuelSetupUI.ts` & `src/arena/quick-duel.css` (Create — PR 3)
*   **Type / Scope**: 1-Page Landscape Pre-Match Selector
*   **Proposed Changes**:
    *   單頁橫屏設定面板（`z-index: 10000`，免捲動容納於橫向視口）：陣營切換、競技場地切換、對手難度（T1／T2／T3）、「開始對決」與「返回主選單」（全數 ≥44×44 CSS px、字級 ≥16px、遵循 safe-area）。

#### 19. `src/arena/QuickDuelScene.ts` (Create — PR 3)
*   **Type / Scope**: Standalone Lightweight 1v1 Arena Scene
*   **Proposed Changes**:
    *   定義 `QuickDuelCallbacks`: `{ onChangeSettings(current: QuickDuelConfig): void; onReturnToMenu(): void }`。
    *   靜態工廠 `QuickDuelScene.create(container, config, callbacks, progress)`：
        *   先呼叫 `resolveRenderProfile` 建立 `WebGLRenderer`（自動執行 `registerTextureRenderer`），綁定 `bindWindowResize`（含動態重算像素比）與 `bindWebGLContextLossGuard`。
        *   行動端呼叫 `configureSharedKtx2WorkerLimit(1)`，呼叫 `HumanoidAssetRegistry.preloadOrdinaryTargets([{ faction: config.playerFaction, tier: 3 }, { faction: opponentFaction, tier: config.opponentTier }], 2)`，不預載坐騎（含巨鷹）、盜匪或 T4/T5 武器。
        *   建立 `createDuelArena(config.arenaId, scene)`、`NavigationWorld`、`ArenaChaseRoute` + `ArenaSupportTracker`、`Player`（`visualTier = 3`）、1 名對立陣營步戰 `NPC`（`opponent.respawnEnabled = false`）、`ThirdPersonCamera`、`InventoryManager`（呼叫 `addWeapon` 填入完整裝備池）、`SkillManager`（固定 Lv.1，不讀寫存檔）、`SoundManager({ preloadOnStart: !caps.isTouchMode })`、`CombatTargetHud`、`QuiverUI`、`DamageNumbers`、`ProjectileContactQuery`、`ArenaPanel`、`ArenaEquipmentMenu`。
        *   綁定常駐 `pointerdown` 監聽於 `ctx.state !== 'running'` 時呼叫 `sound.unlockAudio()`；桌面模式支援點擊鎖鼠與 `Escape` 暫停選單。
        *   對戰主迴圈（於開啟背包、開啟暫停選單、顯示直向遮罩或進入結算後暫停模擬）嚴格依序執行：`navigation.beginFrame()` → `ThirdPersonCamera.update()` → `Player.update()` → `TouchCombatAdapter.tick()` → `TouchStateMachine.setAiming(player.isRangedAimViewActive)` → `NPC`（含 `ArenaChaseRoute`）→ `resolveEntityCollision` / `arena.constrainGroundedBody` → 近戰／投射物（`ProjectileContactQuery`）／`DamageRouter` → HUD 更新。
        *   「再戰一場」以 `opponent.dispose()` 後自快取模板重建 `new NPC(...)`，原地重設 `Player`、箭袋（`quiver.setArrowCount`）與投射物；`dispose()` 完整釋放場景專屬資源（含 `inventory.dispose()`）並保留共享模板資產。

#### 20. `src/ui/MainMenuUI.ts` (Modify — PR 3) & `src/main.ts` (Modify — PR 2 / PR 3)
*   **Type / Scope**: Menu Entry & Top-Level Bootstrap Wiring
*   **Proposed Changes**:
    *   **PR 2（`src/main.ts`）**：在 `bootstrap()` 掛載 UI 與場景前呼叫 `applyPlatformDocumentAttributes(platformCapabilities())`、掛載單例 `ViewportOrientationGuard`，並於 `isTouchMode === true` 時跳過既有存檔自動恢復至 `Game.ts`／`TownScene`。
    *   **PR 3（`src/ui/MainMenuUI.ts` & `src/main.ts`）**：`MainMenuActions` 新增 `onQuickDuel?: () => void` 與選填 `capabilities`；`MainMenuUI` 新增 `#main-menu-quick-duel` 卡片並依 `MobileFeatureGate` 渲染行動主網格與底部提示列；`main.ts` 以動態 `import()` 接線 `onQuickDuel` → `QuickDuelSetupUI` → `QuickDuelScene`（含重入鎖、載入進度與失敗重試／返回主選單遮罩）。

#### 21. `ai_share/ARCHITECTURE.md` (Modify — PR 3)
*   **Type / Scope**: Architecture Contract Documentation
*   **Proposed Changes**:
    *   補充行動平台能力層（`src/platform/`）、`InputControlSession`、純邏輯多指觸控狀態機、階級感知人形預載與獨立 `QuickDuelScene` 的跨模組契約與 Electron PWA 隔離規範。

#### 22. Unit Tests in `tests/` (Create / Modify — Node Vitest, zero DOM/Three.js, ≤ 100ms/leaf)
*   **`tests/ui/PlatformCapabilities.test.ts`** (Create — PR 1): 驗證 Electron 排除觸控、`?touch=1|0` 與無效參數回退、`(pointer: coarse) && (hover: none)` 與觸控筆電區分、`isIOS`（含 iPadOS）、`isStandalonePwa`、`MobileFeatureGate` 開放名單與底部提示，以及 `resolveRenderProfile`（含零視口與 iPhone / iPad / 桌面像素上限）。
*   **`tests/ui/PlayerInputPointerLock.test.ts`** (Modify — PR 1): 補充 `PlayerInput` + `InputControlSession`（`'touch-active'`）生產邊界測試：虛擬移動／跳躍／左鍵／右鍵與實體合併、`clear()` 與 `consumeLeftGesture()` 歸零、`touch-active` 抑制實體滑鼠事件與 `isLocked` 同步。
*   **`tests/movement/TouchControlsState.test.ts`** (Create — PR 1): 驗證 `TouchStateMachine` 與 `TouchCombatAdapter`：多指 `pointerId` 隔離、搖桿死區與前推衝刺、開鏡倍率切換、`resolveSecondaryMode` 對 `shieldEnabled`/`rangedEnabled` 的守衛、弓箭／標槍放開後置 `tick()` 釋放右鍵與取消區中止、重按清除待釋放計數、單指 `pointercancel` 隔離與 `reset()` 全清。
*   **`tests/audio/SoundManagerResume.test.ts`** (Create — PR 1): 驗證偽造 `AudioContext` 處於 `'interrupted'`、`'suspended'` 與 `'closed'` 時 `unlockAudio()` 的行為，以及 `preloadOnStart: false` 不於建構時預抓全部音檔。
*   **`tests/arena/QuickDuelConfig.test.ts`** (Create — PR 3): 驗證精簡裝備池全數為有效純程序化武器／盾牌 ID（`tier <= 3`、不含 `HIGH_TIER_WEAPON_ASSETS` / `BYZANTINE_EQUIPMENT_ASSETS`、`mountId: null`）且對立陣營 T1–T3 配置合法。

---

### Verification Plan

*   **Per-PR Compilation & Typecheck**:
    *   PR 1：`npm run build:web`、`npm run build:desktop`、`npm run typecheck:test`
    *   PR 2：額外確認 `dist/manifest.webmanifest` 與 `dist/icons/icon-*.png` 產出，且 `dist-desktop/index.html` 不含 PWA 標籤
    *   PR 3：同上全套建置檢查
*   **Per-PR Unit Tests & Lint（遵守 `tests/AGENTS.md` 硬門檻）**:
    *   PR 1：`npx vitest run tests/ui/PlatformCapabilities.test.ts tests/ui/PlayerInputPointerLock.test.ts tests/movement/TouchControlsState.test.ts tests/audio/SoundManagerResume.test.ts`（目標 `< 70ms/leaf`，硬上限 `100ms/leaf`）
    *   PR 3：加上 `tests/arena/QuickDuelConfig.test.ts`
    *   完整邏輯與規範檢查：`npm run lint:test` 與本地 `npm test`；PR 驗收以 GitHub Actions CI（`logic / gate`，確認 unique leaf cases ≤ 1,000、單 leaf ≤ 100ms 且全數通過）為準。
*   **Release Smoke Tests（PR 2 / PR 3）**:
    *   `npm run smoke:web`（驗證既有 Web 冒煙無 4xx / console error，以及 `dist/manifest.webmanifest` 合法 JSON 與圖示可載入）
    *   `npm run smoke:desktop`（驗證既有 Electron 桌面冒煙無 4xx / console error，以及 `dist-desktop/index.html` 不含 PWA 標籤）
*   **Simulator & Real-Device QA**:
    *   **Fork 內測（開發期）**：以本機 `vite` 搭配 Chrome DevTools 行動模擬（搭配 DEV `Alt` 鎖定虛擬第一指測試雙指）與 Xcode iOS Simulator 驗證 CUJ 1–3；於桌面瀏覽器與 Electron 驗證 CUJ 4。
    *   **上游 PR 合併前實機冒煙**：將 Fork 發布至 HTTPS（例如 Fork GitHub Pages），於實體 iPhone 15 Pro（Safari + 加入主畫面 Standalone PWA）與 iPad 驗證：連續完成 3 場 1v1 無 WebKit OOM 重載、雙拇指同步走位＋拖曳視角＋蓄力射箭、背包切換盾／弓、直立遮罩暫停與切背景返回音效恢復。

--------------------------------------------------------------------------------

*Drafted & Revised with EGM*
