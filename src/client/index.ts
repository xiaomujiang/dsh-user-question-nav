/**
 * Client half of dsh-user-question-nav.
 *
 * 在对话区右缘注入一条「问题轨道」：
 *   - 上下双箭头 + 中间一列刻度线，一条横线 = 一个用户问题
 *   - 鼠标停在刻度线上 OPEN_DELAY 毫秒 → 从右缘滑出「全部问题」目录抽屉
 *   - 点刻度 / 点目录里的行 / 点箭头 → 平滑滚动把该问题居中
 *
 * 交互契约（与设计原型 rail-live-proto.html 一致）：
 *   1. 只有中间那列刻度线是目录的触发区，且需要停留满 OPEN_DELAY；
 *      快速扫过不触发。停留期间轨道下方有一根进度线提示计时。
 *   2. 上下箭头任何时候都能点 —— 它们不触发目录，抽屉开着也点得到
 *      （轨道 z-index 高于抽屉，抽屉右侧留 52px 给它）。
 *   3. 到达第一个 / 最后一个问题时，对应的箭头 disabled。
 *
 * 挂载策略沿用旧版（参考 dsh-better-sidebar）：
 *   - 先把 DOM 挂到 document.body，不等待对话区出现
 *   - MutationObserver + 轮询兜底找到滚动容器，找到后校准位置
 *   - 会话切换时旧滚动容器 isConnected=false → 回退 → 轮询等新的
 */

// ── 常量 ────────────────────────────────────────────────────────────────────

const ROOT_ATTR = 'data-user-question-nav'
const STYLE_ID = 'dsh-user-question-nav-css'

/** 轨道距对话区右边缘的距离 */
const NAV_GAP = 12
/** 鼠标停在刻度线上多久才展开目录（毫秒） */
const OPEN_DELAY = 1000
/** 离开轨道 / 目录多久才收起（毫秒） */
const CLOSE_DELAY = 220
/** 刻度中心距的上限 / 下限（问题太多时压缩，但不小于下限） */
const PITCH_MAX = 13
const PITCH_MIN = 4
/** 胶囊里除刻度区之外的固定高度：padding 5×2 + 箭头 22×2 + gap 3×2 + 刻度区 padding 3×2 */
const RAIL_CHROME = 66
/** 轨道总高上限：对话区高度的这个比例，且不超过这么多像素 */
const RAIL_MAX_FRAC = 0.62
const RAIL_MAX_PX = 560
/** 抽屉尺寸 */
const DRAWER_W = 348
const DRAWER_PAD_RIGHT = 52
const DRAWER_TOP_FRAC = 0.08
const DRAWER_H_FRAC = 0.84

const CHEVRON_UP =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
  '<path d="M4 7L8 3L12 7M4 13L8 9L12 13" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round"/></svg>'

const CHEVRON_DOWN =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
  '<path d="M4 3L8 7L12 3M4 9L8 13L12 9" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round"/></svg>'

// ── 样式 ────────────────────────────────────────────────────────────────────
// 颜色全部走 DSH 的 --dsw-alias-* 令牌，浅色 / 深色主题自动跟随。

const CSS = `
[${ROOT_ATTR}] {
  position: fixed;
  inset: 0;
  z-index: 8;
  pointer-events: none;
}
/* 只在挂到对话滚动容器后才显示；切到插件等全局面板时不能留下旧轨道 */
[${ROOT_ATTR}]:not([data-attached]) {
  display: none;
}
[${ROOT_ATTR}] .uq-rail {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  transform: translateY(-50%);
  pointer-events: auto;
  z-index: 2;
}
[${ROOT_ATTR}] .uq-capsule {
  width: 30px;
  padding: 5px 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  background: var(--dsw-alias-button-floating-fill, #fff);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 999px;
  box-shadow: var(--dsw-shadow-lv2);
}
[${ROOT_ATTR}] .uq-arrow {
  width: 22px;
  height: 22px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition: background 0.13s, color 0.13s, opacity 0.13s;
}
[${ROOT_ATTR}] .uq-arrow:hover:not([data-dim]) {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
/* 到边界只变灰，不禁用：按钮点不动会让人以为坏了（见 雷区.md #6） */
[${ROOT_ATTR}] .uq-arrow[data-dim] {
  opacity: 0.3;
}
[${ROOT_ATTR}] .uq-arrow svg { display: block; }
[${ROOT_ATTR}] .uq-toast {
  position: absolute;
  right: calc(100% + 10px);
  top: 50%;
  transform: translateY(-50%);
  white-space: nowrap;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.3;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-button-floating-fill, #fff);
  border: 1px solid var(--dsw-alias-border-l2);
  box-shadow: var(--dsw-shadow-lv2);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s;
  z-index: 3;
}
[${ROOT_ATTR}] .uq-toast[data-show] { opacity: 1; }
[${ROOT_ATTR}] .uq-ticks {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 3px 0;
}
[${ROOT_ATTR}] .uq-tick {
  width: 22px;
  display: grid;
  place-items: center;
  cursor: pointer;
  color: var(--dsw-alias-label-secondary);
}
[${ROOT_ATTR}] .uq-tick > i {
  display: block;
  width: 12px;
  height: 2px;
  border-radius: 1px;
  background: currentColor;
  opacity: 0.42;
  transition: width 0.14s, height 0.14s, opacity 0.14s;
}
[${ROOT_ATTR}] .uq-tick[data-cur] { color: var(--dsw-alias-state-business-primary); }
[${ROOT_ATTR}] .uq-tick[data-cur] > i { width: 18px; height: 3px; opacity: 1; }
[${ROOT_ATTR}] .uq-tick[data-hot] { color: var(--dsw-alias-label-primary); }
[${ROOT_ATTR}] .uq-tick[data-hot] > i { width: 22px; height: 3px; opacity: 1; }

/* 停留计时进度线：1 秒等待如果没有任何反馈，会被当成"没反应" */
[${ROOT_ATTR}] .uq-bar {
  position: absolute;
  left: 50%;
  bottom: -9px;
  width: 22px;
  height: 2px;
  border-radius: 1px;
  background: var(--dsw-alias-state-business-primary);
  opacity: 0;
  transform: translateX(-50%) scaleX(0);
  transform-origin: left center;
  pointer-events: none;
  transition: opacity 0.12s;
}

[${ROOT_ATTR}] .uq-drawer {
  position: absolute;
  right: 0;
  width: ${DRAWER_W}px;
  display: flex;
  flex-direction: column;
  padding: 10px ${DRAWER_PAD_RIGHT}px 10px 10px;
  background: var(--dsw-alias-button-floating-fill, #fff);
  border: 1px solid var(--dsw-alias-border-l2);
  border-right: 0;
  border-radius: 16px 0 0 16px;
  box-shadow: var(--dsw-shadow-lv3, var(--dsw-shadow-lv2));
  overflow: hidden;
  pointer-events: none;
  z-index: 1;
  transform: translateX(102%);
  transition: transform 0.22s ease;
}
[${ROOT_ATTR}] .uq-drawer[data-open] {
  transform: none;
  pointer-events: auto;
}
[${ROOT_ATTR}] .uq-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 3px 9px 7px;
  font-size: 10.5px;
  letter-spacing: 0.03em;
  color: var(--dsw-alias-label-dimmed);
}
[${ROOT_ATTR}] .uq-hd b {
  color: var(--dsw-alias-label-secondary);
  font-weight: 600;
}
[${ROOT_ATTR}] .uq-search {
  height: 30px;
  width: 100%;
  margin: 2px 0 8px;
  padding: 0 10px;
  border: 0;
  border-radius: 8px;
  outline: none;
  font-family: inherit;
  font-size: 12px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-interactive-bg-hover);
}
[${ROOT_ATTR}] .uq-search::placeholder { color: var(--dsw-alias-label-dimmed); }
[${ROOT_ATTR}] .uq-list {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  scrollbar-width: thin;
}
[${ROOT_ATTR}] .uq-list::-webkit-scrollbar { width: 6px; }
[${ROOT_ATTR}] .uq-list::-webkit-scrollbar-thumb {
  background: var(--dsw-alias-scrollbar-bg-l2, rgba(44, 58, 115, 0.2));
  border-radius: 3px;
}
[${ROOT_ATTR}] .uq-inner {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
[${ROOT_ATTR}] .uq-row {
  flex: 0 0 auto;
  height: 32px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 0 8px;
  border-left: 2px solid transparent;
  border-radius: 7px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
  transition: background 0.12s;
}
[${ROOT_ATTR}] .uq-row > em {
  flex: 0 0 auto;
  width: 16px;
  text-align: right;
  font-style: normal;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--dsw-alias-label-dimmed);
}
[${ROOT_ATTR}] .uq-row > span {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 12px;
  line-height: 1.45;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
[${ROOT_ATTR}] .uq-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
[${ROOT_ATTR}] .uq-row[data-cur] > em {
  color: var(--dsw-alias-state-business-primary);
}
[${ROOT_ATTR}] .uq-row[data-hot] {
  background: var(--dsw-alias-interactive-bg-hover);
  border-left-color: var(--dsw-alias-state-business-primary);
  color: var(--dsw-alias-label-primary);
}
[${ROOT_ATTR}] .uq-row[data-hot] > em {
  color: var(--dsw-alias-state-business-primary);
}
@media (prefers-reduced-motion: reduce) {
  [${ROOT_ATTR}] .uq-drawer,
  [${ROOT_ATTR}] .uq-tick > i,
  [${ROOT_ATTR}] .uq-arrow,
  [${ROOT_ATTR}] .uq-row,
  [${ROOT_ATTR}] .uq-bar { transition: none; }
}
`

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  document.head.appendChild(style)
}

// ── DOM 结构 ────────────────────────────────────────────────────────────────

const TEMPLATE = `
  <div class="uq-drawer" data-uq-drawer>
    <div class="uq-hd"><span>全部问题 · <b data-uq-count>共 0 条</b></span><span>点击跳转</span></div>
    <input class="uq-search" data-uq-search type="text" placeholder="搜索问题…" />
    <div class="uq-list" data-uq-list><div class="uq-inner" data-uq-rows></div></div>
  </div>
  <div class="uq-rail" data-uq-rail>
    <div class="uq-toast" data-uq-toast></div>
    <div class="uq-bar" data-uq-bar></div>
    <div class="uq-capsule">
      <button class="uq-arrow" data-uq-step="-1" type="button"
        aria-label="上一个用户问题">${CHEVRON_UP}</button>
      <div class="uq-ticks" data-uq-ticks></div>
      <button class="uq-arrow" data-uq-step="1" type="button"
        aria-label="下一个用户问题">${CHEVRON_DOWN}</button>
    </div>
  </div>
`

// ── 查找对话区 ──────────────────────────────────────────────────────────────

function findScrollport(): HTMLElement | null {
  const flow = document.querySelector<HTMLElement>('[data-chat-flow]')
  if (flow && flow.isConnected) {
    const scrollDiv = flow.parentElement
    if (scrollDiv) return scrollDiv.closest('[data-conversation-scroll]') ?? scrollDiv
  }
  const ports = document.querySelectorAll<HTMLElement>('[data-conversation-scroll]')
  for (const port of ports) if (port.isConnected) return port
  return null
}

// ── 小工具 ──────────────────────────────────────────────────────────────────

function questionText(el: HTMLElement): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function pad(n: number): string {
  return String(n + 1).padStart(2, '0')
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}

function messageTop(msg: HTMLElement, scrollport: HTMLElement): number {
  return msg.getBoundingClientRect().top - scrollport.getBoundingClientRect().top + scrollport.scrollTop
}

function messageCenter(msg: HTMLElement, scrollport: HTMLElement): number {
  return messageTop(msg, scrollport) + msg.getBoundingClientRect().height / 2
}

interface QuestionItem {
  el: HTMLElement
  text: string
  tick: HTMLDivElement
  row: HTMLDivElement
}

// ── 插件入口 ────────────────────────────────────────────────────────────────

export const inject: string[] = []

export function apply(ctx: { effect: (cb: () => () => void) => void }): void {
  ensureStyle()

  // ── 建 DOM，立即挂到 body（不等对话区出现） ──────────────────────────────
  const root = document.createElement('div')
  root.setAttribute(ROOT_ATTR, '')
  root.innerHTML = TEMPLATE
  document.body.appendChild(root)

  function need<T extends Element>(sel: string): T {
    const el = root.querySelector<T>(sel)
    if (!el) throw new Error(`[user-question-nav] 模板缺少元素 ${sel}`)
    return el
  }

  const railEl = need<HTMLDivElement>('[data-uq-rail]')
  const drawerEl = need<HTMLDivElement>('[data-uq-drawer]')
  const ticksEl = need<HTMLDivElement>('[data-uq-ticks]')
  const rowsEl = need<HTMLDivElement>('[data-uq-rows]')
  const listEl = need<HTMLDivElement>('[data-uq-list]')
  const barEl = need<HTMLDivElement>('[data-uq-bar]')
  const toastEl = need<HTMLDivElement>('[data-uq-toast]')
  const countEl = need<HTMLElement>('[data-uq-count]')
  const searchEl = need<HTMLInputElement>('[data-uq-search]')
  const upBtn = need<HTMLButtonElement>('[data-uq-step="-1"]')
  const downBtn = need<HTMLButtonElement>('[data-uq-step="1"]')

  // ── 状态 ──────────────────────────────────────────────────────────────────
  let items: QuestionItem[] = []
  let signature = ''
  let current = 0
  let hot = -1
  let openTimer: ReturnType<typeof setTimeout> | null = null
  let closeTimer: ReturnType<typeof setTimeout> | null = null
  let syncTimer: ReturnType<typeof setTimeout> | null = null
  let lastSyncAt = 0

  // ── 抽屉开合（带悬停停留判定） ────────────────────────────────────────────
  const isOpen = (): boolean => drawerEl.hasAttribute('data-open')

  /** 停留计时进度线 */
  function armBar(run: boolean): void {
    if (run) {
      barEl.style.transition = 'none'
      barEl.style.transform = 'translateX(-50%) scaleX(0)'
      barEl.style.opacity = '1'
      void barEl.offsetWidth // 强制回流，让下一次过渡从 0 开始
      barEl.style.transition = `transform ${OPEN_DELAY}ms linear`
      barEl.style.transform = 'translateX(-50%) scaleX(1)'
    } else {
      barEl.style.transition = 'opacity 0.12s'
      barEl.style.opacity = '0'
      barEl.style.transform = 'translateX(-50%) scaleX(0)'
    }
  }

  function openDrawer(): void {
    clearTimers()
    armBar(false)
    drawerEl.setAttribute('data-open', '')
  }

  function scheduleOpen(): void {
    if (isOpen()) {
      if (closeTimer !== null) { clearTimeout(closeTimer); closeTimer = null }
      return
    }
    if (openTimer !== null) clearTimeout(openTimer)
    armBar(true)
    openTimer = setTimeout(openDrawer, OPEN_DELAY)
  }

  function cancelOpen(): void {
    if (openTimer !== null) { clearTimeout(openTimer); openTimer = null }
    armBar(false)
  }

  function closeDrawer(): void {
    if (openTimer !== null) { clearTimeout(openTimer); openTimer = null }
    armBar(false)
    drawerEl.removeAttribute('data-open')
    setHot(-1)
  }

  function scheduleClose(): void {
    cancelOpen()
    if (closeTimer !== null) clearTimeout(closeTimer)
    closeTimer = setTimeout(closeDrawer, CLOSE_DELAY)
  }

  function clearTimers(): void {
    if (openTimer !== null) { clearTimeout(openTimer); openTimer = null }
    if (closeTimer !== null) { clearTimeout(closeTimer); closeTimer = null }
    if (toastTimer !== null) { clearTimeout(toastTimer); toastTimer = null }
  }

  // ── 高亮 ──────────────────────────────────────────────────────────────────
  function setHot(index: number): void {
    if (hot === index) return
    hot = index
    for (let i = 0; i < items.length; i++) {
      const on = i === index
      items[i].tick.toggleAttribute('data-hot', on)
      items[i].row.toggleAttribute('data-hot', on)
    }
    if (index >= 0 && isOpen()) revealRow(index)
  }

  function setCurrent(index: number): void {
    current = index
    for (let i = 0; i < items.length; i++) {
      const on = i === index
      items[i].tick.toggleAttribute('data-cur', on)
      items[i].row.toggleAttribute('data-cur', on)
    }
    upBtn.toggleAttribute('data-dim', items.length === 0 || index <= 0)
    downBtn.toggleAttribute('data-dim', items.length === 0 || index >= items.length - 1)
    upBtn.setAttribute('aria-disabled', String(items.length === 0 || index <= 0))
    downBtn.setAttribute('aria-disabled', String(items.length === 0 || index >= items.length - 1))
  }

  /** 边界提示：按钮仍然可点，只是告诉你到头了 */
  let toastTimer: ReturnType<typeof setTimeout> | null = null

  function showToast(message: string): void {
    toastEl.textContent = message
    toastEl.setAttribute('data-show', '')
    if (toastTimer !== null) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastEl.removeAttribute('data-show')
      toastTimer = null
    }, 1500)
  }

  /** 让某一行在目录里可见（滚轮不打断用户操作，只在看不见时才动） */
  function revealRow(index: number): void {
    const row = items[index]?.row
    if (!row || row.style.display === 'none') return
    const top = row.offsetTop
    const bottom = top + row.offsetHeight
    if (top < listEl.scrollTop || bottom > listEl.scrollTop + listEl.clientHeight) {
      listEl.scrollTo({
        top: Math.max(0, top - (listEl.clientHeight - row.offsetHeight) / 2),
        behavior: scrollBehavior(),
      })
    }
  }

  // ── 导航 ──────────────────────────────────────────────────────────────────
  let scrollport: HTMLElement | null = null

  function jump(index: number): void {
    const sp = scrollport
    const item = items[index]
    if (!sp || !item) return
    const top = messageCenter(item.el, sp) - sp.clientHeight / 2
    sp.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() })
    setCurrent(index)
  }

  function step(direction: number): void {
    if (items.length === 0) return
    const base = Math.max(0, Math.min(items.length - 1, current))
    const target = base + direction
    if (target < 0) { showToast('已经是第一个问题'); return }
    if (target > items.length - 1) { showToast('已经是最后一个问题'); return }
    jump(target)
  }

  upBtn.addEventListener('click', () => step(-1))
  downBtn.addEventListener('click', () => step(1))

  /**
   * "当前正在读哪条问题的回答"。
   *
   * 规则（按优先级）：
   *   1. 已经滚到底：最后一条就是当前。
   *   2. 否则找「最后一个已经滚到视口上方的消息」（它的 top ≤ 视口 top）。
   *      你是从它开始往下读它的回答的。
   *   3. 一条都没滚过去 = 还在顶部：第一条可见的消息。
   */
  function updateCurrent(): void {
    const sp = scrollport
    if (!sp || items.length === 0) return

    const atBottom = sp.scrollTop + sp.clientHeight >= sp.scrollHeight - 2
    if (atBottom) {
      setCurrent(items.length - 1)
      return
    }

    const spTop = sp.getBoundingClientRect().top
    let found = 0
    let foundAny = false

    // 最后一个滚到视口上方的消息（二分）
    let lo = 0
    let hi = items.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (items[mid].el.getBoundingClientRect().top <= spTop) {
        found = mid
        foundAny = true
        lo = mid + 1
      } else {
        hi = mid - 1
      }
    }

    if (!foundAny) {
      // 还在顶部：找第一条仍然在视口内的消息
      for (let i = 0; i < items.length; i++) {
        if (items[i].el.getBoundingClientRect().top < spTop + sp.clientHeight) {
          found = i
          break
        }
      }
    }

    setCurrent(found)
  }

  // ── 构建刻度与目录行 ──────────────────────────────────────────────────────
  function build(messages: HTMLElement[]): void {
    const next: QuestionItem[] = messages.map((el, i) => {
      const text = questionText(el)

      const tick = document.createElement('div')
      tick.className = 'uq-tick'
      tick.setAttribute('role', 'button')
      tick.setAttribute('tabindex', '0')
      tick.setAttribute('aria-label', `第 ${i + 1} 个用户问题`)
      tick.title = text
      tick.innerHTML = '<i></i>'
      tick.addEventListener('mouseenter', () => setHot(i))
      tick.addEventListener('click', () => jump(i))
      tick.addEventListener('keydown', (ev) => {
        if ((ev as KeyboardEvent).key === 'Enter' || (ev as KeyboardEvent).key === ' ') {
          ev.preventDefault()
          jump(i)
        }
      })

      const row = document.createElement('div')
      row.className = 'uq-row'
      row.setAttribute('role', 'button')
      row.setAttribute('tabindex', '0')
      const num = document.createElement('em')
      num.textContent = pad(i)
      const label = document.createElement('span')
      label.textContent = text // textContent：问题原文不参与 HTML 解析
      row.append(num, label)
      row.addEventListener('mouseenter', () => setHot(i))
      row.addEventListener('click', () => jump(i))
      row.addEventListener('keydown', (ev) => {
        if ((ev as KeyboardEvent).key === 'Enter' || (ev as KeyboardEvent).key === ' ') {
          ev.preventDefault()
          jump(i)
        }
      })

      return { el, text, tick, row }
    })

    items = next
    hot = -1

    const frag = document.createDocumentFragment()
    for (const it of next) frag.appendChild(it.tick)
    ticksEl.replaceChildren(frag)

    const rowFrag = document.createDocumentFragment()
    for (const it of next) rowFrag.appendChild(it.row)
    rowsEl.replaceChildren(rowFrag)

    listEl.scrollTop = 0
    searchEl.value = ''
    countEl.textContent = `共 ${next.length} 条`
  }

  /** 刻度太密会把胶囊拉长，按可用高度压缩中心距 */
  function layoutTicks(): void {
    const sp = scrollport
    if (!sp || items.length === 0) return
    const budget = Math.max(
      40,
      Math.min(sp.clientHeight * RAIL_MAX_FRAC, RAIL_MAX_PX) - RAIL_CHROME,
    )
    const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, budget / items.length))
    for (const it of items) it.tick.style.height = `${pitch}px`
  }

  /** 位置：轨道贴对话区右缘内侧，抽屉贴对话区右缘 */
  let lastRect = { top: NaN, right: NaN, height: NaN }

  function layout(): void {
    const sp = scrollport
    if (!sp) return
    const rect = sp.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) {
      root.removeAttribute('data-attached')
      return
    }
    root.setAttribute('data-attached', '')
    lastRect = { top: rect.top, right: rect.right, height: rect.height }
    const rightGap = Math.max(0, window.innerWidth - rect.right)
    railEl.style.right = `${rightGap + NAV_GAP}px`
    railEl.style.top = `${rect.top + rect.height / 2}px`
    drawerEl.style.right = `${rightGap}px`
    drawerEl.style.top = `${rect.top + rect.height * DRAWER_TOP_FRAC}px`
    drawerEl.style.height = `${rect.height * DRAWER_H_FRAC}px`
    layoutTicks()
  }

  /**
   * 对话区可能在不改变自身尺寸的情况下整体位移（上方出现横幅、面板折叠等），
   * 这种情况 ResizeObserver 不会触发，所以每次同步时顺手比一下位置，漂了就重排。
   */
  function layoutIfMoved(): void {
    const sp = scrollport
    if (!sp) return
    const rect = sp.getBoundingClientRect()
    if (
      Math.abs(rect.top - lastRect.top) > 0.5 ||
      Math.abs(rect.right - lastRect.right) > 0.5 ||
      Math.abs(rect.height - lastRect.height) > 0.5
    ) {
      layout()
    }
  }

  // ── 同步：消息变了就重建，然后刷新当前位置 ────────────────────────────────
  function messages(): HTMLElement[] {
    const sp = scrollport
    if (!sp) return []
    return Array.from(sp.querySelectorAll<HTMLElement>('[data-chat-flow-kind="user"]'))
  }

  function signatureOf(list: HTMLElement[]): string {
    if (list.length === 0) return '0'
    const last = questionText(list[list.length - 1])
    // 用户消息发出去就不再变，所以「条数 + 最后一条的指纹」足够判断要不要重建
    return `${list.length}|${last.length}|${last.slice(0, 24)}`
  }

  function sync(): void {
    const sp = scrollport
    if (!sp) return
    const list = messages()
    const sig = signatureOf(list)
    if (sig !== signature) {
      signature = sig
      build(list)
      layout()
    }
    layoutIfMoved()
    updateCurrent()
  }

  /**
   * 把一帧内的多次滚动 / DOM 变更合并成一次同步。
   *
   * 这里用定时器而不是 requestAnimationFrame：后台标签页、被节流的渲染帧
   * 都可能让 rAF 长时间不回调，同步就卡死了。最小间隔 16ms 的效果与按帧
   * 合并等价，但一定跑得到。
   */
  const SYNC_MIN_INTERVAL = 16

  function queueSync(): void {
    if (syncTimer !== null) return
    const wait = Math.max(0, SYNC_MIN_INTERVAL - (performance.now() - lastSyncAt))
    syncTimer = setTimeout(() => {
      syncTimer = null
      lastSyncAt = performance.now()
      sync()
    }, wait)
  }

  // ── 悬停 / 点击事件接线 ───────────────────────────────────────────────────
  // 触发区只有刻度这一块；箭头不在里面，所以碰箭头不会主动展开目录。
  ticksEl.addEventListener('mouseenter', scheduleOpen)
  ticksEl.addEventListener('mouseleave', () => {
    cancelOpen()
    scheduleClose()
  })
  // 抽屉开着时，鼠标只要还在轨道里（含移到箭头上）就别收，方便连着点箭头
  railEl.addEventListener('mousemove', () => {
    if (isOpen() && closeTimer !== null) { clearTimeout(closeTimer); closeTimer = null }
  })
  railEl.addEventListener('mouseleave', () => {
    cancelOpen()
    scheduleClose()
  })
  // 悬停桥：从刻度移进目录时不能闪退
  drawerEl.addEventListener('mouseenter', () => {
    if (closeTimer !== null) { clearTimeout(closeTimer); closeTimer = null }
  })
  drawerEl.addEventListener('mouseleave', scheduleClose)

  searchEl.addEventListener('input', () => {
    const query = searchEl.value.trim().toLowerCase()
    let shown = 0
    for (const it of items) {
      const hit = query === '' || it.text.toLowerCase().includes(query)
      it.row.style.display = hit ? '' : 'none'
      if (hit) shown++
    }
    countEl.textContent = query === '' ? `共 ${items.length} 条` : `筛出 ${shown} 条`
  })

  // ── 滚动容器挂载 / 卸载 ───────────────────────────────────────────────────
  let onScroll: (() => void) | null = null
  let onResize: (() => void) | null = null
  let resizeObserver: ResizeObserver | null = null
  let flowObserver: MutationObserver | null = null
  let observedFlow: HTMLElement | null = null
  let driftTimer: ReturnType<typeof setInterval> | null = null

  function attach(sp: HTMLElement): void {
    if (scrollport === sp) return
    detach()

    scrollport = sp
    signature = ''
    root.setAttribute('data-attached', '')
    layout()

    onScroll = () => queueSync()
    sp.addEventListener('scroll', onScroll, { passive: true })

    onResize = () => layout()
    window.addEventListener('resize', onResize)
    resizeObserver = new ResizeObserver(() => layout())
    resizeObserver.observe(sp)

    // 对话区可能在自身尺寸不变的前提下整体位移，低频兜底比一次 Rect 都不用贵
    driftTimer = setInterval(() => layoutIfMoved(), 1000)

    watchFlow()
    sync()
  }

  /** 消息增删（含流式输出）时重建。childList 足够，文本变化由 scroll 兜底 */
  function watchFlow(): void {
    const flow = document.querySelector<HTMLElement>('[data-chat-flow]')
    if (flow === observedFlow) return
    flowObserver?.disconnect()
    observedFlow = flow
    if (!flow) return
    flowObserver = new MutationObserver(() => queueSync())
    flowObserver.observe(flow, { childList: true, subtree: true })
  }

  function detach(): void {
    if (scrollport) {
      if (onScroll) scrollport.removeEventListener('scroll', onScroll)
      if (resizeObserver) resizeObserver.disconnect()
    }
    if (onResize) window.removeEventListener('resize', onResize)
    if (syncTimer !== null) { clearTimeout(syncTimer); syncTimer = null }
    if (driftTimer !== null) { clearInterval(driftTimer); driftTimer = null }
    flowObserver?.disconnect()
    flowObserver = null
    observedFlow = null
    resizeObserver = null
    onScroll = null
    onResize = null
    scrollport = null
    items = []
    signature = ''
    root.removeAttribute('data-attached')
    clearTimers()
    closeDrawer()
    ticksEl.replaceChildren()
    rowsEl.replaceChildren()
    railEl.style.right = '48px'
    railEl.style.top = '50%'
  }

  // ── 观察 + 轮询兜底 ───────────────────────────────────────────────────────
  function tryAttach(): boolean {
    if (!document.body.contains(root)) document.body.appendChild(root)
    const sp = findScrollport()
    if (sp && sp !== scrollport) {
      attach(sp)
      return true
    }
    if (!scrollport) {
      railEl.style.right = '48px'
      railEl.style.top = '50%'
    }
    return scrollport !== null
  }

  const observer = new MutationObserver(() => {
    if (!document.body.contains(root) || !scrollport || !scrollport.isConnected) {
      // 会话切换 / 离开对话面板：先卸掉旧导航（避免把旧目录留在插件页等
      // 非对话界面上），再重挂；没挂上就重启轮询等新的。
      detach()
      if (!tryAttach()) startPolling()
    } else {
      watchFlow()
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => tryAttach(), { once: true })
  } else {
    tryAttach()
  }

  let pollTimer: ReturnType<typeof setInterval> | null = null
  let pollAttempts = 0
  const MAX_POLL_ATTEMPTS = 30 // 15 秒一轮

  function startPolling(): void {
    if (pollTimer !== null) return
    pollAttempts = 0
    pollTimer = setInterval(() => {
      pollAttempts++
      if (tryAttach() || pollAttempts >= MAX_POLL_ATTEMPTS) {
        if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null }
      }
    }, 500)
  }

  function stopPolling(): void {
    if (pollTimer !== null) { clearInterval(pollTimer); pollTimer = null }
  }

  startPolling()

  // ── 清理 ──────────────────────────────────────────────────────────────────
  ctx.effect(() => {
    return () => {
      observer.disconnect()
      stopPolling()
      clearTimers()
      detach()
      root.remove()
    }
  })
}
