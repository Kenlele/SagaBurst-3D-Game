# Stage 7: Critic Review Report

*   **Target:** `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` (`FeatureRange: L1–L283`)
*   **Date:** 2026-12-06
*   **Standards:** `feature-spec-standard.md` (`egm-design`, `egm-structural`)
*   **Goldfish Context:** `ai_share/AGENTS.md`, `ai_share/ARCHITECTURE.md`, `tests/AGENTS.md`

## Reviewer Status

| Reviewer | Status |
| --- | --- |
| `egm-design` | completed |
| `egm-structural` | completed |
| `egm-style` | completed |

---

## Prioritized Findings (Blocker → Major → Nit)

### 🔴 Blockers

#### 1. [`design_critic-1-1`] `HumanoidAssetRegistry.preloadFactions` 違反全域 `ready` 守衛與 T1/T2 資產表契約
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L31`, `L100–103`, `L185`, `L189`, `L196`（`HumanoidAssetRegistry.ts:231-236, 1065-1068, 1204-1210, 1258-1261`、`Player.ts:380-407`、`NPC.ts:1032-1049`、`OrdinarySoldierProfile.ts:14-16`）
*   **Discrepancy:** `Player` 與 `NPC` 建構子檢查全域 `HumanoidAssetRegistry.ready`（要求 6 套普通人形全數就緒），只載 1–2 套將直接拋錯；且 T1/T2 角色讀取 `this.assets`（`roman-t1/t2`、`viking-t1/t2`）而非 `this.templates`（僅 T3）；`loadAll()` 亦未對 `templates` 去重。
*   **Recommendation:** 改為依 `{ faction, tier }` 宣告式預載（`preloadRequired`）並共用 in-flight Promise 去重；於 `HumanoidAssetRegistry` 新增單角色就緒檢查供 `Player`/`NPC` 使用，同時明訂玩家預設 `visualTier`。

#### 2. [`design_critic-1-2`] `keys['Space']` 合成虛擬跳躍與 `PlayerInput.clear()` / `keyup` 契約矛盾
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L146–154`, `L168`（`PlayerInput.ts:9-15, 19, 65`、`Player.ts:1193, 1235`）
*   **Discrepancy:** L146 規定不寫入實體 `keys`，L153 卻要求 `keys['Space']` 自動合成虛擬狀態；但 `PlayerInput.clear()` 直接 `delete this.keys[key]` 且 `keyup` 直接賦值，無法安全在普通物件上定義 getter。
*   **Recommendation:** 移除 `keys['Space']` 隱式合成敘述，改於 `PlayerInput` 新增公開 `readonly isJumpPressed: boolean`，讓 `Player.ts` L1193/L1235 讀取 `input.isJumpPressed ?? Boolean(input.keys['Space'])`。

#### 3. [`design_critic-1-3` / `structural-1-1`] 缺少 `feature-spec-standard.md` 強制要求的 `## Risks & Mitigations` 章節與四項關鍵 Failure Modes 防護
*   **Reviewer Lens:** `egm-design`, `egm-structural`
*   **Affected Scope:** `L1–283`（特別是 `L258–281`, `L30`, `L82–90`, `L188–190`, `L207`, `L211–216`）
*   **Discrepancy:** 缺少獨立的 `## Risks & Mitigations` 章節，且漏掉四項關鍵失敗模式與緩解設計：
    1. `src/main.ts`（L315–457）在 `showHome()` 前會自動恢復既有 Career / Custom Battle / Campaign session，行動端會直接繞過 `MobileFeatureGate` 進入桌面場景；
    2. PWA 圖示原始檔若放 `public/` 會破壞 `dist-desktop/` 零行動資源承諾與 `tests/release/smoke.mjs`；
    3. 行動網路 GLB 預載失敗／逾時／重複點擊與中途取消的防重入及錯誤回復 UI 未定義；
    4. `webglcontextlost` 未要求立即停止模擬與 RAF，且 `RuntimeGltfLoader.ts:14-16` 的 `detectionRenderer` 會永久持有第一個已銷毀的 `WebGLRenderer` 強引用。
*   **Recommendation:** 新增頂層 `## Risks & Mitigations` 章節，明確列出 Failure Modes、Security Implications、Scalability/Platform Limits 與上述四項具體緩解措施。

---

### 🟡 Majors

#### 4. [`design_critic-1-4`] `SoundManager` 建構即預載全部 17 支 WAV 且缺少 `AudioContext` 生命週期釋放
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L21`, `L208–210`（`SoundManager.ts:61-80, 142-144, 162-169`）
*   **Discrepancy:** `SoundManager` 建構子無條件呼叫 `preload()` 全載 17 支 WAV，且無 `dispose()`/`close()`，重複進出 `QuickDuelScene` 會累積未關閉的 `AudioContext` 觸及 iOS Safari 上限。
*   **Recommendation:** 新增建構子預載白名單（如 `preloadAssets?: readonly AudioAsset[]`，1v1 僅預載 `swordHit`、`projectileImpact`、`bowRelease`）並定義 `SoundManager` 單例複用或 `dispose()` 關閉 `AudioContext`。

#### 5. [`design_critic-1-5`] 遠程 1-frame 延遲釋放未規範幀內順序，且 `ArenaEquipmentMenu` 與 `InputControlSession` 脫鉤
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L110–116`, `L140–143`, `L162–167`, `L177`, `L194`（`Player.ts:961-996`、`ArenaEquipmentMenu.ts:11-43`）
*   **Discrepancy:** 若 `TouchCombatAdapter.tick()` 排在 `Player.update()` 之前會直接取消每發弓箭／標槍；`ArenaEquipmentMenu` 關閉時硬編碼 `requestPointerLock` 且未接 `EquipmentUI` 的 `onClose` 回呼與 `pointer*`/`touch*` 攔截。
*   **Recommendation:** 改採消費驅動右鍵釋放（或明確鎖定 `Player.update()` → `tick()` 順序），並將 `ArenaEquipmentMenu` 的開關統一接線 `InputControlSession` 與 `onClose`。

#### 6. [`design_critic-1-6`] `QuickDuelScene` 漏接既有競技場跨層追擊與邊界契約，且未處理桌面硬編碼 HUD 文案
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L173`, `L195–199`（`DuelArena.ts:41-42`、`CareerDuelArenaScene.ts:397-408, 432-445`、`Player.ts:916-920`、`index.html:1061-1063`）
*   **Discrepancy:** 漏掉 `ArenaChaseRoute` + `stairNavigation` + `ArenaSupportTracker`（玩家上階梯時 AI 會卡在平地）、`arena.constrainGroundedBody()`、`resolveEntityCollision()` 與 `navigation.beginFrame()`；另 `Player.ts:918` 寫死 `· 按住右鍵舉盾`、`index.html:1061` 寫死鍵鼠提示。
*   **Recommendation:** 在 `QuickDuelScene` 迴圈補齊上述既有競技場契約，並於觸控模式隱藏 `#controls-hint` 及移除桌面右鍵舉盾文案。

#### 7. [`design_critic-1-7`] `HumanoidAssetRegistry.loadTemplate()` 內部並行下載 LOD0–2 且未明定 `KTX2Loader.setWorkerLimit(1)` 時機
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L189–190`, `L261`（`HumanoidAssetRegistry.ts:1093-1097`、`RuntimeGltfLoader.ts:43-46`）
*   **Discrepancy:** `loadTemplate()` 內部對 LOD0–2 用 `Promise.all`，同時載 2 陣營將有 6 份 GLB `ArrayBuffer` 同時駐留；`setWorkerLimit(1)` 必須於 `ktx2Loader()` 首次載入前初始化。
*   **Recommendation:** 明訂 `RuntimeGltfLoader` 初始化時套用 `setWorkerLimit(1)`，行動端預載改為循序載入各模板與各 LOD。

#### 8. [`structural-1-2`] `### Additional Resources` 與 `### Future Improvements` 標題階層違規
*   **Reviewer Lens:** `egm-structural`
*   **Affected Scope:** `L269–281`（L271, L277）
*   **Discrepancy:** 使用 H3 導致兩節被誤巢狀於 `## Non-Functional Requirements` 之下。
*   **Recommendation:** 改為頂層 H2（`## Additional Resources`、`## Future Improvements`）。

#### 9. [`structural-1-3`] `## Alternatives Considered` 歸因格式違反規範、項目混併且漏列主選單策略
*   **Reviewer Lens:** `egm-structural`
*   **Affected Scope:** `L218–255`（L230, L236, L248, L250–254）
*   **Discrepancy:** 多處寫 `Rejected by author:` 未附 issue／PR 連結（且格式與 A/D 不對稱）；Alternative F 硬併「進場模式」與「裝備池」兩正交維度；漏列「主選單行動呈現策略」替代方案比較。
*   **Recommendation:** 統一改為客觀技術權衡理由，將 Alternative F 拆為兩項，並補入主選單呈現策略替代方案。

#### 10. [`structural-1-4`] `## Open Questions` 參照不可見的草稿歷史（「原列」）
*   **Reviewer Lens:** `egm-structural`
*   **Affected Scope:** `L42–44`
*   **Discrepancy:** L44 引用「原列三項架構決策」，破壞規格自包含性。
*   **Recommendation:** 改為自包含表述（「無未決問題」並指向 `Technical Plan`／`Alternatives Considered`，或以精簡決策表呈現）。

#### 11. [`style-1-1` / `style-1-2`] 目標裝置誤寫為 `iOS 15 Pro+`，且 L28「一鍵進入」與 `QuickDuelSetupUI` 矛盾
*   **Reviewer Lens:** `egm-style`
*   **Affected Scope:** `L11`, `L24`, `L28`（對照 `L44`, `L51`, `L93–94`, `L181`, `L250–254`）
*   **Discrepancy:** `iOS 15 Pro+` 混淆系統與機型；L28 寫「一鍵進入」直接矛盾 1 頁式 `QuickDuelSetupUI` 與 Alternative F；「閉環」屬商業慣用語。
*   **Recommendation:** 統一改為「iPhone 15 Pro 及以上機型與 iPad（iOS / iPadOS Safari 與 Standalone PWA）」；L24/L28 改為精確描述經 1 頁 `QuickDuelSetupUI` 開戰的端對端遊玩流程。

#### 12. [`style-1-3` / `style-1-7` / `style-1-8`] 過寬宣稱與未校準表述（Electron 零異動、任意單 PR 獨立回滾、誇飾語句）
*   **Reviewer Lens:** `egm-style`
*   **Affected Scope:** `L13`, `L21`, `L30`, `L241`, `L264`, `L267`
*   **Discrepancy:** Web 與 Electron 共用 `src/` 與 `index.html`（實際有新增卡片、關閉鈕、`viewport-fit=cover` 等跨端改動），不可宣稱「100% 原路徑」或「完全不含行動資源」；遞進依賴的 3 份 PR 不可宣稱「任何單一 PR 均可獨立回滾」；L13 單句過長且「極易／立即撞爆／零汙染」屬未量化口語。
*   **Recommendation:** 精確界定 Electron 僅排除 PWA manifest／Apple meta／PWA 圖示與觸控／直立覆蓋層；回滾改為「依反向依賴順序回滾任一階段 PR」；拆分長句並改為中性風險表述。

#### 13. [`style-1-4` / `style-1-5` / `style-1-6`] 規格內部數值與規格落差（1–2 套 vs 必載 2 陣營、worker 1 或 2、`.btn-equip >= 40px`、缺少 `backdrop-filter: none` 選擇器）
*   **Reviewer Lens:** `egm-style`
*   **Affected Scope:** `L31`, `L103–104`, `L170`, `L177`, `L189–190`, `L261`
*   **Discrepancy:** 對立陣營 1v1 必載 2 套（各 3 層 LOD = 6 個 GLB），寫「1–2 套」不自洽；L190 寫 `worker 上限 1（或 2）` 與架構圖／NFR 的 `1` 矛盾；L177 `.btn-equip >= 40px` 違反 L170「所有按鈕 `>= 44×44`」；Technical Plan 未列出關閉 `backdrop-filter` 的目標 HUD 選擇器。
*   **Recommendation:** 統一載入數說明（含每套 3 LOD）、固定 `worker = 1`、將 `.btn-equip` 統一為 `>= 44px`（或明定例外範圍），並補上具體 `backdrop-filter: none` 選擇器。

---

### 🟢 Nits

#### 14. [`design_critic-1-8`] 武器分類與階級標註與 `WeaponDatabase.ts` 實際資料不符
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L191–193`（`WeaponDatabase.ts:120-132, 147-152, 213-240`）
*   **Discrepancy:** `runic_greatsword` 實際為單手劍（`sword`），`viking_axe_t3` 無盾時才走雙手斧（`axeAttack2H`）；`recurve_longbow` 是 Tier 2，T3 純程序化弓為 `elven_runebow`。
*   **Recommendation:** 修正武器標註，並確認弓箭選用 `elven_runebow`（T3）或調整標題為 T2–T3 裝備池。

#### 15. [`design_critic-1-9`] `BattleReferenceUI`（圖鑑）開放於行動主網格卻遺漏矮橫屏與安全區適配
*   **Reviewer Lens:** `egm-design`
*   **Affected Scope:** `L89–90`, `L132–133`, `L182`（`BattleReferenceUI.ts:23-32`、`battle-setup.css:2-20, 27-41`）
*   **Discrepancy:** `#battle-reference-container` 同樣有 `justify-content: center; overflow-y: auto` 頂部裁切與 `.setup-back-btn` 小於 44px／無 safe-area 問題。
*   **Recommendation:** 在行動 CSS 一併修正 `#battle-reference-container` 與 `.setup-back-btn`，或將 `reference` 移出 Phase 1 行動開放名單。

#### 16. [`structural-1-5` / `structural-1-6` / `structural-1-7` / `structural-1-8`] 排版格式、HR 語法、路徑與行號格式不對稱
*   **Reviewer Lens:** `egm-structural`
*   **Affected Scope:** `L3–5`, `L7`, `L74–217`, `L256`, `L269`, `L275`, `L282`
*   **Discrepancy:** 5 個 H4 後缺空行；HR 混用 80 連字號與 3 連字號；模組路徑與 `file:line` 格式不一；架構圖漏畫 `ViewportOrientationGuard` 至場景／輸入層的連線；L275 四個競技場檔案缺相對連結；L3–5 冒號位置與全文不一致。
*   **Recommendation:** 補齊 H4 空行、統一 `---` 分隔線、統一 `path/to/File.ts:start-end` 格式、補齊 L275 連結與架構圖連線。

#### 17. [`style-1-9` / `style-1-10` / `style-1-11`] 精確度、術語統一與去口語化
*   **Reviewer Lens:** `egm-style`
*   **Affected Scope:** `L13`, `L32`, `L37`, `L44`, `L58`, `L64`, `L69–70`, `L132`, `L143`, `L154`, `L160`, `L170`, `L174`, `L177`, `L182`, `L224`, `L235`, `L247`, `L279`
*   **Discrepancy:** 「開鏡 28° FOV」應統一為「瞄準視角」；移除「約／建議／極簡／拍板／重複造輪子／同源」等模糊或口語用詞；補齊 `npm run smoke:web`／`npm run smoke:desktop` 前綴與 `reference` 中文標註。
*   **Recommendation:** 依 `egm-style` 改寫建議逐項精修。
