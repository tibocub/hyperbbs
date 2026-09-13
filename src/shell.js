/**
 * shell.js
 *
 * Browser chrome wrapping the hypersite viewport.
 *
 * Layout (default — console on right):
 *
 *   ┌─ address bar ──────────────────────────────────────────────┐
 *   │ [←] [→]  hyper://…                            ○ offline   │
 *   ├─ content ──────────────────────────┬─ devtools ───────────┤
 *   │                                    │ ▸ console  [_] [×]   │
 *   │  hypersite viewport                │ [script:log] …       │
 *   │  (scrollable)                      │ …                    │
 *   │                                    │ …                    │
 *   └────────────────────────────────────┴──────────────────────┘
 *
 * Console panel can be docked right (default) or bottom, toggled
 * via the [_]/[|] icon in the devtools header, and shown/hidden
 * via F12.
 *
 * Address bar is focusable — F6 or Ctrl+L focuses it, Enter
 * navigates, Escape blurs it back to page content.
 *
 * Global keys are intercepted on renderer.stdin before they reach
 * focused renderables, resolved via keybindings.js.
 */

import {
  BoxRenderable,
  TextRenderable,
  InputRenderable,
  ScrollBoxRenderable,
  parseKeypress,
} from '@opentui/core'

import { Reconciler }     from './reconciler.js'
import { SandboxHost }    from './sandbox/host.js'
import { createTuiPatcher } from './patcher.js'
import { createKeyResolver } from './keybindings.js'
import { readFileSync }   from 'node:fs'
import { resolve, dirname } from 'node:path'
import { parse, applyStyles, resolveExternals, NodeTypes } from 'hypermd'
import { classifyAddress } from './media/address.js'
import { openInBrowser } from './media/open-browser.js'
import { saveDownload } from './media/downloads.js'
import { resolveQueries } from './query-resolver.js'
import { createQueryFetcher, createSandboxDbCallbacks } from './db.js'
import { createFsLoader, createMediaLoader } from './loader.js'
import { parseHyperAddress } from './network.js'

const ADDR_HEIGHT       = 1
const CONSOLE_WIDTH_PCT = 27   // % of total width when docked right
const CONSOLE_HEIGHT    = 8    // rows when docked bottom
const CONSOLE_MAX_LINES = 200

// Only picks which box an address-bar media address gets; never decides playability.
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'ogg', 'opus', 'm4a', 'aac'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'])

/**
 * Stub query fetcher — returns empty results until Hypergraph is wired.
 * Replace with a real db.query() call when integrating Hypergraph.
 */
async function stubQueryFetcher(filter) {
  if (process.env.HYPERBBS_DEBUG) {
    process.stderr.write(`[hyperbbs:query] stub: ${JSON.stringify(filter)}\n`)
  }
  return []
}

export class BrowserShell {
  /**
   * @param {import('@opentui/core').CliRenderer} renderer
   * @param {object} [opts]
   * @param {object[]} [opts.userBindings] - keybinding overrides
   * @param {object|null} [opts.graph] - Hypergraph instance; when provided,
   *   :::query blocks and script db.* calls use real graph data instead of stubs
   * @param {object|null} [opts.store] - Corestore instance; required alongside
   *   graph for hyper:// navigation (connectAndLoad)
   * @param {{ engine?: object, openInBrowser?: Function, saveDownload?: Function }|null} [opts.media] -
   *   audio engine from src/media/audio-engine.js (without it, audio shows as a
   *   download box), the web browser launcher (default: src/media/open-browser.js)
   *   and the file saver (default: src/media/downloads.js)
   */
  constructor(renderer, opts = {}) {
    // Accept either (renderer, userBindings[]) for backward compat or (renderer, opts{})
    const userBindings = Array.isArray(opts) ? opts : (opts.userBindings ?? [])
    this._graph = Array.isArray(opts) ? null : (opts.graph ?? null)
    this._store = Array.isArray(opts) ? null : (opts.store ?? null)
    this._media = Array.isArray(opts) ? null : (opts.media ?? null)

    this.renderer    = renderer
    this._resolveKey = createKeyResolver(userBindings)

    this._consoleLines   = []    // TextRenderable refs, one per log entry
    this._focusables     = []
    this._focusIndex     = -1
    this._devtoolsOpen   = true
    this._devtoolsDock   = 'right'  // 'right' | 'bottom'
    this._addressFocused = false
    this._reconciler     = null
    this._sandbox        = null
    this._currentPath    = null
    this._network        = null

    this._buildLayout()
    this._wireKeyboard()
  }

  // ─── Public API ────────────────────────────────────────────────────────────

  /**
   * Connect to a hyper:// site by owner core key and load it.
   *
   * connect() itself now only resolves once real data (page:index) is
   * actually readable — via the isReady callback — so there is no
   * separate "did the connection succeed" question to answer with
   * timing/timeouts and a second "now try loading the page" step: if
   * connect() resolves, the page exists and is loaded immediately after.
   * If it can't find the page within the timeout, connect() rejects
   * with a clear error instead of resolving into an ambiguous state.
   *
   * @param {string} ownerKeyHex - 64-char hex owner core key from parseHyperAddress()
   */
  async connectAndLoad (ownerKeyHex) {
    if (!this._graph || !this._store) {
      this._appendConsole('error', 'hyper:// navigation requires --data= (a graph storage directory)')
      return
    }

    if (this._network) {
      await this._network.destroy()
      this._network = null
    }

    this._setAddressText(`hyper://${ownerKeyHex}`)
    this._appendConsole('log', `Connecting to hyper://${ownerKeyHex.slice(0, 16)}...`)

    const { HyperBBSNetwork } = await import('./network.js')
    const network = new HyperBBSNetwork(this._graph, this._store, { role: 'peer' })
    this._network = network

    network.on('raw-connection', (info) => {
      this._appendConsole('log', `Peer connected (${info.remotePublicKey}...)`)
    })
    network.on('debug', (msg) => {
      this._appendConsole('log', `[net] ${msg}`)
    })

    try {
      let checkCount = 0
      await network.connect(ownerKeyHex, {
        // The actual, concrete question — do we have page:index yet? —
        // rather than inferring success from a DHT step timing out.
        // Also logs unfiltered vs type-filtered counts periodically:
        // if unfiltered finds entities but type-filtered doesn't, that
        // points at a type-indexing issue specific to this data. If
        // BOTH stay at zero despite the owner core's length growing
        // (visible in the [net] poll lines), that points at something
        // in view indexing not processing this core's blocks at all.
        isReady: async () => {
          checkCount++
          const typed = await this._graph.query().type('page:index').toArray()
          if (typed.length > 0) return true

          if (checkCount % 3 === 1) {
            const all = await this._graph.query().toArray()
            this._appendConsole('log', `[diag] unfiltered entities visible: ${all.length}, page:index specifically: ${typed.length}`)
          }
          return false
        },
        timeoutMs: 30000,
      })
    } catch (e) {
      this._appendConsole('error', e.message)
      return
    }

    this._appendConsole('log', 'Connected — page found. Loading...')
    await this._loadSiteIndex()
  }

  /**
   * Load the site's index page from the connected graph.
   * Called only after connect()'s isReady check has already confirmed
   * page:index exists, so this is a straightforward load, not a poll.
   *
   * Step-by-step debug logging added after confirming — via direct
   * inspection of the visitor's on-disk data with bin/inspect-graph.js
   * — that page:index and site:bootstrap ARE correctly replicated and
   * indexed by the time a frozen session is killed. This means
   * networking/replication/indexing are NOT the remaining bug; whatever
   * causes the terminal to stop redrawing happens somewhere in THIS
   * method — parsing, query resolution, style application, or mounting
   * the real HyperDOM tree — not in connect() or the network layer.
   */
  async _loadSiteIndex () {
    if (!this._graph) return
    try {
      this._appendConsole('log', '[load] querying for page:index...')
      const pages = await this._graph.query().type('page:index').toArray()
      if (!pages.length) {
        this._appendConsole('error', 'page:index not found (unexpected — connect() should have confirmed it exists)')
        return
      }
      this._appendConsole('log', `[load] found page:index (${pages[0].id.slice(0, 20)}...), fetching content...`)

      const content = await this._graph.getContent(pages[0].id)
      if (!content?.body) {
        this._appendConsole('error', 'page:index has no content')
        return
      }
      this._appendConsole('log', `[load] content fetched (${content.body.length} chars), parsing...`)

      const { parse, applyStyles, resolveExternals } = await import('hypermd')
      const { resolveQueries } = await import('./query-resolver.js')
      const { createQueryFetcher } = await import('./db.js')

      const doc = parse(content.body)
      this._appendConsole('log', `[load] parsed (${doc.nodes.length} top-level nodes), resolving queries...`)

      await resolveQueries(doc, createQueryFetcher(this._graph))
      this._appendConsole('log', '[load] queries resolved, applying styles...')

      applyStyles(doc.nodes, doc.styles)
      this._appendConsole('log', '[load] styles applied, mounting...')

      this._mountDoc(doc)
      this._appendConsole('log', '[load] mountDoc() returned successfully')

      this._appendConsole('log', 'Site loaded.')
    } catch (e) {
      this._appendConsole('error', `Failed to load site index: ${e.message}`)
    }
  }

  _updatePeerStatus () {
    // TODO: update the peer count in the address bar
  }

  /**
   * Unified navigation entry point. Routes to connectAndLoad() for
   * hyper:// addresses, loadFile() for local paths. This is what the
   * address bar's Enter handler, script hypersite.navigate() calls, and
   * any future link-click handling should all go through — one place
   * that knows how to interpret an address string.
   *
   * @param {string} address - a hyper:// URL or a local file path
   */
  async navigate (address) {
    // A site key comes first: parseHyperAddress also accepts a bare 64-char key.
    const ownerKeyHex = parseHyperAddress(address)
    if (ownerKeyHex) {
      await this.connectAndLoad(ownerKeyHex)
      return
    }
    if (classifyAddress(address).class === 'local') {
      await this.loadFile(address)
      return
    }
    // Web, swarmfs, other P2P and unsupported addresses are never fetched:
    // they get the same box a page would show for them (FR-022, SC-009).
    this._showAddressBox(address)
  }

  async loadFile(filePath) {
    const absPath = resolve(filePath)
    this._setAddressText(absPath)
    this._addressInput.value = absPath
    this._currentPath = absPath

    let doc
    try {
      const source = readFileSync(absPath, 'utf8')
      doc = parse(source, { baseKey: absPath })
      await resolveExternals(doc, createFsLoader(absPath))
      const queryFetcher = this._graph
        ? createQueryFetcher(this._graph)
        : stubQueryFetcher
      await resolveQueries(doc, queryFetcher)
      applyStyles(doc.nodes, doc.styles)
    } catch (e) {
      this._appendConsole('error', `Failed to load "${absPath}": ${e.message}`)
      return
    }

    this._mountDoc(doc)
  }

  /**
   * Show a single media box for an address typed in the address bar (or
   * navigated to by a script) that isn't a site or a local file.
   *
   * @param {string} address
   */
  _showAddressBox (address) {
    this._setAddressText(address)
    this._currentPath = null

    const name = address.split(/[?#]/)[0].split('/').filter(Boolean).pop() ?? ''
    const extension = /\.([a-zA-Z0-9]+)$/.exec(name)?.[1]?.toLowerCase()
    const type = AUDIO_EXTENSIONS.has(extension) ? NodeTypes.AUDIO_NODE
      : IMAGE_EXTENSIONS.has(extension) ? NodeTypes.IMAGE_NODE
        : NodeTypes.VIDEO_NODE

    const node = {
      type,
      id: null,
      props: { src: address, label: name || address, title: null, type: null, origin: 'address-bar', error: null },
      children: [],
    }
    this._mountDoc({ nodes: [node], styles: {}, scripts: [] })
  }

  destroy() {
    // Stops any playing sound and releases decoded audio (FR-014).
    this._reconciler?.dispose()
    this._reconciler = null
    this._sandbox?.destroy()
    this._unwireKeyboard?.()
  }

  // ─── Layout ────────────────────────────────────────────────────────────────

  _buildLayout() {
    const r = this.renderer

    // ── Root: full screen column ──
    this._root = new BoxRenderable(r, {
      width: '100%', height: '100%', flexDirection: 'column',
    })
    r.root.add(this._root)

    // ── Address bar ──
    this._buildAddressBar()

    // ── Body: content + devtools side by side (or stacked) ──
    this._body = new BoxRenderable(r, {
      width: '100%', flexGrow: 1, flexDirection: 'row',
    })
    this._root.add(this._body)

    // Viewport
    this._viewport = new ScrollBoxRenderable(r, {
      flexGrow: 1, height: '100%',
      scrollY: true, scrollX: false,
      stickyScroll: false, viewportCulling: false,
      contentOptions: { flexDirection: 'column', padding: 1, gap: 1 },
      verticalScrollbarOptions: { showArrows: true },
    })
    this._body.add(this._viewport)

    // Devtools panel (right dock by default)
    this._buildDevtools()
  }

  _buildAddressBar() {
    const r = this.renderer

    this._addrBar = new BoxRenderable(r, {
      width: '100%', height: ADDR_HEIGHT,
      flexDirection: 'row', backgroundColor: '#111827',
    })

    // Back/forward placeholders (future nav history)
    const navBtns = new TextRenderable(r, { content: ' ← → ', fg: '#4b5563' })
    this._addrBar.add(navBtns)

    // Address input — the main interactive element
    this._addressInput = new InputRenderable(r, {
      flexGrow: 1,
      value: '',
      placeholder: 'hyper:// or file path…',
      fg: '#d1d5db',
      backgroundColor: '#1f2937',
      focusedBackgroundColor: '#374151',
    })
    // Enter in address bar → navigate (routes to connectAndLoad for
    // hyper:// addresses, loadFile for local paths)
    this._addressInput.on('enter', () => {
      const address = this._addressInput.value.trim()
      if (address) this.navigate(address)
      this._blurAddressBar()
    })
    this._addrBar.add(this._addressInput)

    // Peer status (placeholder until Hypergraph)
    this._peerStatus = new TextRenderable(r, {
      content: ' ○ offline ', fg: '#ef4444',
    })
    this._addrBar.add(this._peerStatus)

    this._root.add(this._addrBar)
  }

  _buildDevtools() {
    const r = this.renderer

    this._devtools = new BoxRenderable(r, {
      width: `${CONSOLE_WIDTH_PCT}%`,
      height: '100%',
      flexDirection: 'column',
      backgroundColor: '#0f172a',
    })

    // ── Devtools header bar ──
    this._devHeader = new BoxRenderable(r, {
      width: '100%', height: 1, flexDirection: 'row',
      backgroundColor: '#1e293b',
    })

    // Active tab label (just "console" for now — "elements" etc later)
    const tabLabel = new TextRenderable(r, {
      content: ' ▸ console', fg: '#94a3b8', flexGrow: 1,
    })
    this._devHeader.add(tabLabel)

    // Dock-toggle button: shows "|" when docked right, "_" when docked bottom
    this._dockToggleBtn = new BoxRenderable(r, {
      width: 3, height: 1, focusable: true,
      backgroundColor: '#1e293b', focusedBackgroundColor: '#334155',
    })
    this._dockToggleLabel = new TextRenderable(r, { content: '_', fg: '#64748b' })
    this._dockToggleBtn.add(this._dockToggleLabel)
    this._dockToggleBtn.onMouseDown = () => this._toggleDock()
    this._dockToggleBtn.onKeyDown = (key) => {
      if (key.name === 'return' || key.name === 'space') this._toggleDock()
    }
    this._devHeader.add(this._dockToggleBtn)

    // Close button
    const closeBtn = new BoxRenderable(r, {
      width: 3, height: 1, focusable: true,
      backgroundColor: '#1e293b', focusedBackgroundColor: '#334155',
    })
    closeBtn.add(new TextRenderable(r, { content: ' ×', fg: '#64748b' }))
    closeBtn.onMouseDown = () => this._setDevtoolsOpen(false)
    closeBtn.onKeyDown = (key) => {
      if (key.name === 'return' || key.name === 'space') this._setDevtoolsOpen(false)
    }
    this._devHeader.add(closeBtn)

    this._devtools.add(this._devHeader)

    // ── Console scroll area ──
    // A ScrollBoxRenderable containing one TextRenderable per log entry,
    // added dynamically. stickyScroll: true auto-scrolls to newest entry
    // (like a terminal), but the user can scroll up to read history and
    // it won't snap back until a new entry arrives.
    this._consoleScroll = new ScrollBoxRenderable(r, {
      flexGrow: 1,
      width: '100%',
      scrollY: true,
      scrollX: false,
      stickyScroll: true,
      stickyStart: 'bottom',    // auto-scroll to newest entry on content change,
                                 // but respects manual scroll (user scrolled up to
                                 // inspect history → new entries don't jump it back
                                 // until user scrolls back to the bottom)
      viewportCulling: false,
      focusable: true,
      contentOptions: { flexDirection: 'column' },
      verticalScrollbarOptions: { showArrows: false },
    })
    this._devtools.add(this._consoleScroll)
    // Keep a reference to the content box for adding/removing log TextRenderables
    this._consoleLines = []   // TextRenderable refs, one per log entry

    this._body.add(this._devtools)
  }

  // ─── Document mounting ─────────────────────────────────────────────────────

  // INVESTIGATION NOTE (2026-09-09): everything upstream of this call —
  // replication, parse(), resolveQueries(), applyStyles() — is now confirmed
  // working, twice: once via test/brittle/network/full-site-flow.js (local
  // pipe), and once via a throwaway probe exercising the real HyperBBSNetwork
  // class (src/network.js) over an actual DHT connection end-to-end. Neither
  // reaches this method — no brittle test or headless probe can, since it
  // needs a real @opentui/core renderer/TTY. If "replicates but visitor can't
  // render" recurs, this method (and Reconciler.mountDocument()) is the one
  // remaining unverified step in the pipeline — instrument mountDocument()
  // itself next, and rule out createCliRenderer() hanging with no real TTY
  // as a separate, more mundane explanation before assuming a mounting bug.
  _mountDoc(doc) {
    // Leaving a page stops its sound and releases decoded audio (FR-014).
    // Removing widgets from the screen alone does not stop the audio engine.
    this._reconciler?.dispose()
    this._reconciler = null
    this._clearViewport()
    this._clearConsole()
    this._sandbox?.destroy()
    this._sandbox = null

    // Media files resolve relative to the page's own file. Pages loaded from
    // the graph have no file path yet, so their audio shows as a download box.
    // The browser launcher is always available: web boxes work on every page.
    const media = {
      engine: this._media?.engine ?? null,
      load: this._currentPath ? createMediaLoader(this._currentPath) : null,
      openInBrowser: this._media?.openInBrowser ?? openInBrowser,
      saveDownload: this._media?.saveDownload ?? saveDownload,
    }
    this._reconciler = new Reconciler(this.renderer, { media })
    this._reconciler.mountDocument(doc.nodes, this._viewport)
    this._buildFocusList()
    if (this._focusables.length > 0) this._setFocus(0)

    if (doc.scripts.length > 0) {
      const dbCallbacks = this._graph
        ? createSandboxDbCallbacks(this._graph)
        : {}

      this._sandbox = new SandboxHost({
        reconciler: this._reconciler,
        identity: this._graph?.identity?.identityPublicKey?.toString('hex') ?? null,
        db: null,
        onPatch: createTuiPatcher(this.renderer),
        onConsole: (level, args) => this._appendConsole(level, args.join(' ')),
        onScriptError: (msg) => this._appendConsole('error', msg),
        ...dbCallbacks,
      })
      this._sandbox.runScripts(doc.scripts, doc.nodes)
      this._sandbox.on('navigate', (addr) => this.navigate(addr))
      this._sandbox.on('notify',   (text, lvl) => this._appendConsole(lvl ?? 'log', `[notify] ${text}`))
    }
  }

  _clearViewport() {
    for (const child of this._viewport.getChildren()) {
      try { this._viewport.remove(child.id) } catch {}
    }
  }

  // ─── Address bar ───────────────────────────────────────────────────────────

  _setAddressText(text) {
    this._addressInput.value = text
  }

  _focusAddressBar() {
    this._addressFocused = true
    this._focusRenderable(this._addressInput)
  }

  _blurAddressBar() {
    this._addressFocused = false
    try { this._addressInput.blur?.() } catch {}
    if (this._focusables.length > 0) {
      this._focusRenderable(this._focusables[Math.max(0, this._focusIndex)])
    }
  }

  // ─── Devtools panel ────────────────────────────────────────────────────────

  _setDevtoolsOpen(open) {
    this._devtoolsOpen = open
    try {
      if (open) {
        // Re-add to body if not already there
        const children = this._body.getChildren()
        if (!children.includes(this._devtools)) {
          this._body.add(this._devtools)
        }
      } else {
        this._body.remove(this._devtools.id)
      }
    } catch {}
  }

  _toggleDevtools() {
    this._setDevtoolsOpen(!this._devtoolsOpen)
  }

  _toggleDock() {
    this._devtoolsDock = this._devtoolsDock === 'right' ? 'bottom' : 'right'
    this._dockToggleLabel.content = this._devtoolsDock === 'right' ? '_' : '|'
    this._applyDockLayout()
  }

  _applyDockLayout() {
    if (this._devtoolsDock === 'right') {
      // Devtools panel: fixed width column alongside viewport
      try {
        this._body.flexDirection    = 'row'
        this._devtools.width        = `${CONSOLE_WIDTH_PCT}%`
        this._devtools.height       = '100%'
        this._viewport.height       = '100%'
      } catch {}
    } else {
      // Devtools panel: fixed height row below viewport
      try {
        this._body.flexDirection    = 'column'
        this._devtools.width        = '100%'
        this._devtools.height       = CONSOLE_HEIGHT
        this._viewport.flexGrow     = 1
        this._viewport.height       = undefined
      } catch {}
    }
  }

  // ─── Console output ────────────────────────────────────────────────────────

  _appendConsole(level, text) {
    const color = { log: '#94a3b8', warn: '#fbbf24', error: '#f87171' }[level] ?? '#94a3b8'
    const clean = text.replace(/[\r\n]+/g, ' ').slice(0, 300)

    // Add a new TextRenderable child for this log entry
    const line = new TextRenderable(this.renderer, {
      content: ` ${clean}`,
      fg: color,
      width: '100%',
    })
    this._consoleScroll.add(line)
    this._consoleLines.push(line)

    // Trim the oldest entries when we exceed the ring buffer limit,
    // removing their renderables from the scroll box too
    if (this._consoleLines.length > CONSOLE_MAX_LINES) {
      const oldest = this._consoleLines.shift()
      try { this._consoleScroll.remove(oldest.id) } catch {}
    }

    // Auto-open devtools when a script logs something
    if (!this._devtoolsOpen) this._setDevtoolsOpen(true)
  }

  _clearConsole() {
    for (const line of this._consoleLines) {
      try { this._consoleScroll.remove(line.id) } catch {}
    }
    this._consoleLines = []
  }

  // ─── Tab focus cycling ─────────────────────────────────────────────────────

  _buildFocusList() {
    this._focusables = []
    if (!this._reconciler) return
    const walk = (renderable) => {
      if (renderable.focusable) this._focusables.push(renderable)
      if (renderable.getChildren) {
        for (const child of renderable.getChildren()) walk(child)
      }
    }
    walk(this._viewport)
  }

  _setFocus(index) {
    if (!this._focusables.length) return
    this._focusIndex = ((index % this._focusables.length) + this._focusables.length) % this._focusables.length
    this._focusRenderable(this._focusables[this._focusIndex])
  }

  _focusNext() { this._setFocus(this._focusIndex + 1) }
  _focusPrev() { this._setFocus(this._focusIndex - 1) }

  /**
   * Transfer focus using renderable.focus()/blur() rather than
   * renderer.focusRenderable(). The renderer method only sets the visual
   * highlight — it does NOT wire up the keypress handler. That happens
   * inside renderable.focus() which subscribes to renderer._internalKeyInput.
   * Without calling .focus(), the renderable never receives keystrokes.
   */
  _focusRenderable(target) {
    if (!target) return
    try {
      const current = this.renderer.currentFocusedRenderable
      if (current && current !== target) current.blur?.()
      target.focus?.()
    } catch {}
  }

  // ─── Keyboard handling ─────────────────────────────────────────────────────

  _wireKeyboard() {
    const handler = (buf) => {
      const key = parseKeypress(buf)
      if (!key) return

      const action = this._resolveKey(key)
      if (!action) return

      switch (action) {
        case 'devtools:toggle':        this._toggleDevtools();    break
        case 'devtools:focus_console':
          if (!this._devtoolsOpen) this._setDevtoolsOpen(true)
          this._focusRenderable(this._consoleScroll)
          break
        case 'focus:next':
          if (!this._addressFocused) { this._focusNext(); break }
          return  // let the address input handle Tab
        case 'focus:prev':
          if (!this._addressFocused) { this._focusPrev(); break }
          return
        case 'nav:focus_address': this._focusAddressBar(); break
        case 'nav:escape':
          if (this._addressFocused) this._blurAddressBar()
          break
        // nav:confirm is handled by the InputRenderable 'enter' event directly
        // nav:back / nav:forward — future history implementation
      }
    }

    this.renderer.stdin.on('data', handler)
    this._unwireKeyboard = () => this.renderer.stdin.off('data', handler)
  }
}