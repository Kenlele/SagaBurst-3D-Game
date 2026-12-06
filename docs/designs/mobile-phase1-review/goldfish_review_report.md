# Goldfish Annotated Review Report

**Status:** resolved (continued without applying fixes; 0 accepted, 17 deferred)
**Target:** `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` (`L1–L283`, with matching sync notes for `L284–L489`)

## Prioritized Findings & AI Suggestions

### Issue 1 [`egm-design`] - Severity: Blocker
*   **Affected Scope:** [Lines 31, 100-103, 185, 189, 196](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L185-L196) (`QuickDuelScene` Scoped Preload)
*   **Discrepancy Description:** 規格新增 `HumanoidAssetRegistry.preloadFactions(factions)` 僅預載 T3 `templates`，但 `Player` / `NPC` 建構子檢查全域 `HumanoidAssetRegistry.ready`（需全 6 套普通人形），且 T1/T2 角色實際讀取 `this.assets`（`roman-t1/t2`、`viking-t1/t2`）；`loadAll()` 亦未對已載入 `templates` 去重。
*   **Rationale:** 照現行寫法在 production build 會直接拋出 `humanoid assets were not preloaded` 錯誤。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 經核對 `HumanoidAssetRegistry.ts:1065-1068` 與 `OrdinarySoldierProfile.ts:14-16` 確為真實執行期崩潰缺陷，必須改為依 `{ faction, tier }` 宣告式預載並解開全域 `ready` 硬守衛。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §4` (`L100-104`, `L188-190`, `L196`) 及同步更新 `Detailed Implementation Plan #10, #19`
    *   Change: 將 `preloadFactions` 改為 `HumanoidAssetRegistry.preloadRequired(specs: readonly { faction: CharacterFaction; tier: 1 | 2 | 3 }[], maxConcurrency = 1)`（內部依 `resolveHumanoidAssetId` 分流至 `TIERED_ORDINARY_HUMANOID_ASSETS` 或去重後的 `loadTemplate`，並與 `loadAll()` 共用 in-flight Promise Map），同時新增單角色就緒檢查 `isReadyFor(config, assetId)` 供 `Player`/`NPC` 取代全域 `ready` 守衛，並明訂玩家預設 `visualTier = 3`。

### Issue 2 [`egm-design`] - Severity: Blocker
*   **Affected Scope:** [Lines 146-154, 168](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L146-L154) (`PlayerInput` 虛擬輸入通道)
*   **Discrepancy Description:** L146 規定虛擬輸入不寫入實體 `keys`，L153 卻稱 `keys['Space']` 自動合成實體與虛擬狀態；實際 `PlayerInput.clear()` 直接 `delete this.keys[key]` 且 `keyup` 直接賦值，兩項契約矛盾。
*   **Rationale:** 在 `Record<string, boolean>` 掛載 getter 會在 `clear()` 被刪除或於嚴格模式拋出 `TypeError`。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 確認 `PlayerInput.ts:10, 65` 與 `Player.ts:1193, 1235` 屬直接衝突，必須改為明確公開屬性。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §2` (`L152-154`) 及同步更新 `Detailed Implementation Plan #4, #5`
    *   Change: 移除 `keys['Space']` 隱式合成描述，改於 `PlayerInput` 宣告公開唯讀屬性 `readonly isJumpPressed: boolean`（合成 `Boolean(this.keys['Space']) || this._virtualJumpDown`），並讓 `Player.ts:1193, 1235` 讀取 `input.isJumpPressed ?? Boolean(input.keys['Space'])`。

### Issue 3 [`egm-design` / `egm-structural`] - Severity: Blocker
*   **Affected Scope:** [Lines 258-281](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L258-L281) (全文缺少 `## Risks & Mitigations` 章節)
*   **Discrepancy Description:** 缺少 `feature-spec-standard.md` 強制章節 `## Risks & Mitigations`，且遺漏四項關鍵失敗模式與緩解設計：`main.ts` 自動恢復繞過行動閘門、PWA 圖示存放位置避免汙染 `public/` 與 `smoke.mjs`、行動網路 GLB 預載失敗／逾時／防重入回復 UI、`webglcontextlost` 立即停 RAF 與 `RuntimeGltfLoader.detectionRenderer` 強引用釋放。
*   **Rationale:** 缺少系統性風險與安全／擴展上限揭露會讓實作遺漏關鍵錯誤保護路徑。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 對應 `main.ts:315-457`、`RuntimeGltfLoader.ts:14-16`、`smoke.mjs:27-31, 75` 皆為實碼確認之高風險點。
*   ***Proposed Edit:***
    *   Location: `## Non-Functional Requirements` 之後新增頂層 `## Risks & Mitigations`（並於 `Technical Plan §1, §4, §5` 補上對應契約）
    *   Change: 新增結構化風險與緩解章節，完整涵蓋：(1) `main.ts` `isTouchMode` 啟動時保留存檔但略過非開放模式自動恢復；(2) PWA 圖示原始檔置於 `src/platform/pwa/`（非 `public/`），僅於 `mode !== 'desktop'` 條件發射；(3) `QuickDuelScene` 預載防重入、中斷取消與重試／返回主選單錯誤 UI；(4) `webglcontextlost` 立即凍結模擬與取消 RAF，且 `RuntimeGltfLoader` 於 `detectSupport` 完成後清空 `detectionRenderer` 引用；(5) 安全邊界（`?touch=1|0` 僅限輸入模式切換、PWA `scope` 限縮、無未消毒 HTML 插入）與擴展上限。

### Issue 4 [`egm-design`] - Severity: Major
*   **Affected Scope:** [Lines 21, 208-210](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L208-L210) (`SoundManager` 預載與生命週期)
*   **Discrepancy Description:** `SoundManager` 建構子無條件呼叫 `preload()` 下載解碼全部 17 支 WAV，且無 `dispose()`/`close()` 關閉 `AudioContext`，重複進出 1v1 會觸及 iOS Safari 活躍 `AudioContext` 上限。
*   **Rationale:** 不變更預載白名單與資源生命週期無法達成行動端省記憶體與防靜音目標。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 確認 `SoundManager.ts:142-144, 162-169` 無條件全量預載且缺 `dispose()`；以白名單取代布林開關同時避免首擊音效延遲。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §5` (`L208-210`) 及同步更新 `Detailed Implementation Plan #11, #19`
    *   Change: 將 `SoundManager` 建構選項改為 `options?: { preloadAssets?: readonly AudioAsset[] }`（未指定時維持預設全量 17 支；`QuickDuelScene` 行動端僅預載 `['swordHit', 'projectileImpact', 'bowRelease']`），並新增 `dispose()` 關閉場景自有 `AudioContext`（或明確定義單例複用）。

### Issue 5 [`egm-design`] - Severity: Major
*   **Affected Scope:** [Lines 110-116, 140-143, 162-167, 177, 194](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L162-L167) (遠程 1-frame 釋放順序與 `ArenaEquipmentMenu` 接線)
*   **Discrepancy Description:** 若 `TouchCombatAdapter.tick()` 排在 `Player.update()` 前執行，當幀就會清掉 `virtualRightButton` 導致吞箭；`ArenaEquipmentMenu` 關閉時硬編碼 `requestPointerLock` 且未接 `EquipmentUI.onClose` 與 `pointer*`/`touch*` 攔截。
*   **Rationale:** 跨幀計數依賴隱式迴圈順序極易出錯；缺少 `onClose` 會讓關閉背包後觸控會話卡在 `inactive`。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 改為在 `PlayerInput` 實作消費驅動右鍵釋放（`releaseVirtualRangedOnConsume`），徹底消除 `tick()` 順序耦合；並補齊 `ArenaEquipmentMenu` 傳入 `InputControlSession` 與 `onClose` 回呼。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §2, §3, §4` (`L110-116`, `L146-168`, `L194`) 及同步更新 `Detailed Implementation Plan #4, #7, #15, #19`
    *   Change: 於 `PlayerInput` 新增 `releaseVirtualRangedOnConsume('leftRelease' | 'leftClick')`（於 `consumeLeftClickRelease()` / `consumeLeftClick()` 被消費時自動清除虛擬右鍵，於 `clear()` 同步清空），移除 `pendingReleaseRightFrames` 與 `TouchCombatAdapter.tick()`；明訂 `ArenaEquipmentMenu` 接收選填 `session?: InputControlSession`、綁定 `EquipmentUI` `onClose` 回呼並在開啟期間隱藏／停用 `TouchControlsOverlay` 與攔截外部 `pointer*`/`touch*`。

### Issue 6 [`egm-design`] - Severity: Major
*   **Affected Scope:** [Lines 173, 195-199](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L195-L199) (`QuickDuelScene` 既有競技場契約與桌面硬編碼 HUD 文案)
*   **Discrepancy Description:** `QuickDuelScene` 遺漏 `ArenaChaseRoute`、`stairNavigation`、`ArenaSupportTracker`（玩家走上階梯時 AI 會卡在平地）、`arena.constrainGroundedBody()`、`resolveEntityCollision()` 與每幀 `navigation.beginFrame()`；另未處理 `Player.ts:918` 寫死的 `· 按住右鍵舉盾`。
*   **Rationale:** 兩座競技場皆有多層看台／王座台階，未接這些既有契約會導致 AI 卡死或穿牆／尋路預算耗盡。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 確認 `CareerDuelArenaScene.ts:397-408, 432-445` 與 `Player.ts:918` 皆為現行競技場必要契約。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §3, §4` (`L173-174`, `L196-199`) 及同步更新 `Detailed Implementation Plan #5, #17, #19`
    *   Change: 補齊 `QuickDuelScene` 複用 `ArenaChaseRoute`、`stairNavigation`、`ArenaSupportTracker`、`arena.constrainGroundedBody()`、`resolveEntityCollision()`、`navigation.beginFrame()`、`ArenaPanel`、`CombatTargetHud` 與 `UNIT_PRESETS`（對手裝備）；觸控模式隱藏 `#controls-hint` 並於 `Player.ts:918` 依觸控模式省略 `· 按住右鍵舉盾` 後綴。

### Issue 7 [`egm-design`] - Severity: Major
*   **Affected Scope:** [Lines 189-190, 261](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L189-L190) (`HumanoidAssetRegistry` LOD 並行與 `KTX2Loader` worker 初始化時機)
*   **Discrepancy Description:** `loadTemplate()` 內部以 `Promise.all` 並行載入 LOD0–2，且 `KTX2Loader.setWorkerLimit(1)` 必須在首次 `load()` 前設定而非在場景內突變已初始化的單例。
*   **Rationale:** 並行解壓 6 份 GLB 會推高 iOS Jetsam 峰值，晚於首次載入才設 worker limit 無效。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 確認 `HumanoidAssetRegistry.ts:1093-1097` 與 `RuntimeGltfLoader.ts:43-46`。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §4, §5` (`L189-190`, `L202-206`) 及同步更新 `Detailed Implementation Plan #9, #10`
    *   Change: 改於 `RuntimeGltfLoader` 首次建構 `ktx2Loader()` 前依 `platformCapabilities().isTouchMode` 自動設定 `setWorkerLimit(1)`；行動端 `preloadRequired` 預設循序（concurrency = 1）載入各模板與其 LOD0–2。

### Issue 8 [`egm-structural`] - Severity: Major
*   **Affected Scope:** [Lines 269-281](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L271-L277) (`Additional Resources` 與 `Future Improvements` 標題層級)
*   **Discrepancy Description:** `### Additional Resources`（L271）與 `### Future Improvements`（L277）誤用 H3，被巢狀歸入 `## Non-Functional Requirements` 之下。
*   **Rationale:** 破壞頂層章節結構對稱性。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 明顯標題層級錯誤，升級為 H2 即可修正。
*   ***Proposed Edit:***
    *   Location: `L271`, `L277`
    *   Change: 改為 `## Additional Resources` 與 `## Future Improvements`。

### Issue 9 [`egm-structural`] - Severity: Major
*   **Affected Scope:** [Lines 218-255](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L218-L255) (`## Alternatives Considered`)
*   **Discrepancy Description:** (1) 多處使用 `Rejected by author:` 且未附 issue／PR 連結，與 A/D 格式不對稱；(2) Alternative F 硬併「進場設定頁」與「裝備池」兩正交維度；(3) 缺漏「主選單行動呈現策略」替代方案比較。
*   **Rationale:** 違反 `feature-spec-standard.md` 的 Alternatives 完整性與歸因規範。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 拆開 Alternative F 並補入主選單呈現策略（隱藏全部 vs 全部灰階停用 vs 主網格＋底部單行提示），同時以客觀技術權衡語句統一 `Reason for Rejection` 格式。
*   ***Proposed Edit:***
    *   Location: `## Alternatives Considered` (`L218-255`)
    *   Change: 統一所有 Alternative 的 `Reason for Rejection` 為客觀技術／範圍權衡陳述（無未連結之個人歸因）；將 Alternative F 拆為 `Alternative F: 一鍵直進固定 1v1（無開戰設定頁）` 與 `Alternative G: 預載全套 T1–T5 步戰武器 GLB`；新增 `Alternative H: 行動端主選單隱藏所有桌面模式或全部灰階停用`。

### Issue 10 [`egm-structural`] - Severity: Major
*   **Affected Scope:** [Lines 42-44](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L42-L44) (`## Open Questions`)
*   **Discrepancy Description:** L44 寫「原列三項架構決策…皆已由作者拍板」，參照不可見的草稿歷史，違反規格書自包含性。
*   **Rationale:** 新讀者無法得知「原列」為何。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 改為簡潔自包含表述即可消除歷史依賴。
*   ***Proposed Edit:***
    *   Location: `L42-44`
    *   Change: 改為「目前無未決開放問題。本階段的開戰面板形式（1 頁式）、行動主選單呈現策略與背包裝備池範圍（T3 純程序化步戰裝備）皆已定案，詳見下方 Technical Plan 與 Alternatives Considered。」

### Issue 11 [`egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 11, 24, 28](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L11-L28) (目標裝置名稱與 L28「一鍵進入」矛盾)
*   **Discrepancy Description:** `iOS 15 Pro+` 混淆系統版本與硬體機型；L28 寫「一鍵進入」直接矛盾 1 頁式 `QuickDuelSetupUI`；「閉環」屬商業慣用語。
*   **Rationale:** 術語錯誤與規格自相矛盾會誤導實作者與審核者。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 均為明確文案與事實錯誤，直接對齊正文規格。
*   ***Proposed Edit:***
    *   Location: `L11`, `L24`, `L28`
    *   Change: 統一裝置描述為 `iPhone 15 Pro 及以上機型與 iPad（iOS / iPadOS Safari 與 Standalone PWA 模式）`；將 L24/L28 改為「端對端遊玩流程」與「經 1 頁 `QuickDuelSetupUI` 進入獨立步戰 1v1 競技場」。

### Issue 12 [`egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 13, 21, 30, 241, 264, 267](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L13-L30) (過寬宣稱與未校準語句)
*   **Discrepancy Description:** 宣稱 Electron 「100% 原路徑／完全不含行動資源」與跨端共享 `src/`/`index.html` 事實不符；遞進依賴的 3 份 PR 不可宣稱「任何單一 PR 均可獨立回滾」；L13 單句過長且含主觀／口語修飾（「零汙染」、「極易」、「立即撞爆」）。
*   **Rationale:** 設計文件宣稱須與實際技術邊界精確對齊。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 校準宣稱範圍可讓設計文件與實際程式碼邊界一致。
*   ***Proposed Edit:***
    *   Location: `L13`, `L21`, `L30`, `L241`, `L264`, `L267`
    *   Change: 精確界定 Electron `dist-desktop/` 排除 PWA manifest／Apple meta／PWA 圖示，且執行期不掛載觸控與直立覆蓋層；回滾改為「依反向依賴順序回滾任一階段 PR」；拆分 L13 長句並改用中性工程風險描述。

### Issue 13 [`egm-style`] - Severity: Major
*   **Affected Scope:** [Lines 31, 103-104, 170, 177, 189-190, 261](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L170-L190) (內部數值與規格落差)
*   **Discrepancy Description:** 對立陣營 1v1 必載 2 套模板（各 3 LOD = 6 GLB），不應寫「1–2 套」；L190 寫 `worker 上限 1（或 2）` 與架構圖／NFR 的 `1` 矛盾；L177 `.btn-equip >= 40px` 違反 L170「所有按鈕 `>= 44×44`」；未在 Technical Plan 列出關閉 `backdrop-filter: none` 的目標 HUD 選擇器。
*   **Rationale:** 消除實作時的規格歧義。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 皆為具體且可直接統一的數值／選擇器缺口。
*   ***Proposed Edit:***
    *   Location: `L31`, `L103-104`, `L170`, `L173-177`, `L189-190`, `L261`
    *   Change: 統一說明「2 套實際登場人形模板（每套 3 層 LOD，共 6 個 GLB）」；固定 `worker = 1`；將 `.btn-equip` 統一調整為 `>= 44 CSS px`；明確列出行動戰鬥 HUD 停用 `backdrop-filter: none` 的目標選擇器（`#vital-bars`、`#shield-hud`、`#quiver-hud`、頂部 1v1 狀態列）。

### Issue 14 [`egm-design`] - Severity: Nit
*   **Affected Scope:** [Lines 191-193](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L191-L193) (武器分類與 Tier 標註與 `WeaponDatabase.ts` 不符)
*   **Discrepancy Description:** `runic_greatsword` 實際為 `animationKind: 'sword'`（單手），`viking_axe_t3` 無盾時才走雙手斧；`recurve_longbow` 為 Tier 2，T3 純程序化弓為 `elven_runebow`。
*   **Rationale:** 避免實作與測試對裝備 Tier 認知錯位。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 修正為正確的 `WeaponDatabase.ts` 事實並改用 T3 `elven_runebow`，使「精簡 T3 純程序化步戰組」名實相符。
*   ***Proposed Edit:***
    *   Location: `L191-193` 及同步更新 `Detailed Implementation Plan #17`
    *   Change: 將弓箭改為 `elven_runebow`（T3 純程序化弓），並正確標註 `viking_axe_t3`（單／雙手斧）、`runic_greatsword`（長劍）、`centurion_blade`（單手劍）。

### Issue 15 [`egm-design`] - Severity: Nit
*   **Affected Scope:** [Lines 89-90, 132-133, 182](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L132-L133) (`BattleReferenceUI` 行動橫屏適配遺漏)
*   **Discrepancy Description:** `MainMenuUI` 行動主網格開放了 `reference`（`BattleReferenceUI`），但 `#battle-reference-container` 同樣存在 `justify-content: center; overflow-y: auto` 頂部裁切與 `.setup-back-btn` < 44px／無 safe-area 問題。
*   **Rationale:** 確保所有行動開放入口皆可順暢捲動與返回。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 僅需在行動 CSS 一併覆蓋 `#battle-reference-container` 與 `.setup-back-btn`，代價極低且消除死角。
*   ***Proposed Edit:***
    *   Location: `Technical Plan §1, §3` (`L132`, `L177`) 及同步更新 `Detailed Implementation Plan #16`
    *   Change: 在 `touch-controls.css`（`html[data-input-mode="touch"]`）一併涵蓋 `#battle-reference-container` 的 `justify-content: flex-start` 修正與 `.setup-back-btn` safe-area 及 `>= 44×44 CSS px` 尺寸。

### Issue 16 [`egm-structural`] - Severity: Nit
*   **Affected Scope:** [Lines 3-5, 7, 74-217, 256, 269, 275, 282](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L74-L217) (格式對稱性、連結與架構圖連線)
*   **Discrepancy Description:** 5 個 H4 後缺空行；HR 混用 80 連字號與 3 連字號；行號與路徑表記不一；架構圖漏畫 `ViewportOrientationGuard` 到活動場景／輸入層的連線；L275 四個競技場檔缺相對連結；L3–5 冒號位置不一。
*   **Rationale:** 提升設計文件結構一致性與可讀性。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 一次順手整理完畢，使文件完全符合 Markdown 與結構標準。
*   ***Proposed Edit:***
    *   Location: `FeatureRange` 全段格式微調
    *   Change: 補齊 5 個 H4 空行、統一 `---` HR、統一 `path/to/File.ts:start-end` 格式、補上 L275 四個競技場檔相對連結與架構圖 `ViewportOrientationGuard` 連線、統一粗體冒號位置。

### Issue 17 [`egm-style`] - Severity: Nit
*   **Affected Scope:** [Lines 13, 32, 37, 44, 58, 64, 69-70, 132, 143, 154, 160, 170, 174, 177, 182, 224, 235, 247, 279](SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md#L160-L182) (精確度與去口語化)
*   **Discrepancy Description:** 術語「開鏡」與「瞄準視角」混用；含模糊／口語用詞（約、建議、極簡、拍板、重複造輪子、同源）；指令漏 `npm run` 前綴。
*   **Rationale:** 提升技術文件精準度。
*   ***AI Suggestion:*** PROPOSE FIX
*   ***Justification:*** 與上述修正同批次清理，零額外成本。
*   ***Proposed Edit:***
    *   Location: 上述各行
    *   Change: 統一「瞄準視角（28° FOV）」、明確數值常數與 CSS flex 捲動規則、補齊 `npm run smoke:web` / `npm run smoke:desktop` 前綴與 `reference「圖鑑」` 標註，移除口語修飾詞。
