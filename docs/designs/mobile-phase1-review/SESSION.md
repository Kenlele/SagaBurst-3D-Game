# SagaBurst-3D-Game 協作開發 Session 歷程記錄

## 專案資訊

- **Repository**：`https://github.com/Kenlele/SagaBurst-3D-Game`
- **本機路徑**：`/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game`
- **目前版本 / Commit**：`v2.1.0` · `main` @ `855d628b`
- **專案開發慣例**（摘自 `ai_share/AGENTS.md` 與 `ai_share/ARCHITECTURE.md`）：
  - 開發分支通常進 `dev`，驗證後再合入 `main`（本 repo 目前遠端僅有 `main` 分支）。
  - 技術約束：TypeScript + Vite + 原生 Three.js + HTML/CSS UI，不引入額外前端框架或外部物理引擎。
  - 所有自動化測試置於 `tests/`（Vitest，全庫上限 1,000 cases、單一 leaf ≤ 100ms）。

---

## Session #1 — 2026-12-06：專案拉取、架構盤點與連線模式／邏輯衝突分析

### 1. 本次執行項目
- [x] Clone `https://github.com/Kenlele/SagaBurst-3D-Game.git` 至 `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game`
- [x] 盤點專案目錄結構、技術棧與文件（`package.json`、`README.zh-TW.md`、`docs/releases/v2.1.0.md`、`ai_share/`）
- [x] 深入審閱連線模組（`electron/coop-*.cjs`、`src/coop/*`）與場景整合點（`main.ts`、`Game.ts`、`TownScene.ts`、`CareerDuelArenaScene.ts`、`CareerArenaCombatScene.ts`、`DamageRouter.ts`）
- [x] 彙整已確認之邏輯衝突與架構風險，建立本歷程記錄檔

---

### 2. 技術棧總覽

| 層級 | 使用技術 | 說明 |
| --- | --- | --- |
| 語言與建置 | **TypeScript 5.5** + **Vite 5.3** | `strict: true`，雙建置目標：Web（`dist/`）與桌面版（`dist-desktop/`） |
| 3D 渲染與資產 | **Three.js r167** + **GLB / KTX2 (BasisU) / Meshopt** | `RuntimeGltfLoader` 共用 KTX2Loader 與 MeshoptDecoder；自訂 LOD、骨骼蒙皮、武器/弓箭 socket 與陰影策略 |
| UI 介面 | **原生 HTML / CSS / DOM** | 無 React/Vue 等前端框架，各系統直接操作 DOM |
| 物理、碰撞與 AI | **自研數學／地形／空間網格／A\* 導航** | `Terrain.ts`、`SpatialGrid.ts`、`ObstacleCollisionSpatialIndex.ts`、`src/navigation/`、`WeaponSweep`、`ProjectileBallistics` |
| 音效與語音 | **Web Audio API + 靜態音檔** | `SoundManager.ts` 集中管理，錄音檔與合成音效並用 |
| 桌面端封裝 | **Electron 44.5** + **electron-builder 26** | 以自訂協定 `sagaburst://game/` 離線載入資產，sandbox + contextIsolation + `preload.cjs` |
| 連線通訊 | **WebSocket (`ws` 8.18)** + **Electron IPC** | 純中繼 Relay Hub（Port `47820`），JSON 控制訊息 + 自訂 Binary 20 Hz 快照 |
| 存檔儲存 | **瀏覽器 `localStorage` / `sessionStorage`** | Web 與 Electron 各自保存（不跨端同步）；Co-op 客機透過 `MemoryStorage` 隔離主機存檔 |
| 測試與品質 | **Vitest 4** + **Playwright 1.61** + **ESLint 10** | 503 支 `.ts` 原始檔、150 支 `.test.ts` 測試檔 |

---

### 3. 整體系統架構

```text
SagaBurst-3D-Game/
├── electron/                 # Electron 桌面外殼與區網連線中繼
│   ├── main.cjs              # 視窗、sagaburst:// 協定與權限控管
│   ├── preload.cjs           # 暴露 window.sagaburstCoop IPC 橋接
│   ├── coop-hub.cjs          # 1 Host + 1 Guest 純轉送 WebSocket Hub (預設 47820)
│   └── coop-net.cjs          # 主行程持有 WS 連線（跨頁面 reload 不斷線）
├── src/
│   ├── main.ts               # 總入口：Co-op 優先路由、DEV 模式、存檔恢復、主選單
│   ├── Game.ts               # 戰鬥主場景（約 5,500 行）：主迴圈、玩家/NPC/坐騎/投射物/UI
│   ├── town/                 # 生涯城鎮獨立場景（TownScene 約 4,650 行）、居民、商店、四門攻城
│   ├── arena/                # 競技場場景：1v1/2v1 單挑、軍團試煉、戰俘越獄
│   ├── career/               # 生涯系統：軍功、軍階晉升、職業路線、任務狀態、賽馬、劇情、教學
│   ├── battle/               # 編隊、軍隊命令（ArmyCommandController）、自訂戰鬥配置
│   ├── campaign/             # 防守戰役、移動攻城坡道車（MobileSiegeRamp）、城門控制
│   ├── combat/               # 統一傷害路由（DamageRouter）、歸因事件、盾牌格擋、坐騎護甲
│   ├── player/               # 玩家控制、輸入、步行與騎乘狀態
│   ├── world/                # NPC AI、坐騎（馬/貓/雪豹/柯基/巨鷹）、地形、武器/人物資產與 LOD
│   ├── movement/ & navigation/ # 移動物理與 A* 導航網格
│   ├── rpg/ & save/          # 裝備資料、背包、七項戰鬥技能、SaveManager、GameStorage 抽象
│   ├── coop/                 # 區網合作協定、連線層、場景交接、主機/客機同步與結算
│   ├── training/             # 訓練場假人與練習模式
│   ├── audio/ & ui/ & debug/ # 音效、HUD/選單、DEV 預覽與效能工具
├── tests/                    # 150 個測試檔（含 tests/coop/ 與 persistence 隔離測試）
├── ai_share/                 # 架構文件、開發規則、交接狀態與待辦方向
└── tools/                    # 資產處理、GLB 貼圖預算與正規化腳本
```

---

### 4. 連線模式詳解（LAN Co-op）

#### 4.1 是否有連線模式？支援範圍為何？
**有**。專案在 `v2.1.0` 已完整實作 **2 人區網合作（LAN Co-op：1 Host + 1 Guest）**，入口位於主選單的「區網合作 CO-OP」。

- **支援場景**（全部在 **Career 生涯模式** 內）：
  1. `game`：生涯戰場任務（含前哨戰、橋頭決戰、空戰、貓騎兵等）
  2. `town`：生涯城鎮（可共同走動、交火、城鎮敵對、四門守城戰、三人賽馬）
  3. `arena`：競技場單挑（轉為 2v1）
  4. `trial`：競技場軍團試煉
  5. `prison`：戰敗後的戰俘越獄
- **不支援**：Custom Battle（自訂戰鬥）、獨立 Defense Campaign（防守戰役）、Training Ground（訓練場）、舊城鎮內單挑、超過 2 人連線、跨網際網路配對／打洞（純區網 IP 直連）。

#### 4.2 連線拓撲與傳輸方式
- **架構**：**Host-Authoritative（主機權威）狀態同步 + 中繼轉送（Relay Hub）**。
- **Electron 桌面版**：
  - 主機端在 Electron Main Process 自動啟動 `electron/coop-hub.cjs`（`ws` `WebSocketServer` 監聽 `0.0.0.0:47820`）。
  - 主機與客機的 WebSocket 連線皆由 `electron/coop-net.cjs` 留在 Main Process，透過 `preload.cjs` 的 `window.sagaburstCoop` IPC 傳給 Renderer，因此 **Town ↔ 戰場 ↔ 競技場之間的整頁 reload 不會斷線**。
- **Web 瀏覽器版**：
  - 主機需手動在終端機執行 `npm run coop:hub` 啟動中繼，並用 `npm run dev -- --host` 提供網頁。
  - `BrowserCoopBridge`（`src/coop/CoopLink.ts`）直接連 `ws://<ip>:47820/?role=host|guest`，並把連線資訊存在 `sessionStorage`，每次整頁切換後自動重連。

#### 4.3 同步機制與協定設計
- **場景切換與存檔隔離（`src/coop/CoopLaunch.ts`）**：
  - 主機進場時廣播 `{ t: 'launch', payload }`，附上場景類型、設定與主機的 `localStorage`（Career/RPG/Campaign）與 `sessionStorage` 快照。
  - 客機備份自己的 `sessionStorage`，將主機存檔裝入 `MemoryStorage` 覆蓋全域 `gameStorage()` 後整頁 reload，以相同資料建出世界幾何，再刪掉本機 NPC／坐騎改由主機快照驅動。
  - 客機的角色外觀、武器、坐騎與 HR 私兵則在覆蓋前從客機自己的 `localStorage` 讀取（`coopGuestPlayerSource`、`coopGuestOwnSquad`）。
- **即時同步（`src/coop/CoopProtocol.ts`、`src/coop/CoopMission.ts`）**：
  - **JSON 控制訊框**：`hello`、`launch`、`ready`、`spawn`（含動態生成與移除 ID）、`guest`（20 Hz 客機狀態與坐騎）、`hit`（客機命中回報）、`selfDamage`（墜落自傷）、`fire` / `ev`（投射物視覺）、`guestSquad` / `order` / `squadFollow`（客機私兵部署與下令）、`siege`（每 0.4 秒同步攻城車與城門）、`structures`（建物 HP）、`townState` / `townResult`、`raceStatus` / `raceAward`、`missionMerit`、`prisonPickup`、`end`。
  - **Binary 世界快照（20 Hz）**：主機將所有 NPC、主機化身、坐騎的位置／朝向／速度／動畫動作／旗標／拉弓比例／HP 及客機 HP 編碼為緊湊二進位（每個 Actor 25 bytes、Mount 23 bytes）推送給客機；客機端做指數平滑插值（大於 8m 直接瞬移）。
  - **傷害與 AI 權威**：客機角色在主機端以一個友善傀儡 NPC（`proxy`，`coopPuppet = true`）存在，敵軍 AI 照單人邏輯鎖定並攻擊它；客機端透過 `DamageRouter.setDamageInterceptor` 攔截自己的攻擊並轉送 `{ t: 'hit' }` 給主機結算，客機血量由主機快照同步回來。

---

### 5. 已確認的邏輯衝突與架構風險

#### 高嚴重度（實質功能失效、漏洞或資料破壞）

1. **隊友（Guest）戰鬥技能經驗值（Skill XP）完全失效**
   - **位置**：`src/combat/DamageRouter.ts:105-250`、`src/coop/CoopMission.ts:747-752, 988-1056`、`src/Game.ts:4426-4444`、`src/town/TownScene.ts:1541-1553`、`src/arena/CareerDuelArenaScene.ts:247, 642-655`、`src/arena/CareerArenaCombatScene.ts:307, 715`
   - **衝突內容**：文件與程式設計（`commitCoopGuestSkills`、`CoopPlayerSource.commitSkills`、`tickSkillFlush`）皆預期客機在合作模式中持續累積並保存自己的技能經驗；但 `CoopGuestMission` 註冊了 `setDamageInterceptor`，而 `DamageRouter` 在 `damageNpc`（L133）、`damageMount`（L106）、`damagePlayer`（L179）被攔截時會**直接 early return**，完全跳過 `emitDamageApplied`、`emitHitBlocked` 與 `player.onShieldBlock`。`CoopGuestMission` 本身既沒補發事件，主機也沒把 XP 結果回傳給客機，導致**客機在所有合作場景中都拿不到任何攻擊、破甲或格擋技能經驗**。

2. **隊友換裝／切換武器可觸發免費回血漏洞（`syncProxy` 順序錯誤）**
   - **位置**：`src/coop/CoopMission.ts:384-402`、`src/world/NPC.ts:1358-1363`
   - **衝突內容**：客機每次切換武器／盾牌（`key !== this.guestLookKey`），主機會銷毀並重建 `this.proxy`：
     - 先用舊 `hp` 與新建 NPC 的預設基礎 `npc.maxHp`（如 T1=100）比對並扣血（L391：`if (hp < npc.maxHp) npc.takeFallDamage(npc.maxHp - hp)`）。
     - 接著才在 L402 呼叫 `this.proxy.applyCoopMaxHp(state.maxHp)`，而 `applyCoopMaxHp` 是**依現有血量比例放大**（`ratio = currentHp / _maxHp`）。
     - 若客機因技能／軍階擁有 300 maxHp、目前剩 150 HP（50%），切武器時 `150 < 100` 為 false → 新建 NPC 維持 100/100（100%）→ `applyCoopMaxHp(300)` 直接變成 **300/300 滿血**！就算剩 50 HP 也會被放大為 150 HP；同時盾牌耐久也會一併重置。

3. **不同文化陣營（羅馬 vs 維京）合作時，建物與攻城車的可破壞判定完全反轉**
   - **位置**：`src/world/DamageableObstacle.ts:99-101`、`src/Game.ts:368`、`src/town/TownScene.ts:1294`、`src/coop/CoopMission.ts:669`
   - **衝突內容**：合作模式允許客機使用自己存檔的角色與文化陣營（羅馬主機可配維京客機）。然而 `DamageableObstacle.isDamageableBy(attackerFaction)` 檢查的是**文化陣營**（`'roman' | 'viking'`）而非戰鬥立場（`Faction.PLAYER` vs `Faction.ENEMY`）。當羅馬主機與維京客機合作守城／守前哨時，敵方攻城車 `ownerFaction === 'viking'`、主機城門與木柵 `ownerFaction === 'roman'`，導致**維京客機無法傷害敵方攻城車，反而能摧毀主機方的羅馬城門與防禦工事**。

4. **UI／發版說明與實際「寫入隊友存檔」行為嚴重矛盾（含強制叛變風險）**
   - **位置**：`src/coop/CoopLobbyUI.ts:63`、`docs/releases/v2.1.0.md:31-33`、`src/town/TownScene.ts:1080-1082, 1129, 1301, 3370, 4229-4242`、`src/coop/CoopMissionMerit.ts:86-94`、`src/coop/CoopTownResult.ts:33-41`
   - **衝突內容**：
     - 大廳 UI（`CoopLobbyUI.ts:63`）寫著：「**除了隊友贏得的賽馬獎勵，合作模式不會寫入隊友的存檔**」；v2.1.0 發版說明寫著只保存技能進度與賽馬獎勵；客機城鎮暫停選單（`TownScene.ts:1301`）寫著：「城鎮服務、指揮與任務都由主機操作」。
     - **實際程式碼卻會直接寫入客機真實 `localStorage`**：
       - `commitCoopMissionMerit`：寫入任務軍功、`claimedBattleIds` 與 `lifetimeStats`（勝場／死亡／擊殺／傷害）。
       - `TownScene.commitCoopGuestProfile`：客機實際上可使用城鎮商店、坐騎、HR 招募／遣散、晉升、職業與裝備，且全部寫回客機本機存檔。
       - `commitCoopTownResult`：若主機在城鎮觸發敵對並結算，會直接扣除客機 `availableMerit`，甚至**在擊敗城鎮時將客機自己的單人生涯存檔強制叛變為敵對陣營並重設軍階為新兵（Recruit）**！這與 UI 承諾嚴重背離。

#### 中嚴重度（戰鬥平衡、場景狀態不同步與過場競態）

5. **隊友的破甲（`armorBreakLevel`）與格擋（`blockingLevel`）技能在主機端完全無效**
   - **位置**：`src/coop/CoopMission.ts:652-684`、`src/combat/CombatAttribution.ts:161`、`src/combat/DamageRouter.ts:84-86`
   - **衝突內容**：主機端 `applyGuestHit` 使用 `createNpcCombatActorRef(proxy)`，沒有攜帶客機的 `armorBreakLevel`（封包中也未傳送），導致客機打盾牌與重甲坐騎時破甲穿透永遠是 0%；而敵人打客機盾牌時，`DamageRouter` 檢查 `'blockingLevel' in target`，因 `proxy` 是 `NPC`，客機的格擋等級也完全不生效。

6. **客機城鎮服務可用性檢查混用「客機單人存檔」與「已停用的本機 NPC」**
   - **位置**：`src/town/TownScene.ts:1081-1082, 3368-3380`
   - **衝突內容**：
     - `startCoopGuest()` 將 `this.profile` 直接換成客機自己的存檔 `ownProfile`（未帶入主機的 `activeMission`/`activeRace`）。
     - `serviceAvailable(id)` 呼叫 `areOrdinaryTownServicesPeaceful(this.profile, this.event.hostile)`（L3371）：若客機自己單人存檔裡剛好有未結任務／賽馬／城鎮敵對，客機在主機的和平城鎮反而無法使用服務；反之主機正在賽馬或單挑時，客機端也看不到主機的鎖定狀態。
     - L3377 檢查 `this.event.allActors.get(id)?.dead`，但客機上的 `this.event.allActors` 是開局被移除的本機 NPC，不會隨主機快照更新存活狀態。

7. **主機戰敗轉入「越獄」時，會誤發 `end` 給客機造成過場競態**
   - **位置**：`src/Game.ts:380, 3889-3903, 3931`
   - **衝突內容**：一般返城在 L3931 會先呼叫 `this.coopHost.dispose(false); this.coopHost = undefined` 避免觸發 `pagehide` 送出 `end`。但 L3889-3903 的被俘轉越獄分支直接 `window.location.href = ...` 返回，遺漏了 `dispose(false)`，導致 `pagehide` 觸發 `dispose(true)` 送出 `{ t: 'end' }`，在客機畫面跳出「主機已結束任務」的阻斷遮罩。

8. **城鎮模式（含四門守城戰）完全停用投射物同步**
   - **位置**：`src/town/TownScene.ts:986, 1094`、`src/coop/CoopMission.ts:313, 687`
   - **衝突內容**：`TownScene.coopPort` 硬編碼 `arrows: [], projectiles: false`，但 `startCoopGuest` 仍呼叫 `this.coopGuest?.onProjectile(...)` 發送 `fire` 訊息，主機端因 `projectiles === false` 靜默丟棄。結果主機看不到客機射出的箭，四門守城戰中客機也看不到任何敵方弓兵／塔樓弓兵／巨鷹射出的箭矢。

#### 低〜中嚴重度（傳輸層與邊界條件）

9. **Web 線上版（HTTPS）與中繼 Hub 的連線邊界問題**
   - `src/coop/CoopLink.ts:105` 硬編碼 `ws://`，在 GitHub Pages (`https://`) 上會因瀏覽器 Mixed Content 政策無法連往區網 IP，僅限本機 `http://` 開發伺服器或 Electron 桌面版使用。
   - `electron/coop-hub.cjs:29` 無 WebSocket ping/pong 心跳機制，若任一方網路瞬斷留下半開連線（half-open socket），重新連線會被 `4001 occupied` 拒絕。
   - `src/coop/CoopMission.ts:956-964, 1050-1054`：客機墜落傷害先在本機扣血再通知主機，在下一幀主機快照尚未反映前，`applyHostHp` 會先把客機 HP 抬回舊值再扣一次（短暫回彈）；若客機死亡後主機復活 proxy，`player.dead` 條件也會阻止客機同步復活。
   - `src/coop/CoopMission.ts:652-684`：主機完全信任客機上報的傷害值（僅上限 5000）、部位、位置與 `maxHp`，無距離／視線／冷卻校驗（區網熟人遊玩尚可接受，但若擴展為公開連線則不安全）。
   - `src/coop/CoopProtocol.ts:158`：`CoopIdRegistry` 超過 65,534 個分配後會繞回 1，未檢查該 ID 是否仍存活。

---

### 6. 下一步建議（待與使用者確認）
- 使用者選定先以 **EGM (`egm-brainstorm`)** 啟動「**手機／平板網頁可玩性（Phase 1: 1v1 / 1vAI）**」設計探索。

---

## Session #2（接續同日）— 2026-12-06：EGM Brainstorm（行動與平板網頁可玩性 Phase 1）

### 1. 本次執行項目
- [x] 確認本機已安裝 Google EGM 外掛（`~/.gemini/config/plugins/egm` v0.1.1 @ `63e239d`）
- [x] 執行 `egm-brainstorm` Step 1 多輪需求釐清（確立目標：iOS 15 Pro+ 手機／平板網頁版、強制橫屏、PWA、PUBG 式簡化觸控、先測 1v1 / 1vAI、Fork 測試後回推上游）
- [x] 因環境不支援巢狀子代理，依 EGM 規範直接平行派發全部 7 位零上下文 Goldfish 審查員（`egm-design`、`egm-codebase-details`、`egm-zoom-out`、`egm-comprehension`、`egm-implementation-readiness`、`egm-structural`、`egm-inventive-catalyst`）
- [x] 去重彙整 7 份審查報告並寫入 `/Users/yonglinlai/Desktop/saga/concepts_brief.md`
- [x] 發布定稿 RFC 至 `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md`（供團隊討論與後續 `/egm:egm-draft` 接續）

---

## Session #3（接續同日）— 2026-12-06：EGM Draft 正式設計文件撰寫與定稿

### 1. 本次執行項目
- [x] 執行 `/egm:egm-draft` 依序完成 Overview/Goals/CUJs → 架構決策拍板 → Technical Plan → Alternatives Considered → Detailed Implementation Plan（22 項檔案與 PR 1–3 拆分）→ Reconciliation 對照檢查
- [x] 拍板三項關鍵細節：1 頁式開戰設定面板（陣營／競技場／T1–T3）、行動主選單主網格＋底部桌面提示列、精簡 T3 純程序化步戰裝備池（零外部武器 GLB）
- [x] 正式設計文件儲存至 `/Users/yonglinlai/Desktop/saga/SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md`（狀態：`Proposed`）

### 2. 下一步
- 執行 `/egm:egm-review SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` 進行五階段全新 Goldfish 設計審查，把關實作就緒度後即可切入 PR 1 開發。

### 2. 已拍板之 Phase 1 核心架構決策（已定稿更新至 `concepts_brief.md`）
1. **獨立輕量 1v1 競技場（`QuickDuelScene`）**：不重刻新地圖、不改動 `Game.ts` / `BattleSetupUI` / `BattleConfig`；直接複用現成程序化 `DuelArena`（`roman-colosseum` / `viking-valhalla`，無 64 塊 `Meadow` 草地）、`Player`、`NPC`、`DamageRouter`、`EquipmentUI`，只預載步戰 2 名角色與武器。
2. **背包按鈕解盾弓互斥**：觸控 HUD 新增「背包按鈕」呼叫裝備視窗（補觸控 `×` 關閉鍵並暫停模擬），由玩家自行裝備盾牌或弓箭；右側副鍵依裝備動態切換「舉盾」或「單指拉弓拖曳射擊（延遲 1 幀釋放 `isRightMouseDown`）」。
3. **輕量 PWA 與 Electron 隔離**：採無 Service Worker 的條件式 Manifest + Apple Meta（僅 `mode !== 'desktop'` 注入）＋全站直立強制轉橫遮罩（`z-index: 20000`）。
4. **驗證策略**：純邏輯多指狀態機進 Vitest；Fork 開發期用電腦模擬器內測，推回上游 PR 前補一次實體 iOS（HTTPS）冒煙測試。

---

## Session #4（接續同日）— 2026-12-06：EGM Review 五階段互動式審查完成

### 1. 本次執行項目
- [x] 完成 `/egm:egm-review SagaBurst-3D-Game/docs/designs/mobile-web-playability-phase1.md` 互動式五階段審查（Stages 5 → 6 → 7 → 8 → 9）：
  - **Stage 5（Initial Zoom Out）**：`zoom_out_report.md`（1 Blocker, 5 Major, 3 Nit）
  - **Stage 6（Comprehension Test）**：`comprehension_report.md`（8 Major, 2 Nit + 雙段複述）
  - **Stage 7（Critic Review）**：`critic_report.md`（3 Blocker, 10 Major, 4 Nit）＋ `goldfish_review_report.md`（17 項 `PROPOSE FIX`，使用者選擇暫不套用直接繼續）
  - **Stage 8（Intermediate Zoom Out）**：`intermediate_zoom_out_report.md`（1 Blocker, 8 Major, 5 Nit）
  - **Stage 9（Implementation Readiness Test）**：`implementation_readiness_report.md`（4 Blocker, 11 Major, 8 Nit）
- [x] 使用者於 Stage 9 Checkpoint 選擇結束審查（Conclude review and finalize document）。

### 2. 實作前必須處理之殘留 Blocker（尚未回寫設計文件）
1. **`HumanoidAssetRegistry` 階級資產預載與 `NPC.ts` / `Player.ts` 就緒守衛**（`IR-B1`）：須改為階級感知預載 + 細粒度 `isVisualReady(...)`，並更新 `Player.ts` 與 `NPC.ts` 取代全域 `HumanoidAssetRegistry.ready`。
2. **`QuickDuelScene` 每幀順序與弓／標槍釋放**（`IR-B2`）：須採 `ThirdPersonCamera.update()` → `Player.update()` → `TouchCombatAdapter.tick()`（或消費驅動清除虛擬右鍵），否則 100% 吞箭且標槍變近戰揮砍。
3. **`PlayerInput` ↔ `Player.ts` 虛擬跳躍／左鍵型別與生命週期**（`IR-B3`）：補齊 `PlayerInput.isVirtualJump`、`consumeLeftGesture()` 同步與 `Player.ts:869` / `L1235` 契約，避免 `tsc` 編譯失敗。
4. **`EquipmentUI` / `ArenaEquipmentMenu` 接線與 `z-index` 層級衝突**（`IR-B4`）：補 `session` / `onEquipChanged` / `onVisibilityChange` / `onCloseRequest`，並將 `TouchControlsOverlay` `z-index` 降至 `1001` 以下（避免蓋住 `#character-modal`）。
5. **風險緩解與既有重用項（Stage 7/8 殘留）**：`main.ts` 行動端自動恢復守衛與動態 `import()`、`ArenaChaseRoute` + `ArenaSupportTracker` 階梯導航、`InventoryManager.rangedEnabled` 副動作鍵判斷、`#combat-equipment-hud` 重排、`vite.config.ts` 補 `mode !== 'test'`、`NPC.respawnEnabled = false` 與 `tests/release/smoke.mjs` 斷言對齊。

---

## Session #5 — 2026-12-08：設計文件回寫修訂與 PR 1 基礎層實作完成

### 1. 本次執行項目
- [x] 將 EGM 五階段審查之全部 4 項 Blocker 與關鍵 Major 回寫修訂至 `docs/designs/mobile-web-playability-phase1.md`（補齊 `## Risks & Mitigations`、`HumanoidAssetRegistry` 階級感知預載、`Camera → Player → Adapter.tick` 順序、`PlayerInput` ↔ `Player.ts` 虛擬跳躍契約、`EquipmentUI`/`ArenaEquipmentMenu` 接線與 `z-index: 950`、限縮 `MOBILE_PHASE1_MODES` 為 `quick-duel`）。
- [x] 依 TDD（Red → Green）完成 **PR 1** 全部程式碼與單元測試：
  - 新增：`src/platform/PlatformCapabilities.ts`、`src/platform/MobileFeatureGate.ts`、`src/input/InputControlSession.ts`、`src/input/TouchStateMachine.ts`、`src/input/TouchCombatAdapter.ts`
  - 修改：`src/player/PlayerInput.ts`、`src/player/Player.ts`、`src/world/NPC.ts`、`src/rendering/SceneRenderer.ts`、`src/world/RuntimeGltfLoader.ts`、`src/world/HumanoidAssetRegistry.ts`、`src/audio/SoundManager.ts`
  - 測試：`tests/ui/PlatformCapabilities.test.ts`、`tests/ui/PlayerInputPointerLock.test.ts`、`tests/movement/TouchControlsState.test.ts`、`tests/audio/SoundManagerResume.test.ts`
- [x] 驗證全數通過：PR 1 Vitest 17/17（max `2.3ms`）、相鄰測試 8/8（max `4.4ms`）、`lint:test` 0 errors、`typecheck:test` 0 diagnostics、`build:web` 與 `build:desktop` 皆成功。

### 2. 下一步
- 實作 **PR 2**：條件式 PWA Vite plugin + 不透明圖示（`src/platform/pwa/`）+ `tests/release/smoke.mjs` 斷言、`index.html` safe-area 與關閉鈕、`ViewportOrientationGuard`、`EquipmentUI` / `ArenaEquipmentMenu` 接線、`main.ts` 啟動屬性與觸控自動恢復守衛。
- 接著實作 **PR 3**：`TouchControlsOverlay`、`QuickDuelConfig`、`QuickDuelSetupUI`、`QuickDuelScene`、`MainMenuUI` 入口與 `ai_share/ARCHITECTURE.md` 更新。

---

## Session #6（接續同日）— 2026-12-08：PR 2 條件式 PWA、直立守衛與裝備彈窗觸控化完成

### 1. 本次執行項目
- [x] 產製不透明 `#171411` 底色 `src/platform/pwa/icon-180.png`、`icon-512.png`，並於 `vite.config.ts` 加入條件式 Web-only PWA plugin（`mode !== 'desktop' && mode !== 'test'`）。
- [x] 更新 `index.html`（`viewport-fit=cover`、`#shield-hud` 完整 inline style 移至 `<style>`、`#character-modal-close` 關閉鈕）。
- [x] 新增 `src/platform/ViewportOrientationGuard.ts` 與 `orientation-guard.css`（`z-index: 20000`、`isPortraitViewport` 純函式與單例訂閱）。
- [x] 更新 `src/ui/EquipmentUI.ts`、`src/arena/ArenaEquipmentMenu.ts`（`onCloseRequest`、`open()`/`toggle()`、`session` / `onEquipChanged` / `onVisibilityChange`、外部觸控防穿透）、`src/main.ts`（啟動屬性、直立守衛、觸控端跳過自動恢復）與 `tests/release/smoke.mjs`（Web manifest 驗證＋Desktop 零 PWA 洩漏斷言）。
- [x] 驗證全數通過：PR 1 + PR 2 Vitest 21/21（max `3.0ms`）、`lint:test` 0 errors、`typecheck:test` 0 diagnostics、`build:web` 與 `build:desktop` 雙目標成功且 PWA 隔離斷言通過。

### 2. 下一步
- 實作 **PR 3**：`TouchControlsOverlay` + `touch-controls.css`、`QuickDuelConfig` + `QuickDuelConfig.test.ts`、`QuickDuelSetupUI`、`QuickDuelScene`、`MainMenuUI` + `main.ts` 動態 `import()` 接線，以及 `ai_share/ARCHITECTURE.md` 更新。

---

## Session #7（接續同日）— 2026-12-08：PR 3 觸控 HUD 與獨立 1v1 競技場完成（Phase 1 閉環就緒）

### 1. 本次執行項目
- [x] 新增 `src/input/TouchControlsOverlay.ts` + `touch-controls.css`（`z-index: 950`、浮動搖桿＋衝刺、右區視角、動態副鍵＋取消提示、背包／暫停鈕、觸控 HUD 重排與 DEV `Alt` 鎖定虛擬第一指）。
- [x] 新增 `src/arena/QuickDuelConfig.ts` + `tests/arena/QuickDuelConfig.test.ts`（純程序化 T3 步戰裝備池，零外部武器 GLB，複用 `UNIT_PRESETS` 與 `getOrdinarySoldierHp`）。
- [x] 新增 `src/arena/QuickDuelSetupUI.ts` + `quick-duel.css`（1 頁式橫屏設定面板）與 `src/arena/QuickDuelScene.ts`（階級感知預載、`ArenaChaseRoute` 階梯追蹤、`Camera → Player → TouchCombatAdapter.tick()` 每幀順序、`ProjectileContactQuery`、`DamageRouter`、原地再戰與 `webglcontextlost` 保護）。
- [x] 更新 `src/ui/MainMenuUI.ts`、`src/main.ts`（動態 `import()`、重入防呆與載入重試恢復）與 `ai_share/ARCHITECTURE.md`。
- [x] 驗證全數通過：Phase 1 測試 23/23（max `2.8ms`）、全庫 Vitest 154 檔 961/961（max `53.1ms`）＋ Node `.test.cjs` 33/33（合計 `994 / 1,000`）、`lint:test` 0 errors、`typecheck:test` 0 diagnostics、`build:web` 與 `build:desktop` 雙目標成功。

### 2. 下一步
- 本機 `npm run dev` + Chrome DevTools（`?touch=1`）與 iOS Simulator / 實機 HTTPS（Fork GitHub Pages）進行 CUJ 1–4 手感與實機冒煙測試，確認無誤後即可依 3 個獨立功能 commit（PR 1 `9a9f3328`、PR 2 `f7a473be`、PR 3）乾淨 cherry-pick 推回上游。
