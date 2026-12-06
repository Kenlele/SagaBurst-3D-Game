# Mobile & Tablet Web Playability (Phase 1: Standalone Lightweight 1v1 Arena)

*   **Author:** kenlai
*   **Status:** Proposed
*   **Date:** 2026-12-06

--------------------------------------------------------------------------------

## Overview

本設計文件定義 **SagaBurst-3D-Game** 第一階段的手機與平板網頁遊玩能力，目標環境為橫向 **iOS 15 Pro+ 手機、iPad 瀏覽器**，以及透過「加入主畫面」啟動的 **Standalone PWA 模式**。

為避免直接改動 5,498 行的 `Game.ts` 大戰場、5,400 行的 `BattleSetupUI` 與複雜的 Career 存檔系統，Phase 1 在主選單新增一個**獨立、輕量、步戰專用的 1v1 競技場模式（`QuickDuelScene`）**。此模式直接複用現有程序化競技場（`createDuelArena`）、玩家與 AI 角色、攝影機、傷害路由與裝備背包介面，並搭配獨立的觸控操作層、強制橫屏遮罩與行動端預載／渲染預算控制，讓開發者能在個人 Fork 中獨立驗證 1v1 實戰流程，再拆分為低衝突的小型 PR 推回上游 `Kenlele/SagaBurst-3D-Game`，同時保證桌面鍵鼠、Electron 桌面包與既有 CI 零回歸。

## The Problem

目前 SagaBurst 僅能在桌面電腦（鍵鼠＋瀏覽器或 Electron）遊玩，手機與平板網頁版面臨四項結構性阻斷：

1. **輸入與介面鎖死**：`PlayerInput.ts` 與多個場景直接依賴桌面 Pointer Lock API（`document.pointerLockElement`）才啟用輸入，並依賴 `Escape` / `Tab` 鍵進行暫停與關閉裝備欄（`#character-modal` 無觸控關閉按鈕）。iOS / iPadOS Safari 不支援 Pointer Lock，導致行動端進場後無法移動、轉視角或退出視窗。
2. **觸控操作與戰鬥契約不匹配**：桌面戰鬥同時需要鍵盤移動、滑鼠轉視角、右鍵舉盾／瞄準與左鍵蓄力釋放。雙拇指觸控無法 1:1 對應鍵鼠並聯操作；同時 `ThirdPersonCamera.ts` 的滑鼠靈敏度（`0.002 rad/px`）在手機半屏拖曳下不足以轉身，既有 HUD 也會直接與左右拇指熱區重疊。
3. **行動端記憶體與渲染過載**：`Game.ts` 進入任何戰鬥前均無條件並行預載 21 個 GLB 人形、所有坐騎（普通／重甲馬、5 種貓、雪豹、柯基、未壓縮 PNG 巨鷹）、高階裝備與 17 支未壓縮 WAV，加上 2× DPR、4× MSAA 與 64 塊雙面草地（`Meadow`），極易觸發 iOS WebKit 單分頁 Jetsam OOM 強制重載；背景切回後 Web Audio 也會因未處理 `'interrupted'` 狀態而永久靜音。
4. **缺少純 1v1 輕量驗證入口**：現行 Custom Battle（`BattleConfig.ts`）強制雙方各至少 1 名 AI（玩家參戰實際最小為 2v1），且預設為 10v10；Career 單挑則緊綁生涯存檔與城鎮場景，無法做為低風險的行動端第一階段切入點。

**解決方向**：建立隔離的行動平台與觸控輸入基礎層，並透過獨立步戰 1v1 競技場入口（複用現成程序化競技場與最小步戰預載）打通「打開網頁 → 強制橫屏 → 進入 1v1 實戰 → 背包切換劍盾／弓箭 → 勝負結算與再戰」完整閉環。

## Goals

*   **行動端可玩閉環**：在橫向 iOS 15 Pro+ / iPad 瀏覽器與 Standalone PWA 模式下，玩家可從主選單一鍵進入獨立步戰 1v1 競技場，完成移動、轉視角、近戰攻擊、舉盾格擋、拉弓蓄力射擊、跳躍、背包換裝、暫停退出與勝負重賽。
*   **強制橫屏與安全區適配**：直立持握時顯示全站最高層級的旋轉提示遮罩並清空輸入／暫停 1v1 戰鬥；橫向時套用 `100dvh`、safe-area 與防瀏覽器手勢劫持，確保雙拇指區不被既有 HUD、Dynamic Island 或 Home Indicator 遮擋。
*   **輕量 Standalone PWA 且零汙染 Electron**：Web 建置支援「加入主畫面」移除 Safari 網址列（僅注入條件式 Manifest 與 Apple Meta，不引入 357 MB Service Worker 快取），Electron `dist-desktop/` 完全不含 PWA 標籤或行動資源。
*   **記憶體與效能節制**：`QuickDuelScene` 僅載入步戰 1v1 實際所需的 1–2 套人形與基礎武器／弓／盾，排除所有坐騎與 64 塊草地，並套用行動渲染檔位（限制像素總量、關閉 MSAA、移除戰鬥 HUD 模糊濾鏡）與 `webglcontextlost` 保護，避免 iOS WebKit OOM。
*   **桌面與 CI 零回歸**：桌面鍵鼠、Electron 桌面版、`npm run build`、`npm run test`、`smoke:web` 與 `smoke:desktop` 行為維持不變；新增純邏輯多指觸控狀態機單元測試（符合 `tests/AGENTS.md` 預算，單 case ≤ 100ms）。

## Non-Goals

*   不從零建立全新 3D 競技場或戰場地圖（直接複用現有 `createDuelArena`）。
*   不改造 `Game.ts`（5,498 行）大戰場、`TrainingGroundUI` 行動化、`BattleSetupUI.ts`（5,400 行）或修改 `BattleConfig` 驗證契約。
*   不涵蓋 Career 生涯城鎮（`TownScene`）、四門 280 人守城戰、Defense Campaign、競技場軍團試煉與戰俘越獄。
*   不涵蓋坐騎騎乘、巨鷹（Xongkoro）飛行操控、軍隊編組／列陣（Formation）指令、手機端 LAN Co-op 或藍牙手把（Gamepad API）。
*   不封裝原生 App（Capacitor / Cordova），也不引入 Service Worker 離線快取 357 MB 遊戲資產。

## Open Questions

目前無未決開放問題；原列三項架構決策（1 頁式開戰面板、主選單行動呈現策略、T3 精簡純程序化裝備池）皆已由作者拍板並反映於下方 Technical Plan。

## Critical User Journeys (CUJs)

### CUJ 1: 手機橫屏進入 1v1 競技場並完成近戰對決

*   **Given**: 使用者以 iPhone 15 Pro（橫向 Safari 或 Standalone PWA）開啟 SagaBurst 網頁，且未連接鍵鼠。
*   **When**: 使用者在主選單點擊「快速 1v1 競技場」入口，於 1 頁開戰面板選擇陣營、場地與對手難度後開戰；待輕量步戰資源載入完成，左手操作虛擬搖桿移動／推滿衝刺、右手拖曳右半螢幕旋轉視角，並點擊攻擊、舉盾與跳躍鍵與 1 名 AI 對手交戰至任一方倒下。
*   **Then**: 全程不出現桌面「點擊鎖定滑鼠」阻斷層、不觸發頁面捲動或縮放、音效在首觸後正常播放；任一方 HP 歸零後顯示勝負結算畫面，提供「再戰一場」、「更換設定」與「返回主選單」按鈕且皆可正常觸控。

### CUJ 2: 戰鬥中透過背包按鈕切換盾牌與弓箭並蓄力射擊

*   **Given**: 玩家正在 1v1 競技場中手持近戰武器與盾牌（右側副鍵顯示「舉盾」）。
*   **When**: 玩家點擊右上「背包」按鈕，在 `#character-modal` 中卸下盾牌並裝備弓箭，點擊觸控 `×` 關閉按鈕返回戰鬥，接著長按右側動態切換出的「拉弓」按鈕蓄力、按住同時微調手指方向瞄準 AI，再放開按鈕。
*   **Then**: 開啟背包期間 AI 行動與計時完全暫停、既有觸控輸入歸零；關閉背包後右側副鍵自動更新為「拉弓」；按住時間越長蓄力越滿，放開按鈕確實射出箭矢（不因同幀釋放瞄準而被取消）並能對 AI 造成傷害；拖入取消區放開則中止射擊不耗箭。

### CUJ 3: 戰鬥途中將手機轉為直立或切換 App 後返回

*   **Given**: 玩家正在橫向 1v1 競技場中進行移動或按住舉盾／蓄力。
*   **When**: 玩家將手機轉為直立方向，或切換至其他 App 再切回 Safari／PWA。
*   **Then**: 轉為直立時立即覆蓋最高層級旋轉提示遮罩（高於所有選單與 HUD）、清空所有進行中的觸控狀態避免卡鍵、並暫停 AI 與戰鬥計時；轉回橫向後恢復可操作狀態，切回 App 後首次觸碰可自動喚醒處於 `'interrupted'` 狀態的 iOS Web Audio。

### CUJ 4: 桌面鍵鼠與 Electron 桌面版零回歸

*   **Given**: 開發者或一般玩家在桌面瀏覽器（鍵鼠）或 Electron 桌面版（`sagaburst://game/`）開啟遊戲。
*   **When**: 啟動主選單、進入自訂戰鬥、訓練場或生涯模式，或執行 `npm run build`、`npm run test`、`smoke:web`、`smoke:desktop`。
*   **Then**: 桌面端與 Electron 完全不掛載觸控 HUD 或直立阻擋層、Electron 打包產物不含 PWA manifest／meta，原本 Pointer Lock 與鍵鼠操作以及所有自動化測試與冒煙驗證全數通過。

## Technical Plan (Architecture)

### 系統整體架構與資料流

Phase 1 將行動平台偵測、橫屏守衛、多指觸控狀態機與輕量 1v1 場景隔離於獨立模組（`src/platform/`、`src/input/`、`src/arena/QuickDuel*`），透過 `InputControlSession` 與 `PlayerInput` 虛擬輸入通道接軌既有戰鬥核心，完全不修改 `Game.ts`、`TownScene.ts`、`BattleSetupUI.ts` 與 `BattleConfig.ts`。

```text
[ index.html + vite.config.ts (mode !== 'desktop' 條件式 PWA Manifest/Meta) ]
                                    │
                                    ▼
                             [ src/main.ts ]
                    ┌───────────────┴────────────────┐
                    ▼                                ▼
  [ PlatformCapabilities ]              [ ViewportOrientationGuard ]
  (排除 Electron / ?touch / coarse)     (z-index: 20000 直立遮罩 + pause 回呼)
                    │
                    ▼
          [ MobileFeatureGate ] ──▶ [ MainMenuUI ]
          (Phase 1 可玩/桌面限定名單)    (主網格：快速 1v1 + 圖鑑；底部單行桌面提示)
                                          │
                                          ▼
                                 [ QuickDuelSetupUI ]
                          (1 頁橫屏：陣營 / 競技場 / T1-T3)
                                          │
                                          ▼
                                  [ QuickDuelScene ]
       ┌──────────────────┬───────────────┴───────────────┬──────────────────┐
       ▼                  ▼                               ▼                  ▼
[ Scoped Preload ]  [ SceneRenderer ]             [ 既有戰鬥核心 ]      [ ArenaEquipmentMenu ]
HumanoidAssetReg    RenderProfile(DPR/no-MSAA)    createDuelArena       EquipmentUI + 觸控 × 鍵
.preloadFactions    visualViewport resize         Player / NPC          (開啟時凍結模擬)
(僅1-2套人形,0坐騎)  webglcontextlost 處理          DamageRouter / Arrow
ktx2 worker=1                                     SoundManager(interrupted)
                                                        ▲
                                                        │ (既有讀取契約 + 虛擬移動向量)
                                                 [ PlayerInput ]
                                                ▲               ▲
                                                │               │
                                     [ InputControlSession ]  [ TouchCombatAdapter ]
                                     (pointer-lock | touch)   ▲ (1-frame 延遲釋放拉弓)
                                                              │
                                                     [ TouchStateMachine ] (純 TS, 無 DOM)
                                                              ▲
                                                   [ TouchControlsOverlay ]
                                                   (左搖桿 / 右視角 / 攻 / 舉盾或拉弓 / 跳 / 背包 / 暫停)
```

---

### 核心模組設計

#### 1. 平台能力偵測與功能閘門（`src/platform/`）
*   **`PlatformCapabilities.ts`**（純函式解析，可於 Node Vitest 測試）：
    *   回傳唯讀能力物件：`{ isElectron, isTouchMode, isIOS, isStandalonePwa, devicePixelRatio }`。
    *   `isTouchMode` 判定優先序嚴格固定：
        1. 若為 Electron（`location.protocol === 'sagaburst:'` 或存在 `window.sagaburstCoop`），一律為 `false`。
        2. 若 URL 含 `?touch=1`（或 `?touch=0`），依參數覆寫（供開發與模擬器快速測試）。
        3. 否則檢查媒體查詢 `(pointer: coarse) and (hover: none)`，避免誤判 Windows 觸控筆電。
    *   啟動時於 `document.documentElement` 寫入 `data-input-mode="touch" | "desktop"`，做為所有行動端 CSS 覆寫的唯一作用域。
*   **`MobileFeatureGate.ts`**：
    *   集中宣告行動觸控模式下 Phase 1 開放入口（`quick-duel`、`reference`）與桌面限定清單（`career`、`custom`、`campaign`、`training`、`coop`）。
    *   `MainMenuUI` 查詢此閘門：行動模式主網格僅渲染開放入口，底部附單行提示列自動由桌面限定清單組合文案（Phase 2 解鎖任一模式只需改此名單，主網格與提示列同步更新）；桌面模式維持原有 6 張卡片並追加「快速 1v1 競技場」入口。
*   **`ViewportOrientationGuard.ts` + `orientation-guard.css`**：
    *   於 `src/main.ts` 頂層掛載單一覆蓋層（`z-index: 20000`，高於 `MainMenuUI: 10000` 與 `ArenaPanel: 10002`）。
    *   僅在 `isTouchMode === true` 時生效，監聽 `matchMedia('(orientation: portrait)')`、`resize` 與 `visualViewport.resize`。
    *   進入直向時：顯示「請將裝置轉為橫向」遮罩、廣播 `onBlockedChange(true)` 通知活動場景立即執行 `input.clear()` 與暫停模擬迴圈；轉回橫向時解除遮罩並通知恢復。

#### 2. 跨場景控制會話與 `PlayerInput` 虛擬輸入通道（`src/input/`、`src/player/`）
*   **`InputControlSession.ts`**：
    *   封裝控制焦點契約：`readonly mode: 'pointer-lock' | 'touch-active'`、`readonly isActive: boolean`、`readonly requiresPointerLock: boolean`、`acquire(target?: Element)`、`release(reason?: string)`、`onActiveChange(listener)`。
    *   `'pointer-lock'` 模式完全委託現有 `document.pointerLockElement !== null || allowUnlockedInput` 邏輯，桌面端行為零變動。
    *   `'touch-active'` 模式以「進入戰鬥後為 active；開啟背包、暫停選單、結算畫面或直向遮罩時 `release()` 變為 inactive」驅動，徹底不依賴 iOS Safari 不支援的 Pointer Lock API。
*   **`PlayerInput.ts` 最小增量擴充**：
    *   新增選填建構參數 `session?: InputControlSession`（預設建立 `'pointer-lock'` 會話，既有所有呼叫點零修改）。
    *   新增獨立的虛擬輸入通道（與實體鍵鼠欄位分離儲存，不寫入實體 `keys`）：
        *   `setVirtualMove(x: number, y: number, sprint: boolean): void`（`x` 右正左負、`y` 前正後負，範圍 `[-1, 1]`）
        *   `getVirtualMove(): { x: number; y: number; sprint: boolean } | null`
        *   `addVirtualLookDelta(dx: number, dy: number): void`
        *   `setVirtualLeftButton(down: boolean): void` / `triggerVirtualLeftClick(): void` / `triggerVirtualLeftRelease(): void`
        *   `setVirtualRightButton(down: boolean): void`
        *   `setVirtualJump(down: boolean): void`
    *   讀取屬性（`isLeftMouseDown`、`isRightMouseDown`、`consumeLeftClick()`、`consumeLeftClickRelease()`、`consumeMouseDelta()`、`keys['Space']`、`clear()`）自動合成實體與虛擬狀態，並在觸控模式下忽略瀏覽器補發的相容滑鼠事件，防止雙重觸發或幽靈攻擊。
    *   `Player.ts` 僅在移動計算處（L1032–1058）優先讀取 `input.getVirtualMove()`：有值時轉為世界方向向量並直接呼叫 `src/movement/DirectionalMovement.ts`（L90）既有的 `getDirectionalMovementFromVector`；為 `null` 時 100% 沿用原本 `getDirectionalMovementFromKeyboard`。

#### 3. 純邏輯多指觸控狀態機與戰鬥轉接（`src/input/TouchStateMachine.ts`、`TouchCombatAdapter.ts`、`TouchControlsOverlay.ts`）
*   **`TouchStateMachine.ts`**（零 DOM、零 Three.js，可直接於 Node Vitest 驗證）：
    *   嚴格追蹤每個觸控區域的 `pointerId`：`joystickPointerId`、`lookPointerId`、`actionPointers: Map<ActionSlot, number>`，避免多指互搶。
    *   **左半區浮動搖桿**：以手指落點為圓心（限制於安全區內），死區半徑 `15%`、最大半徑 `56 CSS px`；輸出正規化 `(x, y)`；當推動幅度 `>= 85%` 且前向分量 `y > 0.4` 時自動輸出 `sprint = true`。
    *   **右半區鏡頭拖曳**：以 `pointermove` 位移乘以觸控專屬倍率（常態約 `2.8×` 桌面 `0.002 rad/px`，約半屏拖曳可轉 120°–150°；開鏡 28° FOV 時乘以 `0.45×` 利於精細瞄準）。
    *   **中斷安全契約**：收到 `pointercancel`、`lostpointercapture`、`visibilitychange`（`hidden`）、直向鎖定或開啟 Modal 時，清空全部 `pointerId` 與虛擬輸出。
*   **`TouchCombatAdapter.ts`**（純邏輯動作轉譯，對接 `Player.ts` 與 `RangedAimGate.ts`）：
    *   依 `InventoryManager` 當前裝備決定右側副動作鍵模式（`mode: 'shield' | 'bow' | 'pilum' | 'none'`）：
        *   **`shield`（持盾）**：按住維持 `setVirtualRightButton(true)`，同時允許該手指 `pointermove` 注入視角旋轉增量；放開即 `setVirtualRightButton(false)`。
        *   **`bow`（裝備弓箭、未持盾）**：按下即送 `setVirtualRightButton(true)` + `setVirtualLeftButton(true)` 進入瞄準與蓄力（按越久蓄越滿），同指 `pointermove` 同步微調準星；若手指拖入按鈕旁「取消區」則立即清掉左鍵與右鍵中止不耗箭；於有效區放開時，**第 N 幀先執行 `setVirtualLeftButton(false)` + `triggerVirtualLeftRelease()` 並維持 `virtualRightButton = true`**，讓 `Player.ts:966-996` 在該幀完成發射，**第 N+1 幀 `tick()` 再清除 `setVirtualRightButton(false)`**。
        *   **`pilum`（裝備標槍、未持盾）**：按下維持 `setVirtualRightButton(true)` 進瞄準、同指拖曳微調；放開時第 N 幀執行 `triggerVirtualLeftClick()` 投出，第 N+1 幀釋放 `setVirtualRightButton(false)`，滿足 `RangedAimGate.ts:26-34` 的重按重置契約。
    *   **主攻擊鍵**：單擊／連點執行 `triggerVirtualLeftClick()`（近戰揮擊／徒手出拳）。
    *   **跳躍鍵**：按下設 `setVirtualJump(true)`、放開歸零。
*   **`TouchControlsOverlay.ts` + `touch-controls.css`**：
    *   所有按鈕最小觸控面積 `>= 44×44 CSS px`（核心攻擊與副動作鍵建議 `64–76 CSS px`），容器設定 `touch-action: none`、`-webkit-user-select: none`、`-webkit-touch-callout: none`、`overscroll-behavior: none`。
    *   版面配置（避開 Dynamic Island 與 Home Indicator `env(safe-area-inset-*)`）：
        *   左下：左搖桿感應區（視覺圓盤浮動跟隨落點）。
        *   左上：重排後的緊湊 `#vital-bars`（血量／耐力）與 `#shield-hud`（改由 CSS 定位，移除 `index.html:1051` inline style）。
        *   中上：極簡 1v1 雙方血條／狀態列（壓縮在 `top <= 56px` 以內，不顯示羅盤與軍隊指令 HUD）。
        *   右上：緊湊「背包」鈕（開啟 `ArenaEquipmentMenu`）＋「暫停」鈕（開啟暫停／切換設定／返回主選單面板）＋ `#quiver-hud`（僅持遠程時顯示箭數）。
        *   右下：攻擊鍵、動態副動作鍵（舉盾／拉弓／投擲，附拖曳取消指示）與跳躍鍵；右半背景空白區為視角拖曳區。
    *   `#character-modal` 改造：新增固定於右上角的 `×` 關閉按鈕（≥44×44 CSS px）；在 `html[data-input-mode="touch"]` 下套用矮橫屏緊湊樣式（確保 `393px` 高度下物品清單保有足夠垂直捲動區，保留 `touch-action: pan-y`），且 `.btn-equip` 高度放大至 ≥40px。
    *   DEV 單指開發輔助（僅 `import.meta.env.DEV`）：按住 `Alt` 點擊左搖桿可鎖定虛擬第一指方向，方便在電腦單滑鼠模擬器測試「邊走邊轉視角與蓄力射箭」。

#### 4. 獨立輕量 1v1 競技場模式（`src/arena/QuickDuelSetupUI.ts`、`QuickDuelScene.ts`）
*   **`QuickDuelSetupUI.ts`**（1 頁式開戰面板）：
    *   緊湊橫屏卡片（符合 `>= 44px` 按鈕、字級 `>= 16px` 防止 iOS Safari 自動縮放、外層修正 flex 頂部裁切）：
        *   **玩家陣營**：維京（Viking）／羅馬（Roman）
        *   **競技場地**：羅馬競技場（`roman-colosseum`）／維京英靈殿（`viking-valhalla`）
        *   **對手難度**：T1 新兵／T2 士兵／T3 老兵（影響對手基礎 HP 與普通兵種裝備階級）
        *   動作按鈕：「開始對決」／「返回主選單」
*   **`QuickDuelScene.ts`**（獨立場景生命週期，不碰 `Game.ts` 與 Career 存檔）：
    *   **最小化宣告式預載**：
        *   在 `HumanoidAssetRegistry` 新增 `preloadFactions(factions: readonly CharacterFaction[])`（僅呼叫 `loadTemplate` 載入實際登場的 1–2 個普通人形陣營模板，不載入 `BANDIT_ASSET` 與未使用階級，將預載由 21 個 GLB 縮減至 3–6 個 GLB；完全不載入任何坐騎或 T4/T5 武器 GLB）。
        *   行動端將 `sharedKtx2Loader()` 的 worker 上限設為 `1`（或 `2`），以有界並發載入，壓低 iOS WASM 記憶體峰值。
    *   **精簡 T3 純程序化步戰裝備池（零外部武器 GLB）**：
        *   維京：`viking_axe_t3`（單手）、`runic_greatsword`（雙手）、`round_shield_t3`（盾）、`recurve_longbow`（弓）；開局預設裝備 `viking_axe_t3` + `round_shield_t3`。
        *   羅馬：`centurion_blade`（單手）、`runic_greatsword`（雙手）、`scutum_t3`（盾）、`recurve_longbow`（弓）、`legionary_pilum`（標槍）；開局預設裝備 `centurion_blade` + `scutum_t3`。
        *   透過既有 `InventoryManager` + `SkillManager`（固定 Lv.1 基準，不寫入任何 `localStorage` 存檔）與 `ArenaEquipmentMenu`（新增公開 `open()` / `toggle()` 方法與觸控事件防穿透）讓玩家隨時點「背包」自由換裝。
    *   **戰鬥與勝負迴圈**：
        *   呼叫 `createDuelArena(arenaId, scene)` 建出平地與圍牆邊界（零 `Meadow` 草地）；依 `arena.spawns.player` 與 `arena.spawns.opponent` 生成 `Player` 與 1 名 `Faction.ENEMY` 步戰 `NPC`（對立陣營、所選 T1–T3 階級與標準 T1–T3 裝備）。
        *   每幀在非暫停狀態（未開背包、未開暫停選單、未被直向遮罩阻擋、未結算）下推進 `Player`、`ThirdPersonCamera`、`NPC`（含 `NavigationWorld`）、近戰 `WeaponSweep` / 徒手接觸、`ArrowProjectile` 碰撞與 `DamageRouter` 結算。
        *   任一方 HP 歸零即鎖定勝負，顯示結果面板（勝／敗、耗時、造成傷害）與三顆觸控按鈕：「再戰一場（不重載資產直接原地重置）」、「更換設定」、「返回主選單」。
    *   **完整資源釋放**：`dispose()` 銷毀場景專屬資源（`arena.dispose()`、`player.dispose()`、`opponent.dispose()`、投射物、事件監聽器、`TouchControlsOverlay`、`ArenaEquipmentMenu`、`renderer.dispose()`），嚴格遵守 `ai_share/AGENTS.md` 契約不銷毀共享模型 geometry/material/texture。

#### 5. 渲染檔位、iOS Web Audio 與條件式 Web PWA 隔離
*   **`src/rendering/SceneRenderer.ts`**：
    *   新增 `resolveRenderProfile(capabilities: PlatformCapabilities, viewportWidth: number, viewportHeight: number)`：
        *   桌面端維持原 `maxPixelRatio` 與 `antialias: true` 不變。
        *   行動觸控端以總像素預算上限（`<= 1.6M px`）夾制 `pixelRatio`（iPhone ≤ `1.5`、大尺寸 iPad ≤ `1.25`），預設 `antialias: false` 降低 Apple GPU MSAA 頻寬與溫控降頻。
    *   強化 `bindWindowResize` 同時監聽 `window.resize` 與 `window.visualViewport?.addEventListener('resize', ...)`，並對相同寬高做去重。
    *   掛載 `webglcontextlost` 監聽器（呼叫 `event.preventDefault()` 並顯示可點擊重載的提示層），避免背景記憶體回收後黑屏卡死。
*   **`src/audio/SoundManager.ts`**：
    *   `unlockAudio()` 改為檢查 `ctx.state !== 'running'`（同時覆蓋 `'suspended'` 與 iOS 背景切回的 `'interrupted'`）。
    *   在 `QuickDuelScene` 綁定常駐輕量 `pointerdown` 監聽（僅在 `state !== 'running'` 時呼叫 `unlockAudio()`），且不強制預解碼與 1v1 無關的大量軍團語音 WAV。
*   **`vite.config.ts`（條件式 PWA，Electron 零汙染）**：
    *   撰寫內嵌 Vite plugin，僅於 `mode !== 'desktop'` 時：
        1. 於建置輸出發射相對路徑 `manifest.webmanifest`（`name: "SagaBurst"`, `short_name: "SagaBurst"`, `start_url: "./"`, `scope: "./"`, `display: "standalone"`, `orientation: "landscape"`, `background_color: "#171411"`, `theme_color: "#171411"`，圖示路徑為相對 `./icons/...`）。
        2. 透過 `transformIndexHtml` 注入 `<link rel="manifest" href="./manifest.webmanifest">`、`<meta name="apple-mobile-web-app-capable" content="yes">`、`<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">` 與 `<link rel="apple-touch-icon" href="./icons/icon-180.png">`。
    *   `mode === 'desktop'`（`npm run build:desktop`）完全跳過該 plugin，確保 `dist-desktop/` 與 `tests/release/smoke.mjs --desktop` 零異動、零 4xx、零 console error。
    *   `index.html` 全站補上 `viewport-fit=cover` 於 `<meta name="viewport">`。

## Alternatives Considered

### Alternative A: 從零新建一張全新的 1v1 3D 競技場地圖

*   **Pros**: 可完全客製化極簡平面場地幾何與尺寸，不依賴既有競技場佈局。
*   **Cons**: 需從頭開發與測試 3D 視覺、碰撞體（`ObstacleData`）、出生點、邊界約束與導航相容性；對核心瓶頸（Pointer Lock、雙拇指觸控、GLB 全量預載 OOM）完全沒有幫助。
*   **Reason for Rejection**: Rejected after codebase audit: 專案已內建兩座純程序化、無 64 塊 `Meadow` 草地開銷、自帶平地碰撞與雙人出生點的 `DuelArena`（`roman-colosseum` 與 `viking-valhalla`），重刻地圖屬於重複造輪子。

### Alternative B: 直接改造 `Game.ts` 與 `BattleSetupUI.ts`（並放寬 `BattleConfig` 驗證）

*   **Pros**: 訓練場與自訂戰鬥在 Phase 1 即可直接上線行動版，不需新增 `QuickDuelScene`。
*   **Cons**: `Game.ts`（5,498 行）與 `BattleSetupUI.ts`（5,400+ 行含 CSS）耦合戰役、生涯、多人鏡像與全量預載（21 GLB + 全坐騎 + 17 WAV）；直接修改 `validateBattleConfig` 允許 0 友軍 AI 亦會動搖既有自訂戰鬥驗證與單元測試，且極易與上游迭代產生嚴重合併衝突。
*   **Reason for Rejection**: Rejected by author: Phase 1 應以獨立輕量 `QuickDuelScene` 隔離開發與測試，降低個人 Fork 回推上游 PR 的衝突與回歸風險；大戰場行動化留待 Phase 2 複用同一套觸控基礎層接入。

### Alternative C: 在戰鬥 HUD 內做自動卸盾／滾輪武器輪盤來解盾弓互斥

*   **Pros**: 玩家無須開啟背包即可在戰鬥中一鍵從持盾切換至射弓。
*   **Cons**: 須在觸控層介入 `InventoryManager` 互斥與耐久狀態，並在戰鬥 HUD 額外增加武器輪盤／切裝按鈕佔用珍貴的手機橫屏操作空間；若沿用訓練場滾輪循環更會因多件物品導致連按不便。
*   **Reason for Rejection**: Rejected by author: 玩家透過觸控 HUD 上的「背包」按鈕開啟既有 `EquipmentUI`（附觸控關閉鈕並暫停模擬）自由裝備盾牌或弓箭即可，直接沿用原裝備契約，不增加戰鬥介面複雜度。

### Alternative D: 使用 Service Worker 離線快取完整 357 MB 遊戲資產

*   **Pros**: 理論上在完全離線環境也可從主畫面直接啟動。
*   **Cons**: `public/` 資產達 357 MB，預快取會立即撞爆 iOS Safari / PWA Cache Storage 配額並引發更新失效與 `tests/release/smoke.mjs` 雙 base（`/` vs `/SagaBurst-3D-Game/` vs `sagaburst://game/`）路徑衝突；且 iOS Standalone 移除網址列本身不需要 Service Worker。
*   **Reason for Rejection**: Rejected after technical audit: Phase 1 採無 Service Worker 的條件式 Manifest + Apple Meta（僅在 `mode !== 'desktop'` 注入），以最小複雜度達成全螢幕 PWA 並確保 Electron 零汙染。

### Alternative E: 封裝原生 App（Capacitor）或僅支援外接藍牙手把（Gamepad API）

*   **Pros**: 原生 App 可繞過部分 Safari 視口限制；Gamepad API 較接近桌面按鍵數量。
*   **Cons**: Capacitor 導入 Xcode/Android 雙平台打包、簽章與上架維護成本；僅支援手把則排除絕大多數沒有外接手把的手機網頁玩家，無法驗證手機直接觸控遊玩性。
*   **Reason for Rejection**: Rejected by author: Phase 1 以「手機瀏覽器直開可操作」為首要目標，觸控是必要基礎能力。

### Alternative F: 一鍵直進固定 1v1 或預載全套 T1–T5 步戰武器 GLB

*   **Pros**: 一鍵直進可省掉一個設定頁；全套 T1–T5 武器可涵蓋英雄級武器模型。
*   **Cons**: 一鍵直進固定組合無法在遊戲內切換陣營、另一座競技場與 T1–T3 難度；載入 T4/T5 外部武器 GLB（`Paladin`/`HighTier`/`Byzantine`）則增加 iOS 首載流量與 KTX2 VRAM 峰值，且數十件裝備在手機矮橫屏背包捲動冗長。
*   **Reason for Rejection**: Rejected by author: 採用輕量 1 頁開戰面板（陣營／競技場／T1–T3）搭配精簡 T3 純程序化步戰裝備池（4–5 件，零外部武器 GLB），在可測性、操作效率與 iOS 記憶體預算間取得平衡。

--------------------------------------------------------------------------------

## Non-Functional Requirements

*   **Performance & Memory（iOS WebKit Jetsam 防護）**：
    *   `QuickDuelScene` 僅載入 1–2 套普通人形模板（3–6 個 GLB）與純程序化武器／競技場，排除全部坐騎與 64 塊草地；`KTX2Loader` 行動端 worker 限制為 `1`；backing store 像素壓制於 `<= 1.6M px` 並關閉 MSAA 與戰鬥 HUD `backdrop-filter: blur()`。
    *   「再戰一場」原地重設角色、血量、箭袋與狀態，不重複建立 `WebGLRenderer` 或重新解碼 GLB。
*   **Compatibility & Zero Regression**：
    *   Electron（`sagaburst://game/`）與桌面鍵鼠瀏覽器維持 100% 原路徑，不掛載觸控覆蓋層與直立阻擋層。
    *   所有純邏輯測試運行於 Node Vitest 環境，遵守 `tests/AGENTS.md`（單 case ≤ 100ms、不實例化 Three.js / `Player` / `Game`、不測 DOM layout 像素）。
*   **Rollout & Rollback**：
    *   新功能集中於獨立目錄與獨立場景入口，可拆分為 3 份獨立 PR 漸進合入上游；任何單一 PR 均可獨立回滾而不影響桌面主流程。

--------------------------------------------------------------------------------

### Additional Resources

*   專案規則與架構文件：[ai_share/AGENTS.md](../../ai_share/AGENTS.md)、[ai_share/ARCHITECTURE.md](../../ai_share/ARCHITECTURE.md)
*   測試規範：[tests/AGENTS.md](../../tests/AGENTS.md)
*   參考現有競技場實作：`src/arena/DuelArena.ts`、`src/arena/ArenaEquipmentMenu.ts`、`src/arena/CareerDuelArenaScene.ts`、`src/debug/DuelArenaPreview.ts`

### Future Improvements

*   **Phase 2 — 既有場景觸控擴展**：將已驗證的 `InputControlSession`、`TouchControlsOverlay` 與 `TouchCombatAdapter` 接入 `Game.ts`（Training Ground 與小規模自訂戰鬥）與 `TownScene`（Career 城鎮），並針對 `Game.create()` 實作與 `QuickDuelScene` 同源的宣告式 Scoped Preload。
*   **Phase 2+ — 進階操作與平台能力**：評估外接藍牙手把（Gamepad API）、自訂觸控鍵位與靈敏度滑桿、坐騎騎乘／巨鷹飛行觸控映射，以及跨網路 WebSocket (`wss://`) 多人合作。

--------------------------------------------------------------------------------

## Detailed Implementation Plan

所有實作嚴格遵守 **TypeScript + Vite + 原生 Three.js r167 + 原生 HTML/CSS DOM** 約束，並依建議的 3 份上游 PR 順序排列於單一檔案清單中（以下僅列介面、簽章與行為契約，不含實作程式碼）。

### Target Files to Create/Modify

#### 1. `src/platform/PlatformCapabilities.ts` (Create)
*   **Type / Scope**: Pure TypeScript Platform Policy Module (PR 1)
*   **Proposed Changes**:
    *   定義介面 `PlatformCapabilities`：`{ readonly isElectron: boolean; readonly isTouchMode: boolean; readonly isIOS: boolean; readonly isStandalonePwa: boolean; readonly devicePixelRatio: number }`。
    *   匯出純函式 `detectPlatformCapabilities(env: PlatformEnvSnapshot): PlatformCapabilities`（注入 `protocol`、`hasElectronBridge`、`search`、`userAgent`、`maxTouchPoints`、`coarsePointer`、`hoverNone`、`standalone`、`devicePixelRatio`，使 Node Vitest 可完整測邊界）。
    *   固定判定優先序：`isElectron = protocol === 'sagaburst:' || hasElectronBridge`；若 `isElectron` 為真則 `isTouchMode` 恆為 `false`；其次檢查 URL query `?touch=1|0`；否則採 `coarsePointer && hoverNone`。
    *   匯出 `platformCapabilities()`（瀏覽器單例快取）與 `applyPlatformDocumentAttributes(caps)`（於 `document.documentElement` 設定 `data-input-mode="touch" | "desktop"` 與 `data-standalone-pwa="1" | "0"`）。

#### 2. `src/platform/MobileFeatureGate.ts` (Create)
*   **Type / Scope**: Pure TypeScript Feature Policy Module (PR 1 / PR 3)
*   **Proposed Changes**:
    *   定義型別 `MainMenuModeId = 'quick-duel' | 'career' | 'custom' | 'campaign' | 'reference' | 'training' | 'coop'`。
    *   匯出唯讀表 `MOBILE_PHASE1_MODES: ReadonlySet<MainMenuModeId>`（僅包含 `'quick-duel'` 與 `'reference'`）與各模式中文顯示名稱對應表。
    *   匯出 `isModeEnabledOnPlatform(mode: MainMenuModeId, caps: Pick<PlatformCapabilities, 'isTouchMode'>): boolean` 與 `desktopOnlyFooterLabel(caps): string | null`（觸控模式動態組出桌面限定模式清單文案；桌面模式回傳 `null`）。

#### 3. `src/input/InputControlSession.ts` (Create)
*   **Type / Scope**: Cross-Scene Input Focus Abstraction (PR 1)
*   **Proposed Changes**:
    *   定義型別 `InputControlMode = 'pointer-lock' | 'touch-active'`。
    *   定義介面 `InputControlSession`：
        *   `readonly mode: InputControlMode`
        *   `readonly isActive: boolean`
        *   `readonly requiresPointerLock: boolean`
        *   `acquire(target?: Element): void`
        *   `release(reason?: string): void`
        *   `onActiveChange(listener: (active: boolean) => void): () => void`
        *   `dispose(): void`
    *   匯出 `createPointerLockSession(allowUnlockedInput: boolean)`（封裝既有 `document.pointerLockElement !== null || allowUnlockedInput` 與 `pointerlockchange` 監聽，維持桌面零變更）與 `createTouchControlSession()`（以明確 `acquire()` / `release()` 驅動 `isActive`，絕不呼叫 `requestPointerLock`）。

#### 4. `src/player/PlayerInput.ts` (Modify)
*   **Type / Scope**: Core Input Manager (PR 1)
*   **Proposed Changes**:
    *   建構子新增選填參數 `constructor(session?: InputControlSession)`；未傳入時預設建立 `createPointerLockSession(this.allowUnlockedInput)`，既有所有呼叫點零破壞。
    *   `isLocked` 改由 `session.isActive` 同步驅動；當 `session.mode === 'touch-active'` 時，跳過實體 `mousedown` / `mouseup` / `mousemove` 監聽，防止 iOS Safari 補發相容滑鼠事件造成幽靈攻擊或鏡頭瞬跳。
    *   新增獨立虛擬通道欄位（與實體 `keys` / mouse 欄位分開儲存）與公開注入方法：
        *   `setVirtualMove(x: number, y: number, sprint: boolean): void`
        *   `getVirtualMove(): Readonly<{ x: number; y: number; sprint: boolean }> | null`
        *   `addVirtualLookDelta(dx: number, dy: number): void`
        *   `setVirtualLeftButton(down: boolean): void`
        *   `triggerVirtualLeftClick(): void`
        *   `triggerVirtualLeftRelease(): void`
        *   `setVirtualRightButton(down: boolean): void`
        *   `setVirtualJump(down: boolean): void`
    *   更新 `isLeftMouseDown`、`isRightMouseDown`、`consumeLeftClick()`、`consumeLeftClickRelease()`、`consumeMouseDelta()` 與 `clear()` 合併實體與虛擬通道並於 `clear()` 同步歸零兩側狀態。

#### 5. `src/player/Player.ts` (Modify)
*   **Type / Scope**: Player Movement Reader (PR 1)
*   **Proposed Changes**:
    *   在步戰移動輸入讀取處（L1032–1058）擴充 `input` 型別允許選填 `getVirtualMove?: () => Readonly<{ x: number; y: number; sprint: boolean }> | null`。
    *   當 `input.getVirtualMove?.()` 回傳非空向量時，依攝影機前／右軸轉為世界 `moveDir`，呼叫 `src/movement/DirectionalMovement.ts`（L90）既有的 `getDirectionalMovementFromVector(facing, moveDir)` 取得速度倍率與 `canSprint`，並以 `virtualMove.sprint && policy.canSprint` 判定衝刺；若為 `null` 則 100% 沿用既有 `getDirectionalMovementFromKeyboard` 路徑。
    *   當 `input.isVirtualJump` 或 `keys['Space']` 為真時觸發跳躍。
    *   **不更動**既有盾牌、弓箭、標槍、近戰與騎乘戰鬥狀態機邏輯。

#### 6. `src/input/TouchStateMachine.ts` (Create)
*   **Type / Scope**: Pure TypeScript Multi-Touch State Machine (PR 1)
*   **Proposed Changes**:
    *   零 DOM、零 Three.js 依賴，處理 `pointerdown` / `pointermove` / `pointerup` / `pointercancel` / `reset` 事件並產出快照。
    *   維護 `pointerId` 所有權：`joystickPointerId`、`lookPointerId`、`attackPointerId`、`secondaryPointerId`、`jumpPointerId`。
    *   左搖桿規則：死區半徑 `0.15`、最大位移 `56 CSS px`、輸出正規化 `(x, y)`，當 `magnitude >= 0.85 && y > 0.4` 時設 `sprint = true`。
    *   右區鏡頭拖曳規則：輸出 `(lookDx, lookDy)`，套用常態倍率 `TOUCH_LOOK_SCALE = 2.8`、開鏡（28° FOV）倍率 `TOUCH_AIM_LOOK_SCALE = 1.25`。
    *   副動作鍵（`secondary`）支援同指拖曳同時回傳微調鏡頭增量，並依手指距按鈕中心是否進入取消區（如向左／向上偏離超過閾值）回報 `secondaryCancelled: boolean`。
    *   任何 `pointercancel` 或 `reset()` 立即釋放對應（或全部）`pointerId` 並歸零所有輸出。

#### 7. `src/input/TouchCombatAdapter.ts` (Create)
*   **Type / Scope**: Pure TypeScript Combat Gesture Translator (PR 1)
*   **Proposed Changes**:
    *   定義型別 `TouchSecondaryMode = 'shield' | 'bow' | 'pilum' | 'none'`，由 `resolveSecondaryMode(equipped)` 依 `InventoryManager` 當前裝備推導（有盾 → `'shield'`；無盾且弓 → `'bow'`；無盾且標槍 → `'pilum'`；其餘 → `'none'`）。
    *   接收 `TouchStateMachine` 事件與每幀 `tick()`，透過窄介面（`Pick<PlayerInput, 'setVirtualMove' | 'addVirtualLookDelta' | 'setVirtualLeftButton' | 'triggerVirtualLeftClick' | 'triggerVirtualLeftRelease' | 'setVirtualRightButton' | 'setVirtualJump'>`）驅動 `PlayerInput`：
        *   `shield`：按住維持 `setVirtualRightButton(true)`，放開歸零。
        *   `bow`：按下送 `setVirtualRightButton(true)` + `setVirtualLeftButton(true)`；拖入取消區放開則立即清零兩鍵不觸發 `triggerVirtualLeftRelease()`；正常放開時**當幀先送 `setVirtualLeftButton(false)` + `triggerVirtualLeftRelease()` 並排程 `pendingReleaseRightFrames = 1`**，待下一幀 `tick()` 才送 `setVirtualRightButton(false)`（確保 `Player.ts:966-996` 完成射箭不被同幀取消）。
        *   `pilum`：按下送 `setVirtualRightButton(true)`；正常放開當幀送 `triggerVirtualLeftClick()` 並排程下一幀 `tick()` 釋放 `setVirtualRightButton(false)`（滿足 `RangedAimGate.ts:26-34`）。
        *   `attack`：按下送 `triggerVirtualLeftClick()`；`jump`：按住設 `setVirtualJump(true)`。
        *   `reset()`：清除所有掛起幀計數並歸零全部虛擬輸出。

#### 8. `src/rendering/SceneRenderer.ts` (Modify)
*   **Type / Scope**: Shared Renderer Policy & Resize Lifecycle (PR 1)
*   **Proposed Changes**:
    *   新增純函式 `resolveRenderProfile(caps: Pick<PlatformCapabilities, 'isTouchMode' | 'devicePixelRatio'>, viewportWidth: number, viewportHeight: number, desktopMaxPixelRatio: number): { maxPixelRatio: number; antialias: boolean }`：
        *   桌面端回傳 `{ maxPixelRatio: desktopMaxPixelRatio, antialias: true }`（原行為不變）。
        *   觸控端以 backing-store 總像素 `<= 1_600_000` 推導最大像素比（並夾於 `[1, 1.5]`，大尺寸平板如 1366×1024 自然壓至 `<= 1.25`），且設 `antialias: false`。
    *   `SceneRendererOptions` 新增選填 `antialias?: boolean`（預設 `true`）。
    *   強化 `bindWindowResize`：同時監聽 `window.resize` 與 `window.visualViewport?.addEventListener('resize', ...)`，以 `Math.round(visualViewport?.width ?? innerWidth)` / `height` 去重後再呼叫 `renderer.setSize`，並隨 `signal` 清理監聽器。
    *   新增 `bindWebGLContextLossGuard(canvas, onLost)` 工具函式，攔截 `webglcontextlost`（`preventDefault()`）通知場景顯示可重載提示層。

#### 9. `src/world/RuntimeGltfLoader.ts` (Modify)
*   **Type / Scope**: Shared Asset Loader Configuration (PR 1)
*   **Proposed Changes**:
    *   新增 `configureSharedKtx2WorkerLimit(limit: number): void`，在首次載入前對共用的 `KTX2Loader` 呼叫 `setWorkerLimit(Math.max(1, limit))`，供行動場景在預載前將 WASM worker 限制為 `1`。

#### 10. `src/world/HumanoidAssetRegistry.ts` (Modify)
*   **Type / Scope**: Scoped Humanoid Asset Preload (PR 1)
*   **Proposed Changes**:
    *   新增靜態方法 `preloadFactions(factions: readonly CharacterFaction[], maxConcurrency = 2): Promise<void>`：
        *   僅針對請求的陣營呼叫既有 `loadTemplate(faction, faction, ORDINARY_HUMANOID_ASSETS[faction])` 並快取至 `this.templates`（已存在則略過，不觸發 `BANDIT_ASSET` 或其他 5 套未使用人形）。
        *   透過有界並發佇列執行，避免 iOS WebKit 同時解壓過多 GLB；不更動既有 `preload()` 全量路徑。

#### 11. `src/audio/SoundManager.ts` (Modify)
*   **Type / Scope**: iOS Web Audio Interrupt Recovery & Optional Lazy Preload (PR 1)
*   **Proposed Changes**:
    *   修正 `unlockAudio()`（L153）：將 `this.ctx.state === 'suspended'` 改為 `this.ctx.state !== 'running'`，涵蓋 iOS 切背景回傳的 `'interrupted'` 狀態。
    *   建構子新增選填參數 `options?: { preloadOnStart?: boolean }`（預設 `true`，既有呼叫者零變更），允許 `QuickDuelScene` 在行動端設為 `false`，僅按需載入戰鬥必要音效。

#### 12. `vite.config.ts` (Modify) & `src/platform/pwa/icon-180.png` / `icon-512.png` (Create)
*   **Type / Scope**: Build Config & Web-Only PWA Assets (PR 2)
*   **Proposed Changes**:
    *   在 `vite.config.ts` 加入條件式 Vite plugin（僅在 `mode !== 'desktop'` 啟用）：
        *   於建置輸出發射 `manifest.webmanifest`（`start_url: "./"`, `scope: "./"`, `display: "standalone"`, `orientation: "landscape"`, 相對路徑 `./icons/icon-180.png` 與 `./icons/icon-512.png`）與兩張圖示檔；在 `serve` 模式亦由 middleware 提供相同路徑避免 404。
        *   透過 `transformIndexHtml` 注入 `<link rel="manifest" href="./manifest.webmanifest">`、`<meta name="apple-mobile-web-app-capable" content="yes">`、`<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">` 與 `<link rel="apple-touch-icon" href="./icons/icon-180.png">`。
    *   `mode === 'desktop'` 完全不執行該 plugin，`dist-desktop/` 與 `smoke:desktop` 零異動；不註冊任何 Service Worker。

#### 13. `index.html` (Modify)
*   **Type / Scope**: Shell Markup & Safe-Area Viewport (PR 2)
*   **Proposed Changes**:
    *   更新 L5 `<meta name="viewport">` 加入 `viewport-fit=cover`。
    *   將 L1051 `#shield-hud` 的 inline `style="position:absolute;left:24px;bottom:145px"` 搬移至 `<style>` 區段（桌面定位值不變），使行動端 CSS 可正常覆寫。
    *   在 `#character-modal`（L1026–1048）標題列新增觸控關閉按鈕 `<button type="button" id="character-modal-close" aria-label="關閉裝備視窗">×</button>`（桌面點擊同樣可關閉）。

#### 14. `src/platform/ViewportOrientationGuard.ts` & `src/platform/orientation-guard.css` (Create)
*   **Type / Scope**: Global Portrait Blocker (PR 2)
*   **Proposed Changes**:
    *   掛載於 `document.body` 的全螢幕遮罩（`id="orientation-guard"`，`z-index: 20000`），僅於 `isTouchMode` 且處於直向時顯示「請將手機／平板轉為橫向以遊玩 SagaBurst」。
    *   提供 `readonly blocked: boolean` 與 `subscribe(listener: (blocked: boolean) => void): () => void`，供活動場景在直向時立即 `input.clear()` 與暫停模擬。

#### 15. `src/ui/EquipmentUI.ts` & `src/arena/ArenaEquipmentMenu.ts` (Modify)
*   **Type / Scope**: Touch-Accessible Equipment Modal (PR 2 / PR 3)
*   **Proposed Changes**:
    *   `EquipmentUI` 綁定 `#character-modal-close` 點擊事件，觸發傳入的 `onClose` 回呼（選填參數，既有呼叫點仍可關閉並相容）。
    *   `ArenaEquipmentMenu` 新增公開方法 `open(): void` 與 `toggle(): void`（呼叫與 `Tab` 相同的開啟／關閉契約，並於 `session.requiresPointerLock === false` 時不呼叫 `requestPointerLock`），同時在 `visible === true` 時於 capture 階段攔截 `#character-modal` 外部的 `pointerdown` / `touchstart` 避免穿透至背景觸控層。

#### 16. `src/input/TouchControlsOverlay.ts` & `src/input/touch-controls.css` (Create)
*   **Type / Scope**: Dual-Thumb Touch HUD & Mobile HUD Layout Overrides (PR 3)
*   **Proposed Changes**:
    *   建立雙拇指操作層（`z-index: 1200`）：左搖桿感應區與浮動視覺搖桿、右區視角拖曳區、右下 3 顆戰鬥鈕（`攻擊`、動態 `舉盾 / 拉弓 / 投擲` 含取消區提示、`跳躍`）、右上 2 顆功能鈕（`背包`、`暫停`）。
    *   將所有 `PointerEvent` 導向 `TouchStateMachine` → `TouchCombatAdapter` → `PlayerInput`，並監聽 `pointercancel`、`lostpointercapture`、`visibilitychange` 與 `ViewportOrientationGuard` 自動重置。
    *   提供 `setSecondaryMode(mode: TouchSecondaryMode)` 更新副動作鍵標籤與圖示，以及 `setVisible(visible: boolean)`（開啟背包／暫停／結算時隱藏）。
    *   `touch-controls.css` 嚴格限定於 `html[data-input-mode="touch"]` 作用域：設定 `100dvh`、`env(safe-area-inset-*)`、`touch-action: none`、移除戰鬥 HUD `backdrop-filter: blur()`、重排 `#vital-bars` 與 `#shield-hud` 至左上安全區、隱藏 `#controls-hint`、調整 `#character-modal` 在 393px 矮橫屏的緊湊標題與捲動清單高度、修正 `#main-menu-container` 短橫屏頂部裁切（改用 `justify-content: flex-start` + `margin: auto`）。
    *   僅於 `import.meta.env.DEV` 支援按住 `Alt` 點擊左搖桿釘住虛擬第一指，方便單滑鼠桌面模擬器測試併發操作。

#### 17. `src/arena/QuickDuelConfig.ts` (Create)
*   **Type / Scope**: Pure TypeScript 1v1 Setup & Loadout Spec (PR 3)
*   **Proposed Changes**:
    *   定義 `QuickDuelConfig`: `{ playerFaction: CharacterFaction; arenaId: DuelArenaId; opponentTier: 1 | 2 | 3 }` 與預設值（`viking`、`roman-colosseum`、`2`）。
    *   匯出純函式 `quickDuelPlayerInventorySpec(faction)` 回傳精簡 T3 純程序化步戰裝備池（維京：`viking_axe_t3`、`runic_greatsword`、`round_shield_t3`、`recurve_longbow`；羅馬：`centurion_blade`、`runic_greatsword`、`scutum_t3`、`recurve_longbow`、`legionary_pilum`）與預設配裝。
    *   匯出 `quickDuelOpponentLoadout(opponentFaction, tier)` 回傳對立陣營 T1–T3 步戰裝備與基礎 HP（純資料，無外部武器 GLB）。

#### 18. `src/arena/QuickDuelSetupUI.ts` & `src/arena/quick-duel.css` (Create)
*   **Type / Scope**: 1-Page Landscape Pre-Match Selector (PR 3)
*   **Proposed Changes**:
    *   渲染緊湊 1 頁橫屏設定面板（`z-index: 10000`）：玩家陣營切換、競技場地切換（羅馬競技場／維京英靈殿）、對手難度（T1／T2／T3）、「開始對決」與「返回主選單」按鈕（全數 ≥44×44 CSS px、字級 ≥16px、遵循 `env(safe-area-inset-*)`）。

#### 19. `src/arena/QuickDuelScene.ts` (Create)
*   **Type / Scope**: Standalone Lightweight 1v1 Arena Scene (PR 3)
*   **Proposed Changes**:
    *   實作獨立靜態工廠 `QuickDuelScene.create(container, config, callbacks, progress)`：
        *   呼叫 `resolveRenderProfile` 建立 `WebGLRenderer`，綁定 `bindWindowResize` 與 `bindWebGLContextLossGuard`。
        *   行動端呼叫 `configureSharedKtx2WorkerLimit(1)`，僅呼叫 `HumanoidAssetRegistry.preloadFactions([playerFaction, opponentFaction])`（絕不預載坐騎、巨鷹、盜匪或 T4/T5 武器）。
        *   建立 `createDuelArena(config.arenaId, scene)`、`NavigationWorld`、`Player`、1 名對立陣營步戰 `NPC`、`ThirdPersonCamera`、`InventoryManager`、`SkillManager`（固定 Lv.1，不讀寫存檔）、`SoundManager({ preloadOnStart: !caps.isTouchMode })`。
        *   依 `caps.isTouchMode` 建立 `InputControlSession`（`'touch-active'` 或 `'pointer-lock'`）與 `PlayerInput`；觸控模式下掛載 `TouchControlsOverlay`（將「背包」鍵綁定至 `ArenaEquipmentMenu.toggle()`、「暫停」鍵綁定至暫停面板，並於 `InventoryManager` 換裝後同步呼叫 `overlay.setSecondaryMode(...)`）。
        *   實作對戰主迴圈（暫停於背包開啟、暫停選單、直向遮罩或結算後；每幀推進 `TouchCombatAdapter.tick()`、`Player`、`ThirdPersonCamera`、`NPC`、近戰／徒手接觸、`ArrowProjectile` 與 `DamageRouter`）。
        *   提供「再戰一場（原地重設 HP／位置／箭袋／投射物，不重載 GLB）」、「更換設定」與「返回主選單」，並於 `dispose()` 釋放所有場景專屬資源且保留共享模板資產。

#### 20. `src/ui/MainMenuUI.ts` & `src/main.ts` (Modify)
*   **Type / Scope**: Menu Entry & Top-Level Bootstrap Wiring (PR 2 / PR 3)
*   **Proposed Changes**:
    *   `MainMenuActions` 新增 `onQuickDuel?: () => void` 與選填 `capabilities?: Pick<PlatformCapabilities, 'isTouchMode'>`。
    *   `MainMenuUI` 新增 `#main-menu-quick-duel` 卡片；當 `isTouchMode === true` 時，依 `MobileFeatureGate` 主網格僅顯示開放卡片，底部渲染單行桌面限定提示列；桌面端維持全部卡片（含新增的快速 1v1）。
    *   `src/main.ts` 在 `bootstrap()` 早期呼叫 `applyPlatformDocumentAttributes(platformCapabilities())`、掛載單例 `ViewportOrientationGuard`，並在 `showHome()` 接線 `onQuickDuel` → `QuickDuelSetupUI` → `QuickDuelScene`。

#### 21. `ai_share/ARCHITECTURE.md` (Modify)
*   **Type / Scope**: Architecture Contract Documentation (PR 3)
*   **Proposed Changes**:
    *   補充行動平台能力層（`src/platform/`）、`InputControlSession`、純邏輯多指觸控狀態機與獨立 `QuickDuelScene` 的跨模組契約與 Electron PWA 隔離規範。

#### 22. Unit Tests in `tests/` (Create — Node Vitest, zero DOM/Three.js, ≤ 100ms/leaf)
*   **`tests/ui/PlatformCapabilities.test.ts`** (PR 1): 驗證 Electron 強制排除觸控、`?touch=1|0` 覆寫、`(pointer: coarse) && (hover: none)` 與觸控筆電區分、`MobileFeatureGate` 開放名單與底部提示一致性，以及 `resolveRenderProfile` 對 iPhone / iPad / 桌面的 DPR 與 pixel cap 契約。
*   **`tests/movement/TouchControlsState.test.ts`** (PR 1): 驗證 `TouchStateMachine` 與 `TouchCombatAdapter` 核心契約：多指 `pointerId` 隔離不互搶、搖桿死區與前推外圈自動衝刺、**弓箭放開延遲 1 幀才解除 `virtualRightButton`**（避免同幀取消）、取消區中止不射箭、標槍投出重置瞄準，以及 `pointercancel` / 直向阻擋強制歸零所有狀態。
*   **`tests/audio/SoundManagerResume.test.ts`** (PR 1 — 若既有 `tests/audio/` 已有 owner suite 則併入): 驗證偽造 `AudioContext` 處於 `'interrupted'`（iOS 背景中斷）與 `'suspended'` 時呼叫 `unlockAudio()` 皆觸發 `resume()`。
*   **`tests/arena/QuickDuelConfig.test.ts`** (PR 3): 驗證精簡 T3 裝備池全數為有效純程序化武器／盾牌 ID（不含 T4/T5 外部 GLB 武器與坐騎）且對立陣營 T1–T3 配置合法。

---

### Verification Plan

*   **Compilation & Typecheck**:
    *   `npm run build:web`（`tsc && vite build`，確認 `/SagaBurst-3D-Game/` base 下 `manifest.webmanifest` 與圖示正確輸出）
    *   `npm run build:desktop`（`tsc && vite build --mode desktop`，確認 `dist-desktop/index.html` **完全不含** `manifest.webmanifest` 或 `apple-mobile-web-app-*` 標籤）
    *   `npm run typecheck:test`
*   **Unit Tests & Lint（遵守 `tests/AGENTS.md` 硬門檻）**:
    *   開發期：`npx vitest run tests/ui/PlatformCapabilities.test.ts tests/movement/TouchControlsState.test.ts tests/arena/QuickDuelConfig.test.ts`（每 case 須 `< 70ms`，上限 `100ms`）
    *   全套驗證：`npm run lint:test`、`npm test`（確認總 unique leaf cases ≤ 1,000、無任何回歸）
*   **Release Smoke Tests**:
    *   `npm run smoke:web`（確認 Web 建置零 4xx、零 console error、PWA manifest 合法 JSON）
    *   `npm run smoke:desktop`（確認 Electron 桌面版零 4xx、零 console error、零 PWA 洩漏）
*   **Simulator & Real-Device QA**:
    *   **Fork 內測（開發期）**：以本機 `vite` 搭配 Chrome DevTools 行動模擬（搭配 DEV `Alt` 黏性第一指測試雙指）與 Xcode iOS Simulator 驗證 CUJ 1–4。
    *   **上游 PR 合併前實機冒煙**：將 Fork 發布至 HTTPS（例如 Fork GitHub Pages），於實體 iPhone 15 Pro（Safari + 加入主畫面 Standalone PWA）與 iPad 驗證：連續完成 3 場 1v1 無 WebKit OOM 重載、雙拇指同步走位＋拖曳視角＋蓄力射箭、背包切換盾／弓、直立遮罩暫停與切背景返回音效恢復。

--------------------------------------------------------------------------------

*Drafted with EGM*
