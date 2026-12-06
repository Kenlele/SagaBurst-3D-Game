# Stage 6: Comprehension Test Report

*   **Target:** `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` (`FeatureRange: L1–283`, `DetailedRange: L284–489`)
*   **Date:** 2026-12-06
*   **Reviewer:** `egm-comprehension` (zero external context, no document standard)

---

**What this proposes**

本文件提案為 **SagaBurst-3D-Game** 建立第一階段的手機與平板橫向網頁遊玩能力（支援 iOS 15 Pro+ Safari、iPad 瀏覽器與無 Service Worker 的條件式 Standalone PWA），且完全不修改既有大戰場 `Game.ts`、開戰設定 `BattleSetupUI.ts`、`TownScene.ts` 與 `BattleConfig.ts`。方案新增隔離的平台偵測與功能閘門（`PlatformCapabilities`、`MobileFeatureGate`）、全站直向阻擋遮罩（`ViewportOrientationGuard`）、不依賴 Pointer Lock 的焦點抽象（`InputControlSession`）、`PlayerInput` 虛擬輸入通道，以及純邏輯多指觸控狀態機與戰鬥轉接層（`TouchStateMachine`、`TouchCombatAdapter`、`TouchControlsOverlay`）。玩法上在主選單新增獨立輕量的步戰 1v1 競技場入口（`QuickDuelSetupUI` + `QuickDuelScene`），複用既有程序化競技場（`createDuelArena`）、戰鬥核心與背包介面（新增觸控 `×` 關閉鍵），並透過分陣營限量人形預載（`preloadFactions`）、T3 純程序化步戰裝備池、行動端像素與 MSAA 預算控制（`resolveRenderProfile`）及 Web Audio `'interrupted'` 恢復機制防止 iOS WebKit OOM 與靜音。所有改動規劃分 3 份獨立 PR 推回上游，同時確保桌面鍵鼠、Electron 桌面包（`dist-desktop/` 不含任何 PWA 標籤）與既有測試／冒煙驗證零回歸。

**How the existing system works, per this document**

依本文件描述，現有 SagaBurst 是以 TypeScript、Vite、原生 Three.js r167 與原生 DOM 建構的 3D 遊戲，支援 Web（含 `/` 與 `/SagaBurst-3D-Game/` base）與 Electron 桌面版（`sagaburst://game/`），主選單原有 6 張模式卡片（Career、Custom Battle、Defense Campaign、Reference 圖鑑、Training Ground、LAN Co-op）。既有輸入層（`PlayerInput.ts`）與多數場景依賴桌面 Pointer Lock API（`document.pointerLockElement` 或 `allowUnlockedInput`）與鍵盤 `Escape`/`Tab` 運作，攝影機（`ThirdPersonCamera.ts`）以 `0.002 rad/px` 讀取滑鼠位移，裝備欄 `#character-modal` 無觸控關閉鍵，且盾牌與弓箭／標槍透過 `InventoryManager` 互斥並受 `Player.ts` 與 `RangedAimGate.ts` 的右鍵瞄準與左鍵蓄力／釋放契約控制。既有 `Game.ts` 進戰前會無條件全量預載 21 個 GLB 人形、多種坐騎與 17 支未壓縮 WAV，並以 2× DPR、4× MSAA 與 64 塊雙面草地（`Meadow`）渲染；專案另已有程序化競技場 `createDuelArena`（`roman-colosseum` 與 `viking-valhalla`）、`HumanoidAssetRegistry`、`SceneRenderer`、`SoundManager`（僅處理 `ctx.state === 'suspended'`）及 `ArenaEquipmentMenu` 等模組。

---

### Findings

#### 1.
1. **Severity**: Major
2. **Affected Scope**: `Technical Plan — 2. 跨場景控制會話與 PlayerInput 虛擬輸入通道`（L146、L152–153）；`Detailed Implementation Plan — 4. PlayerInput.ts`（L324–333）與 `5. Player.ts`（L340）
3. **Discrepancy Description & Rationale**: 虛擬跳躍的讀取契約在文件前後自相矛盾，且引用未定義屬性。L146 明言虛擬輸入通道「與實體鍵鼠欄位分離儲存，不寫入實體 `keys`」，但 L153 卻稱 `keys['Space']` 會「自動合成實體與虛擬狀態」；到了 Detailed Implementation Plan，L333 更新 `PlayerInput` 讀取屬性的清單中既無 `keys['Space']` 也無 `isVirtualJump`，但 L340 的 `Player.ts` 卻直接讀取 `input.isVirtualJump`。應統一明確宣告 `PlayerInput` 究竟對外暴露 `readonly isVirtualJump: boolean`（並在 `clear()` 歸零），還是透過其他方法讀取，並修正 L153 的矛盾敘述。

#### 2.
1. **Severity**: Major
2. **Affected Scope**: `CUJ 2`（L58）；`Technical Plan — 3. 純邏輯多指觸控狀態機與戰鬥轉接`（L164–166）；`Detailed Implementation Plan — 6. TouchStateMachine.ts`（L350）與 `7. TouchCombatAdapter.ts`（L359–360）
3. **Discrepancy Description & Rationale**: 副動作鍵「拖曳瞄準」與「拖入取消區」的互動契約存在兩處關鍵歧義與矛盾：
   - **取消觸發時機矛盾**：L165 寫「若手指拖入按鈕旁取消區則**立即**清掉左鍵與右鍵中止不耗箭」，但 L58 與 L359 皆寫「拖入取消區**放開**」才中止清零。兩者 UX 與狀態機轉換完全不同（移入即中止則無法移回取消誤觸；放開才中止則在取消區內仍維持拉弓直到 `pointerup`）。
   - **同指瞄準與取消區衝突未界定**：L165 與 L350 同時要求副動作鍵手指拖曳時「回傳微調鏡頭增量」與「向左／向上偏離超過閾值回報 `secondaryCancelled`」，卻未說明玩家向左或向上拉弓瞄準時如何避免誤觸取消區、取消區的具體幾何範圍為何、`shield` 模式同指轉視角是否忽略 `secondaryCancelled`、`pilum` 是否支援取消區，以及裝備雙手武器（如裝備池內的 `runic_greatsword`，使 `TouchSecondaryMode === 'none'`）時副動作鍵應隱藏或停用。

#### 3.
1. **Severity**: Major
2. **Affected Scope**: `Technical Plan — 3. 純邏輯多指觸控狀態機與戰鬥轉接`（L160）；`Detailed Implementation Plan — 6. TouchStateMachine.ts`（L349）
3. **Discrepancy Description & Rationale**: 開鏡（28° FOV）觸控靈敏度的狀態來源與數值定義不清。L160 寫「常態約 `2.8×` 桌面 `0.002 rad/px`……開鏡 28° FOV 時乘以 `0.45×`」，而 L349 寫 `TOUCH_LOOK_SCALE = 2.8`、`TOUCH_AIM_LOOK_SCALE = 1.25`（未說明 `1.25` 是相對於桌面倍率而非再乘於 `2.8`，亦未交代 `ThirdPersonCamera` 在 28° FOV 時是否已自帶滑鼠靈敏度縮放而導致雙重降速）。此外，`TouchStateMachine` 設計為純多指狀態機、並不持有裝備模式（`TouchSecondaryMode` 屬於 `TouchCombatAdapter`），文件完全未定義 `TouchStateMachine` 透過哪個介面或參數得知目前是否處於開鏡狀態。

#### 4.
1. **Severity**: Major
2. **Affected Scope**: `The Problem`（L20）；`Technical Plan — 3 & 4`（L165–167、L173–175、L197）；`Detailed Implementation Plan — 7. TouchCombatAdapter.ts`（L359–361）與 `19. QuickDuelScene.ts`（L446–448）
3. **Discrepancy Description & Rationale**: 多項關鍵戰鬥契約與 HUD 職責僅點名既有行號或元件名稱，未自洽說明其行為：
   - **`RangedAimGate.ts:26-34` 重按重置契約未定義**：L166 與 L360 提及標槍須第 N 幀 `triggerVirtualLeftClick()`、第 N+1 幀釋放 `virtualRightButton` 以滿足 `RangedAimGate.ts:26-34` 的「重按重置契約」，但全文未解釋該契約內容為何。
   - **近戰蓄力契約不明**：L20 指出桌面戰鬥包含「左鍵蓄力釋放」，但 L167 與 L361 對主攻擊鍵僅設計單擊 `triggerVirtualLeftClick()`，未說明「左鍵蓄力釋放」是否僅適用於拉弓而不涉及近戰武器。
   - **1v1 戰鬥 HUD 擁有者與更新路徑缺失**：L173–175 規劃顯示 `#vital-bars`、`#shield-hud`、`#quiver-hud` 以及中上「極簡 1v1 雙方血條／狀態列」，但 `QuickDuelScene.ts`（L440–450）與 `TouchControlsOverlay.ts`（L419–426）均未說明哪個模組負責建立 1v1 雙方血條 DOM，以及由誰每幀驅動更新。

#### 5.
1. **Severity**: Major
2. **Affected Scope**: `The Problem`（L21）；`Technical Plan — 4`（L183、L189、L196）；`Non-Functional Requirements`（L261）；`Detailed Implementation Plan — 10. HumanoidAssetRegistry.ts`（L382–384）、`17. QuickDuelConfig.ts`（L431–433）與 `19. QuickDuelScene.ts`（L445–446）
3. **Discrepancy Description & Rationale**: 預載人形 GLB 數量計算與資料型別存在明顯落差：
   - **GLB 數量兜不攏**：L21 稱全量為「21 個 GLB 人形」；L189 與 L261 稱僅載入「1–2 套普通人形模板（3–6 個 GLB）」且「不載入 `BANDIT_ASSET` 與未使用階級」；但 L383 寫 `preloadFactions` 僅對每個請求陣營呼叫一次 `loadTemplate` 並排除 `BANDIT_ASSET` 與「其他 5 套未使用人形」，未解釋為何 1 套等於 3 個 GLB（LOD0–2）以及為何 1v1 對立陣營寫「1–2 套」。
   - **型別過寬**：L183 僅提供維京與羅馬兩陣營，但 L431 將 `QuickDuelConfig.playerFaction` 型別定為 `CharacterFaction`，未說明其他值如何處理。

#### 6.
1. **Severity**: Major
2. **Affected Scope**: `Detailed Implementation Plan — Target Files`（L288–468）vs `Verification Plan`（L480–482）
3. **Discrepancy Description & Rationale**: L481–482 在 Verification Plan 中宣稱透過 `npm run smoke:web` 確認「PWA manifest 合法 JSON」、透過 `npm run smoke:desktop` 確認「零 PWA 洩漏」，但 `tests/release/smoke.mjs` 並未列於 Target Files 修改清單中。

#### 7.
1. **Severity**: Major
2. **Affected Scope**: `Technical Plan — 1. MobileFeatureGate.ts`（L90、L132–133）；`Detailed Implementation Plan — 2. MobileFeatureGate.ts`（L301–303）與 `20. MainMenuUI.ts`（L455）
3. **Discrepancy Description & Rationale**: `MobileFeatureGate` 在 Phase 1 行動模式主網格同時開放 `quick-duel` 與 `reference`（「圖鑑」），但全文未說明 `reference` 頁面在手機橫屏與 Standalone PWA 下的適配、捲動／關閉檢查或 CUJ 驗證。

#### 8.
1. **Severity**: Major
2. **Affected Scope**: `Technical Plan — 1`（L133）；`Detailed Implementation Plan — 15. ArenaEquipmentMenu.ts`（L417）、`19. QuickDuelScene.ts`（L447）與 `20. MainMenuUI.ts`（L455）
3. **Discrepancy Description & Rationale**:
   - **桌面進入 `QuickDuelScene` 的操作流程未定義**：未說明桌面玩家點擊「快速 1v1 競技場」後如何取得 Pointer Lock 以及 `Escape` 如何互動。
   - **`ArenaEquipmentMenu` 取得 `session` 的介面未宣告**：L417 要求檢查 `session.requiresPointerLock === false`，但未在簽章變更中說明 `session` 如何傳入。

#### 9.
1. **Severity**: Nit
2. **Affected Scope**: `Technical Plan`（L125、L135、L142、L210）；`Additional Resources`（L275）；`Detailed Implementation Plan`（L293–296、L317、L390、L425）
3. **Discrepancy Description & Rationale**: `allowUnlockedInput` 用途未說明；`isIOS` 與 `isStandalonePwa` 判定公式未定義且全文無消費端；`ArenaPanel: 10002`、`#controls-hint` 與 `CareerDuelArenaScene`/`DuelArenaPreview` 參考緣由缺少簡要交代；`SoundManager` `preloadOnStart: false` 時是否自動按需 fetch 未明寫。

#### 10.
1. **Severity**: Nit
2. **Affected Scope**: `Technical Plan`（L137）；`Non-Functional Requirements`（L267）；`Detailed Implementation Plan`（L286、L299、L411、L414、L452）
3. **Discrepancy Description & Rationale**: 3 份 PR 的邊界有跨 PR 標註（`PR 1 / PR 3`、`PR 2 / PR 3`），獨立合入後狀態不明；`ViewportOrientationGuard` 的訂閱 API 在 L137 稱為 `onBlockedChange`、L411 稱為 `subscribe`，命名不一致。
