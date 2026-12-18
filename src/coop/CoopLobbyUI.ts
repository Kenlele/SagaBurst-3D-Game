/** Online (Cloudflare Workers) & LAN co-op/PvP lobby, guest waiting room and persistent link badge. */
import { DUEL_ARENA_LABELS, type DuelArenaId } from '../arena/DuelArenaCatalog'
import type { CharacterFaction } from '../world/CharacterVisuals'
import {
  buildCoopInviteUrl,
  coopSession,
  DEFAULT_COOP_PORT,
  DEFAULT_ONLINE_RELAY_URL,
  normalizeRelayUrl,
  normalizeRoomCode,
  parseCoopAddress,
  parseCoopInviteParams,
  type CoopInviteParams,
  type CoopMode,
} from './CoopLink'
import { createPvpDuelConfig, parsePvpDuelConfig, type PvpDuelConfig } from './PvpProtocol'

const RELAY_STORAGE_KEY = 'sagaburst_coop_relay_url'
const STYLE_ID = 'coop-lobby-style'

function installStyles(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = `
    .coop-panel{position:fixed;inset:0;z-index:9000;display:grid;place-items:center;background:#171411;color:#efe3cc;font:15px/1.6 system-ui;overflow:auto;padding:24px;box-sizing:border-box}
    .coop-card{width:min(600px,100%);display:flex;flex-direction:column;gap:14px;padding:28px;border:1px solid #6d5532;border-radius:12px;background:#211b14}
    .coop-card h1{margin:0;font-size:26px;letter-spacing:.06em}
    .coop-card p{margin:0}
    .coop-muted{color:#b9a888;font-size:13px}
    .coop-tabs{display:flex;gap:8px;border-bottom:1px solid #3c3020;padding-bottom:10px}
    .coop-tab{flex:1;padding:9px 12px;border-radius:6px;border:1px solid #4a3b25;background:#18130e;color:#c9b898;font:inherit;cursor:pointer}
    .coop-tab.active{border-color:#c6984d;background:#3a2c18;color:#fff2d6;font-weight:600}
    .coop-section{display:flex;flex-direction:column;gap:12px}
    .coop-label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:#cbb997}
    .coop-row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
    .coop-row input,.coop-label input,.coop-row select{flex:1;min-width:160px;padding:9px 11px;border-radius:6px;border:1px solid #6d5532;background:#15110c;color:#f3e7cf;font:inherit}
    .coop-btn{padding:9px 16px;border-radius:6px;border:1px solid #a07a3e;background:#3a2c18;color:#f6e9cf;font:inherit;cursor:pointer}
    .coop-btn.pvp{border-color:#d98a4a;background:#5a2618;color:#fff1dc;font-weight:600}
    .coop-btn.pvp:hover:not(:disabled){background:#70301e}
    .coop-btn:hover:not(:disabled){background:#4b3920}
    .coop-btn:disabled{opacity:.55;cursor:not-allowed}
    .coop-btn.secondary{background:transparent;border-color:#6d5532}
    .coop-pvp-box{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:8px;background:#1a130e;border:1px solid #9b5b34}
    .coop-room-box{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:8px;background:#15110c;border:1px solid #8a6a3a}
    .coop-room-code{font:700 28px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.18em;color:#ffd98a}
    .coop-status{padding:10px 12px;border-radius:6px;background:#15110c;border:1px solid #3c3020;white-space:pre-line}
    .coop-error{color:#f19a7c}
    .coop-warn{color:#f2c97d;font-size:13px}
    #coop-badge{position:fixed;top:8px;right:8px;z-index:9500;padding:4px 10px;border-radius:999px;background:rgba(20,16,12,.82);border:1px solid #8a6a3a;color:#f1e6d2;font:12px system-ui;pointer-events:none}
  `
  document.head.append(style)
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props)
  node.append(...children)
  return node
}

function readSavedRelayUrl(): string {
  try { return localStorage.getItem(RELAY_STORAGE_KEY) ?? '' } catch { return '' }
}

function saveRelayUrl(url: string): void {
  try {
    if (url) localStorage.setItem(RELAY_STORAGE_KEY, url)
    else localStorage.removeItem(RELAY_STORAGE_KEY)
  } catch { /* ignore storage restrictions */ }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch { /* fall through to execCommand fallback */ }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.append(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

function statusText(): string {
  const link = coopSession(), state = link.state
  if (state.status === 'connecting') return '連線中…'
  if (!link.role) return state.error ? '' : '尚未建立連線。'
  if (state.status !== 'connected') return '連線已中斷。'
  if (state.mode === 'online') {
    const roomLabel = state.roomCode ?? state.address ?? '—'
    if (link.isHost) {
      return `線上房間已建立（房號 ${roomLabel}）\n把上方房間碼或邀請連結傳給對方即可跨網加入。\n${link.peerConnected ? '✔ 對方已加入！可立刻點下方「開始 1v1 PK 決鬥」或「進入生涯模式（合作）」。' : '等待對方加入…（也可以先按「開始 1v1 PK 決鬥」進場等對方）'}`
    }
    return link.peerConnected ? `已加入線上房間 ${roomLabel}，等待主機開啟 1v1 PK 或生涯模式…` : `已連上線上房間 ${roomLabel}，等待主機回應…`
  }
  if (link.isHost) {
    const addresses = state.addresses?.length ? state.addresses.map(a => `${a}`).join('、') : '（找不到區網 IP，請在系統設定查看本機 IP）'
    return `區網房間已建立（連接埠 ${state.port}）\n請對方輸入這台電腦的 IP：${addresses}\n${link.peerConnected ? '✔ 對方已加入！可點下方「開始 1v1 PK 決鬥」或「進入生涯模式（合作）」。' : '等待對方加入…'}`
  }
  return link.peerConnected ? `已連線到主機 ${state.address}。` : `已連上 ${state.address}，等待主機回應…`
}

/** Main-menu entry: create or join an Online (Cloudflare) or LAN room for 1v1 PK or Co-op. */
export function showCoopLobby(
  onBack: () => void,
  onEnterCareer: () => void,
  onGuestJoined: () => void,
  initialInvite?: CoopInviteParams | null,
  onStartPvp?: (config: PvpDuelConfig) => void,
): () => void {
  installStyles()
  const link = coopSession()
  const isHttps = typeof window !== 'undefined' && window.location?.protocol === 'https:'
  const savedRelay = readSavedRelayUrl()
  const initialRelay = initialInvite?.relayUrl || link.state.relayUrl || savedRelay || DEFAULT_ONLINE_RELAY_URL

  let activeTab: CoopMode =
    initialInvite || link.state.mode === 'online' || isHttps || Boolean(initialRelay)
      ? 'online'
      : 'lan'

  const panel = el('section', { className: 'coop-panel', id: 'coop-lobby' })
  const card = el('div', { className: 'coop-card' })
  const status = el('p', { className: 'coop-status' })
  const error = el('p', { className: 'coop-error' })

  const onlineTabBtn = el('button', { type: 'button', className: 'coop-tab', textContent: '線上房間（Cloudflare）' })
  const lanTabBtn = el('button', { type: 'button', className: 'coop-tab', textContent: '區網直連（LAN IP）' })

  // Online controls
  const relayInput = el('input', {
    placeholder: 'https://sagaburst-coop-relay.<你的帳號>.workers.dev',
    value: initialRelay,
  })
  relayInput.setAttribute('aria-label', 'Cloudflare 中繼伺服器網址')
  const roomInput = el('input', {
    placeholder: '輸入房間碼（例：K7M2QP）或貼上邀請連結',
    value: initialInvite?.roomCode ?? (link.state.mode === 'online' && link.state.role === 'guest' && link.state.roomCode ? link.state.roomCode : ''),
  })
  roomInput.setAttribute('aria-label', '房間碼')
  const hostOnlineButton = el('button', { type: 'button', className: 'coop-btn', textContent: '建立線上房間（我當主機）' })
  const joinOnlineButton = el('button', { type: 'button', className: 'coop-btn', textContent: '加入線上房間' })

  const roomCodeText = el('div', { className: 'coop-room-code' })
  const copyCodeBtn = el('button', { type: 'button', className: 'coop-btn secondary', textContent: '複製房間碼' })
  const copyLinkBtn = el('button', { type: 'button', className: 'coop-btn secondary', textContent: '複製邀請連結' })
  const roomShareBox = el('div', { className: 'coop-room-box' },
    el('span', { className: 'coop-muted', textContent: '分享給隊友的房間碼' }),
    roomCodeText,
    el('div', { className: 'coop-row' }, copyCodeBtn, copyLinkBtn),
  )

  const onlineSection = el('div', { className: 'coop-section' },
    el('label', { className: 'coop-label' }, 'Cloudflare 中繼網址（部署 relay/cloudflare 後取得）', relayInput),
    el('div', { className: 'coop-row' }, hostOnlineButton),
    roomShareBox,
    el('div', { className: 'coop-row' }, roomInput, joinOnlineButton),
    el('p', { className: 'coop-muted', textContent: '支援 GitHub Pages（HTTPS）與不同網路跨區連線。雙方只要連到同一個 Cloudflare Worker 並使用相同房間碼即可開玩。' }),
  )

  // LAN controls
  const address = el('input', {
    placeholder: '主機 IP，例如 192.168.1.20',
    value: link.state.mode !== 'online' && link.state.address && link.state.role === 'guest' ? link.state.address : '',
  })
  address.setAttribute('aria-label', '主機 IP')
  const hostLanButton = el('button', { type: 'button', className: 'coop-btn', textContent: '建立區網房間（我當主機）' })
  const joinLanButton = el('button', { type: 'button', className: 'coop-btn', textContent: '加入' })
  const desktop = Boolean((window as unknown as { sagaburstCoop?: unknown }).sagaburstCoop)
  const lanSection = el('div', { className: 'coop-section' },
    isHttps
      ? el('p', { className: 'coop-warn', textContent: '注意：目前頁面為 HTTPS（例如 GitHub Pages），瀏覽器會封鎖非加密的區網 ws:// 連線；請改用「線上房間（Cloudflare）」或改在區網本機啟動。' })
      : el('span'),
    el('div', { className: 'coop-row' }, hostLanButton),
    el('div', { className: 'coop-row' }, address, joinLanButton),
    el('p', { className: 'coop-muted', textContent: desktop
      ? `桌面版會自動在連接埠 ${DEFAULT_COOP_PORT} 開房；第一次建立房間時，作業系統可能詢問是否允許區網連線，請選允許。`
      : `網頁版區網需要主機先在專案目錄執行 npm run coop:hub，並用 npm run dev -- --host 讓隊友開啟主機的網址。` }),
  )

  const arenaSelect = el('select')
  arenaSelect.setAttribute('aria-label', '1v1 PK 場地')
  arenaSelect.append(
    el('option', { value: 'roman-colosseum', textContent: `場地：${DUEL_ARENA_LABELS['roman-colosseum']}` }),
    el('option', { value: 'viking-valhalla', textContent: `場地：${DUEL_ARENA_LABELS['viking-valhalla']}` }),
  )
  const matchupSelect = el('select')
  matchupSelect.setAttribute('aria-label', '1v1 PK 陣營對戰')
  matchupSelect.append(
    el('option', { value: 'viking:roman', textContent: '陣營：主機(維京) vs 隊友(羅馬)' }),
    el('option', { value: 'roman:viking', textContent: '陣營：主機(羅馬) vs 隊友(維京)' }),
    el('option', { value: 'viking:viking', textContent: '陣營：維京內戰' }),
    el('option', { value: 'roman:roman', textContent: '陣營：羅馬內戰' }),
  )
  const pvpButton = el('button', { type: 'button', className: 'coop-btn pvp', textContent: '⚔️ 開始 1v1 PK 決鬥' })
  const pvpBox = el('div', { className: 'coop-pvp-box' },
    el('strong', { textContent: '⚔️ 1v1 線上 PK 決鬥（玩家互砍分勝負）' }),
    el('div', { className: 'coop-row' }, arenaSelect, matchupSelect),
    el('div', { className: 'coop-row' }, pvpButton),
  )

  const careerButton = el('button', { type: 'button', className: 'coop-btn', textContent: '進入生涯模式（雙人合作）' })
  const leaveButton = el('button', { type: 'button', className: 'coop-btn secondary', textContent: '中斷連線' })
  const backButton = el('button', { type: 'button', className: 'coop-btn secondary', textContent: '返回主選單' })

  card.append(
    el('h1', { textContent: '線上對戰 / 合作' }),
    el('p', { className: 'coop-muted', textContent: '建立房間後可選擇「⚔️ 1v1 PK 決鬥」（兩人直接進競技場實時對決，支援舉盾格擋、換裝、弓箭、連戰計分），或「進入生涯模式」雙人合作逛城鎮、打戰場、2v1 競技場與賽馬。' }),
    el('div', { className: 'coop-tabs' }, onlineTabBtn, lanTabBtn),
    onlineSection,
    lanSection,
    status,
    error,
    pvpBox,
    el('div', { className: 'coop-row' }, careerButton, leaveButton, backButton),
  )
  panel.append(card)
  document.body.append(panel)

  const setError = (message: string): void => {
    error.textContent = message
    error.hidden = !message
  }

  const render = (): void => {
    onlineTabBtn.classList.toggle('active', activeTab === 'online')
    lanTabBtn.classList.toggle('active', activeTab === 'lan')
    onlineSection.hidden = activeTab !== 'online'
    lanSection.hidden = activeTab !== 'lan'

    const isOnlineHosting = link.state.mode === 'online' && link.isHost && Boolean(link.state.roomCode)
    roomShareBox.hidden = !isOnlineHosting
    if (isOnlineHosting) roomCodeText.textContent = link.state.roomCode ?? ''

    status.textContent = statusText()
    status.hidden = !status.textContent
    error.textContent = link.state.error ?? ''
    error.hidden = !link.state.error || link.connected
    const busy = link.state.status === 'connecting'
    hostOnlineButton.disabled = joinOnlineButton.disabled = hostLanButton.disabled = joinLanButton.disabled = busy
    const hostReady = link.isHost && link.connected
    pvpBox.hidden = !(hostReady && onStartPvp)
    careerButton.hidden = !hostReady
    leaveButton.hidden = !link.role
    if (link.isGuest && link.connected) { dispose(); onGuestJoined() }
  }

  onlineTabBtn.onclick = () => { activeTab = 'online'; setError(''); render() }
  lanTabBtn.onclick = () => { activeTab = 'lan'; setError(''); render() }

  const resolveRelayInput = (): string | null => {
    const normalized = normalizeRelayUrl(relayInput.value)
    if (!normalized) {
      setError('請先填入有效的 Cloudflare 中繼網址（例如 https://sagaburst-coop-relay.<帳號>.workers.dev）')
      return null
    }
    relayInput.value = normalized
    saveRelayUrl(normalized)
    return normalized
  }

  hostOnlineButton.onclick = () => {
    const relay = resolveRelayInput()
    if (!relay) return
    void link.hostOnline(relay)
  }

  const joinOnline = (): void => {
    const rawRoom = roomInput.value.trim()
    if (/[?&]coopRoom=/i.test(rawRoom) || /^https?:\/\//i.test(rawRoom)) {
      try {
        const parsed = parseCoopInviteParams(new URL(rawRoom).searchParams)
        if (parsed) {
          roomInput.value = parsed.roomCode
          if (parsed.relayUrl) {
            relayInput.value = parsed.relayUrl
            saveRelayUrl(parsed.relayUrl)
          }
        }
      } catch { /* fall through */ }
    }
    const relay = resolveRelayInput()
    if (!relay) return
    const code = normalizeRoomCode(roomInput.value)
    if (!code) {
      setError('房間碼格式不正確，請輸入 4～12 碼英數字或貼上完整邀請連結。')
      return
    }
    roomInput.value = code
    void link.joinOnline(relay, code)
  }
  joinOnlineButton.onclick = joinOnline
  roomInput.onkeydown = event => { if (event.key === 'Enter') joinOnline() }

  const flashCopied = (button: HTMLButtonElement, label: string): void => {
    button.textContent = '已複製！'
    setTimeout(() => { button.textContent = label }, 1600)
  }

  copyCodeBtn.onclick = () => {
    const code = link.state.roomCode
    if (!code) return
    void copyText(code).then(ok => { if (ok) flashCopied(copyCodeBtn, '複製房間碼') })
  }

  copyLinkBtn.onclick = () => {
    const code = link.state.roomCode
    if (!code) return
    const inviteUrl = buildCoopInviteUrl(window.location.href, code, link.state.relayUrl)
    void copyText(inviteUrl).then(ok => { if (ok) flashCopied(copyLinkBtn, '複製邀請連結') })
  }

  hostLanButton.onclick = () => { void link.host(DEFAULT_COOP_PORT) }
  const joinLan = (): void => {
    const target = parseCoopAddress(address.value)
    if (!target) { setError('主機位址格式不正確，請輸入主機的 IP，例如 192.168.1.20'); return }
    void link.join(target.host, target.port)
  }
  joinLanButton.onclick = joinLan
  address.onkeydown = event => { if (event.key === 'Enter') joinLan() }

  leaveButton.onclick = () => { void link.leave() }
  pvpButton.onclick = () => {
    if (!onStartPvp) return
    const arenaId = (arenaSelect.value === 'viking-valhalla' ? 'viking-valhalla' : 'roman-colosseum') as DuelArenaId
    const [hostRaw, guestRaw] = matchupSelect.value.split(':')
    const hostFaction: CharacterFaction = hostRaw === 'roman' ? 'roman' : 'viking'
    const guestFaction: CharacterFaction = guestRaw === 'roman' ? 'roman' : 'viking'
    dispose()
    onStartPvp(createPvpDuelConfig(arenaId, hostFaction, guestFaction))
  }
  careerButton.onclick = () => { dispose(); onEnterCareer() }
  backButton.onclick = () => { dispose(); onBack() }

  const offChange = link.onChange(render)
  let disposed = false
  function dispose(): void {
    if (disposed) return
    disposed = true
    offChange()
    panel.remove()
  }
  render()
  return dispose
}

/** Guest between missions: waits for host's Career launch or 1v1 PvP Duel start. */
export function showCoopGuestWaiting(
  onLeave: () => void,
  onStartPvp?: (config: PvpDuelConfig) => void,
): () => void {
  installStyles()
  const link = coopSession()
  const panel = el('section', { className: 'coop-panel', id: 'coop-guest-waiting' })
  const status = el('p', { className: 'coop-status' })
  const leave = el('button', { type: 'button', className: 'coop-btn secondary', textContent: '離開房間' })
  panel.append(el('div', { className: 'coop-card' },
    el('h1', { textContent: '等待主機開戰' }),
    el('p', { className: 'coop-muted', textContent: '主機按下「⚔️ 開始 1v1 PK 決鬥」或「進入生涯模式」後，你會自動進入競技場或城鎮。' }),
    status, el('div', { className: 'coop-row' }, leave)))
  document.body.append(panel)
  let disposed = false
  const render = (): void => {
    status.textContent = link.connected ? statusText() : '與主機的連線已中斷；可離開房間後重新加入。'
  }
  const offChange = link.onChange(render)
  const offPvp = link.on('pvp_start', message => {
    if (disposed || !onStartPvp) return
    const config = parsePvpDuelConfig(message.config)
    if (!config) return
    dispose()
    onStartPvp(config)
  })
  function dispose(): void {
    if (disposed) return
    disposed = true
    offChange()
    offPvp()
    panel.remove()
  }
  render()
  if (link.connected) link.send({ t: 'hello' })
  leave.onclick = () => { dispose(); void link.leave().then(onLeave) }
  return dispose
}

/** Small persistent indicator of the co-op link in every scene. */
export function mountCoopBadge(): void {
  installStyles()
  const link = coopSession()
  const render = (): void => {
    let badge = document.getElementById('coop-badge')
    if (!link.role) { badge?.remove(); return }
    if (!badge) { badge = el('div', { id: 'coop-badge' }); document.body.append(badge) }
    const who = link.isHost ? '主機' : '隊友'
    const roomTag = link.state.mode === 'online' && link.state.roomCode ? ` [${link.state.roomCode}]` : ''
    badge.textContent = !link.connected
      ? `CO-OP ${who}${roomTag} · 連線中斷`
      : `CO-OP ${who}${roomTag} · ${link.peerConnected ? '對方已連線' : '等待對方'}`
  }
  link.onChange(render)
  render()
}

/** A short notice over any scene (co-op awards and results). */
export function showCoopToast(text: string, seconds = 8): void {
  installStyles()
  const toast = el('div', { className: 'coop-toast', textContent: text })
  toast.style.cssText = 'position:fixed;top:48px;left:50%;transform:translateX(-50%);z-index:9600;padding:10px 18px;border-radius:8px;background:rgba(20,16,12,.9);border:1px solid #a07a3e;color:#f6e9cf;font:15px system-ui;pointer-events:none;max-width:min(90vw,640px);text-align:center'
  document.body.append(toast)
  setTimeout(() => toast.remove(), seconds * 1000)
}
