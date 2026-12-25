const still = matchMedia("(prefers-reduced-motion: reduce)");

/** The with/without switch: press "not", tap the picture, or drag the item. */
class NiPair extends HTMLElement {
  private on = false;
  private timers: number[] = [];
  private watcher: IntersectionObserver | null = null;

  connectedCallback() {
    this.button.addEventListener("click", () => this.act(!this.on));
    const pic = this.querySelector<HTMLElement>(".pic")!;
    const item = this.querySelector<HTMLElement>(".item");
    pic.addEventListener("click", (e) => { if (e.target !== item) this.act(!this.on); });
    if (item) this.draggable_(pic, item);
    if (!still.matches) this.classList.contains("opening") ? this.demonstrate() : this.follow(pic);
  }

  disconnectedCallback() { this.stop(); }

  private get button() { return this.querySelector<HTMLButtonElement>(".not")!; }

  private show(on: boolean) {
    this.on = on;
    this.toggleAttribute("data-on", on);
    this.button.setAttribute("aria-pressed", String(!on));
    this.querySelector(".vh")!.textContent = (on ? this.dataset["in"] : this.dataset["out"])!;
    this.querySelector(".without")!.toggleAttribute("aria-hidden", on);
    this.querySelector(".with")!.setAttribute("aria-hidden", String(!on));
  }

  /** The visitor did something: from now on the visitor is in charge. */
  private act(on: boolean) { this.stop(); this.show(on); }

  private stop() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.watcher?.disconnect();
  }

  private later(ms: number, on: boolean) { this.timers.push(window.setTimeout(() => this.show(on), ms)); }

  /** Shows the idea once, then hands the item back. */
  private async demonstrate() {
    await Promise.all([...this.querySelectorAll<HTMLImageElement>(".pic img")].map((i) => i.decode().catch(() => {})));
    if (this.on) return;
    this.later(1100, true);
    this.later(4600, false);
  }

  /** Further down the page an object is completed when it reaches the middle of the screen. */
  private follow(pic: HTMLElement) {
    this.watcher = new IntersectionObserver(([e]) => {
      this.timers.forEach(clearTimeout);
      this.timers = [];
      // neighbours in a row follow each other
      if (e!.isIntersecting) this.later(500 + 180 * Math.round(this.getBoundingClientRect().left / this.clientWidth), true);
      else if (this.on) this.show(false);
    }, { rootMargin: "-46% 0px -46% 0px" });
    this.watcher.observe(pic);
  }

  private draggable_(pic: HTMLElement, item: HTMLElement) {
    let start: { x: number; y: number; dx: number; dy: number; id: number } | null = null;
    let at = { x: 0, y: 0 }, moved = false;

    item.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      const m = new DOMMatrix(getComputedStyle(item).transform);
      start = { x: e.clientX, y: e.clientY, dx: m.e, dy: m.f, id: e.pointerId };
      moved = false;
    });
    item.addEventListener("pointermove", (e) => {
      if (!start || e.pointerId !== start.id) return;
      const mx = e.clientX - start.x, my = e.clientY - start.y;
      if (!moved) {
        if (Math.hypot(mx, my) < 6) return;
        moved = true;
        this.stop();
        item.setPointerCapture(e.pointerId);
        this.toggleAttribute("data-drag", true);
      }
      at = { x: start.dx + mx, y: start.dy + my };
      const far = Math.min(1, Math.hypot(at.x, at.y) / (pic.clientWidth * 0.5));
      item.style.transform = `translate(${at.x}px, ${at.y}px) rotate(calc(var(--turn) * ${far.toFixed(3)})) scale(calc(1 + (var(--size) - 1) * ${far.toFixed(3)}))`;
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!start || e.pointerId !== start.id) return;
      start = null;
      if (moved) {
        this.removeAttribute("data-drag");
        void item.offsetWidth; // the transition must start from where the hand let go
        item.style.removeProperty("transform");
        this.show(cancelled ? this.on : Math.hypot(at.x, at.y) < pic.clientWidth * 0.3);
      } else if (!cancelled) this.act(!this.on);
    };
    item.addEventListener("pointerup", (e) => end(e, false));
    item.addEventListener("pointercancel", (e) => end(e, true));
  }
}

customElements.define("ni-pair", NiPair);
