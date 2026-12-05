import { Controller } from "@hotwired/stimulus"

// The full-screen photo viewer: opening a frame, ←/→ and swipe navigation,
// neighbour preloading, and keeping the address bar on /garden/<slug> so every
// frame is linkable. It owns no gallery data of its own — the sibling filter
// controller holds the image list and the active (filtered) set, which this reads
// through an outlet so there's a single source of truth.

// Held while a new photo decodes. An <img> keeps painting its previous bitmap
// until the replacement is ready, so without hiding it, reopening the viewer on
// a different photo shows the last one first. A spinner stands in meanwhile.
const PENDING = "opacity-0"

// Swipe distances (px) that commit a gesture; anything shorter snaps back.
// Past DRAG_SLOP the pointer counts as a drag, and the click it ends in must not
// also toggle fit/fill.
const SWIPE_STEP = 60
const SWIPE_CLOSE = 100
const DRAG_SLOP = 10

export default class extends Controller {
  static targets = ["dialog", "image", "spinner", "year", "caption", "counter", "dot", "fitLabel", "fitToggle"]
  static outlets = ["photo-gallery-filter-component"]
  static values = { open: Number, baseUrl: String }

  // initialize, not connect: Stimulus starts the outlet observer before
  // connect(), so a deep link can open (below) before connect() would have run.
  initialize() {
    this.index = 0
    this.preloaded = new Set()
    this.fill = false
    this.renderToken = 0
  }

  // A /garden/<slug> deep link opens on that photo. Waits for the outlet, since
  // the image list lives on the filter controller and open() needs it.
  photoGalleryFilterComponentOutletConnected() {
    if (!this.hasOpenValue || this.deepLinkOpened) return
    this.deepLinkOpened = true
    this.open({ params: { index: this.openValue } })
  }

  // Tap the photo (or the footer flag) to switch between fitting the whole photo
  // on screen and filling the screen with it — the win on a phone, where a
  // landscape frame otherwise sits letterboxed in a thin strip. The choice is
  // sticky across ←/→ so you can browse a year at one zoom.
  toggleFit() {
    if (this.dragged) return
    this.fill = !this.fill
    this.imageTarget.classList.toggle("object-cover", this.fill)
    this.imageTarget.classList.toggle("object-contain", !this.fill)
    this.fitLabelTarget.textContent = this.fill ? "fill" : "fit"
    this.fitToggleTarget.setAttribute("aria-pressed", String(this.fill))
  }

  // The frame isn't focusable, so a mousedown on it would otherwise begin a
  // text-selection drag on the page behind the dialog and pull focus off the
  // nav buttons; suppressing the default keeps focus put and stops the stray
  // selection at its source, while the click (→ toggleFit) still fires.
  preventSelect(event) {
    event.preventDefault()
  }

  // Borrowed from the filter controller (single source of truth).
  get images() {
    return this.photoGalleryFilterComponentOutlet.imagesValue
  }

  get activeIndices() {
    return this.photoGalleryFilterComponentOutlet.activeIndices
  }

  open({ params: { index } }) {
    if (Number.isNaN(index)) return
    if (!this.hasPhotoGalleryFilterComponentOutlet) return
    this.index = index
    this.render()
    this.dialogTarget.showModal()
  }

  close() {
    this.dialogTarget.close()
  }

  // The dialog's own close event — ✕, esc, Android back, swipe down all land
  // here — so the address bar goes back to the gallery however it was closed.
  closed() {
    this.replaceUrl(this.baseUrlValue)
  }

  next() {
    this.step(1)
  }

  prev() {
    this.step(-1)
  }

  // The set the viewer navigates: the active filter when the current image
  // belongs to it, otherwise the full gallery (e.g. opening the hero while a
  // single year is filtered).
  currentSet() {
    if (this.activeIndices.includes(this.index)) return this.activeIndices
    return this.images.map((_, i) => i)
  }

  // Move within the current set, wrapping at its bounds.
  step(delta) {
    const set = this.currentSet()
    const pos = set.indexOf(this.index)
    this.index = set[(pos + delta + set.length) % set.length]
    this.render()
  }

  // ── Swipe ──────────────────────────────────────────────────────────────────
  // The photo follows the finger sideways; let go past SWIPE_STEP to move on,
  // pull down past SWIPE_CLOSE to close. While pinch-zoomed in, one-finger drags
  // belong to the browser's panning, so swiping stands down.
  swipeStart(event) {
    if (!event.isPrimary || (window.visualViewport?.scale ?? 1) > 1) return
    this.swipe = { x: event.clientX, y: event.clientY }
    this.dragged = false
    // Track the finger 1:1 — the snap-back transition would make it lag.
    this.imageTarget.style.transition = "none"
  }

  swipeMove(event) {
    if (!this.swipe || !event.isPrimary) return
    const dx = event.clientX - this.swipe.x
    const dy = event.clientY - this.swipe.y
    if (Math.hypot(dx, dy) > DRAG_SLOP) this.dragged = true
    this.imageTarget.style.translate = `${dx}px ${Math.max(dy, 0)}px`
  }

  swipeEnd(event) {
    if (!this.swipe) return
    const dx = event.clientX - this.swipe.x
    const dy = event.clientY - this.swipe.y
    this.swipe = null
    this.imageTarget.style.transition = ""
    this.imageTarget.style.translate = ""

    if (event.type === "pointercancel") return
    if (Math.abs(dx) > SWIPE_STEP && Math.abs(dx) > Math.abs(dy)) {
      this.step(dx < 0 ? 1 : -1)
    } else if (dy > SWIPE_CLOSE && dy > Math.abs(dx)) {
      this.close()
    }
    // The click this pointerup is about to fire must not also toggle fit.
    if (this.dragged) setTimeout(() => (this.dragged = false))
  }

  // ── Loading ────────────────────────────────────────────────────────────────
  // Full-screen frames are a few hundred KB each, and warming both neighbours
  // spends roughly triple that before the viewer has asked for either. That's a
  // good trade on a fast connection and a bad one on a metered or slow link, so
  // skip it when the browser says so. Only Chromium reports this; everywhere
  // else preloading stays on.
  get shouldPreload() {
    const net = navigator.connection
    if (!net) return true
    if (net.saveData) return false
    return !/(^|-)2g$/.test(net.effectiveType || "")
  }

  // Hold the frame blank until the new photo is actually decodable, so the
  // dialog never shows the previous one. decode() settles in a microtask for
  // anything already cached — the warmed neighbours you reach with ←/→ — so
  // stepping through a year stays instant and doesn't blink.
  //
  // The token guards against fast arrow presses: an in-flight decode() for a
  // photo that has already been navigated past must not reveal the frame, and
  // it rejects with AbortError when its src is replaced, which is not an error
  // worth surfacing.
  revealWhenDecoded() {
    const token = ++this.renderToken
    const img = this.imageTarget

    img.classList.add(PENDING)
    this.spinnerTarget.hidden = false

    img.decode().catch(() => {}).then(() => {
      if (token !== this.renderToken) return

      img.classList.remove(PENDING)
      this.spinnerTarget.hidden = true
    })
  }

  setDimensions({ width, height }) {
    if (width && height) {
      this.imageTarget.width = width
      this.imageTarget.height = height
    } else {
      this.imageTarget.removeAttribute("width")
      this.imageTarget.removeAttribute("height")
    }
  }

  // Fetch a full image into the browser cache without inserting it. Each url
  // is fetched at most once, at low priority so it can't compete with the
  // frame the viewer is actually looking at.
  warm(i) {
    const entry = this.images[i]
    if (!entry || this.preloaded.has(i)) return
    this.preloaded.add(i)
    const img = new Image()
    img.fetchPriority = "low"
    img.src = entry.large
  }

  // Pre-fetch the images on either side of the current one so left/right
  // navigation is instant — when the connection can spare it.
  preloadNeighbors(set) {
    if (!this.shouldPreload) return

    const pos = set.indexOf(this.index)
    if (pos === -1) return
    this.warm(set[(pos + 1) % set.length])
    this.warm(set[(pos - 1 + set.length) % set.length])
  }

  // Keep the address bar on the open photo so it can be copied and shared.
  // replaceState, not pushState: Back still means "leave the page", which keeps
  // clear of Turbo's restoration visits — and passing history.state through
  // preserves the restoration identifier Turbo keeps there.
  replaceUrl(url) {
    if (url && url !== location.pathname) history.replaceState(history.state, "", url)
  }

  keydown(event) {
    if (event.key === "ArrowRight") {
      event.preventDefault()
      this.next()
    } else if (event.key === "ArrowLeft") {
      event.preventDefault()
      this.prev()
    }
  }

  render() {
    const entry = this.images[this.index]
    if (!entry) return

    this.imageTarget.src = entry.large
    this.imageTarget.alt = entry.basename
    // Dimensions are only known once the derivatives manifest has been built;
    // assigning undefined would coerce to 0 and stamp width="0" on the frame.
    this.setDimensions(entry)
    this.revealWhenDecoded()
    this.yearTarget.textContent = entry.year || ""
    this.captionTarget.textContent = entry.date || entry.basename
    this.dotTarget.dataset.season = entry.season
    this.dotTarget.dataset.tip = entry.season
      ? entry.season.charAt(0).toUpperCase() + entry.season.slice(1)
      : ""
    this.replaceUrl(`${this.baseUrlValue}/${entry.slug}`)

    const set = this.currentSet()
    const current = String(set.indexOf(this.index) + 1).padStart(2, "0")
    const total = String(set.length).padStart(2, "0")
    this.counterTarget.textContent = `${current} / ${total}`

    this.preloadNeighbors(set)
  }
}
