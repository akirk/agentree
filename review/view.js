// The image view: pan and zoom one record image, mark the entry's box, and a loupe (a magnifier that
// follows the mouse without moving the view). The math is plain functions, tested in node.

// A view transform maps image pixels to screen pixels: screen = image * scale + (tx, ty).

// Transform that fits rect [x0,y0,x1,y1] (image pixels) into a vw × vh view, centred.
export function fitTransform(vw, vh, rect) {
  const [x0, y0, x1, y1] = rect;
  const scale = Math.min(vw / (x1 - x0), vh / (y1 - y0));
  return { scale, tx: vw / 2 - ((x0 + x1) / 2) * scale, ty: vh / 2 - ((y0 + y1) / 2) * scale };
}

// Zoom by factor f keeping screen point (px, py) still.
export function zoomAround(t, f, px, py, min = 0, max = Infinity) {
  const scale = Math.min(max, Math.max(min, t.scale * f));
  const k = scale / t.scale;
  return { scale, tx: px - (px - t.tx) * k, ty: py - (py - t.ty) * k };
}

// The entry's box in image pixels, or null.
export function boxPixels(box, w, h) {
  return box ? [box[0] * w, box[1] * h, box[2] * w, box[3] * h] : null;
}

// What to show when an item opens: the box with room around it, so the entry keeps its context
// (the lines above and below, the margin). tight: a single word, for comparing letterforms: only a
// little room around it, sized to the word, so it fills the view.
export function contextRect(box, w, h, tight = false) {
  const b = boxPixels(box, w, h);
  if (!b) return [0, 0, w, h];
  const bw = b[2] - b[0], bh = b[3] - b[1];
  const padX = tight ? bw * 0.12 : bw * 0.35 + w * 0.02, padY = tight ? bh * 0.35 : bh * 0.6 + h * 0.02;
  return [Math.max(0, b[0] - padX), Math.max(0, b[1] - padY), Math.min(w, b[2] + padX), Math.min(h, b[3] + padY)];
}

// The index of the line box holding point [fx, fy] (fractions), or -1. Nearest line by height
// when boxes overlap.
export function lineAt(lines, p) {
  if (!p) return -1;
  let best = -1, bestD = Infinity;
  lines.forEach((b, i) => {
    if (!b || p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3]) return;
    const d = Math.abs(p[1] - (b[1] + b[3]) / 2);
    if (d < bestD) { bestD = d; best = i; }
  });
  return best;
}

export const LOUPE ={ min: 1.5, max: 16, minSize: 120, maxSize: 640 };

export function clampLoupe(l) {
  const z = Number.isFinite(l?.zoom) ? l.zoom : 3, s = Number.isFinite(l?.size) ? l.size : 260;
  return { zoom: Math.min(LOUPE.max, Math.max(LOUPE.min, z)), size: Math.min(LOUPE.maxSize, Math.max(LOUPE.minSize, s)) };
}

// One image view in `host` (an element). opts.loupe: a shared { on, held, zoom, size } object;
// opts.onLoupe(l): called when the wheel changes the loupe; opts.label: text in the corner;
// opts.tight: fit to the box with little room around it (one word).
export class Viewer {
  constructor(host, opts = {}) {
    this.host = host;
    this.opts = opts;
    this.loupe = opts.loupe || { on: false, held: false, zoom: 3, size: 260 };
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'view-canvas';
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.t = { scale: 1, tx: 0, ty: 0 };
    this.img = null; // { small, full, w, h, box }
    this.showBox = true;
    // From the question (ask): the word's box, and line boxes with the ones lit now (indexes).
    this.marks = { word: null, lines: [], lit: new Set() };
    this.mouse = null; // last pointer position in the view, or null when outside
    this.queued = false;
    this.bind();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
  }

  destroy() {
    this.ro.disconnect();
    this.canvas.remove();
  }

  get loupeOn() { return (this.loupe.on || this.loupe.held) && this.mouse && this.img; }

  resize() {
    const r = this.host.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const had = this.vw;
    this.vw = Math.max(1, r.width);
    this.vh = Math.max(1, r.height);
    this.canvas.width = Math.round(this.vw * dpr);
    this.canvas.height = Math.round(this.vh * dpr);
    this.canvas.style.width = this.vw + 'px';
    this.canvas.style.height = this.vh + 'px';
    this.dpr = dpr;
    // Until the user moves the view, keep the entry fitted as the panel changes size.
    if (this.img && (!had || !this.touched)) this.fitBox();
    this.draw();
  }

  // img: { small, full, w, h, box }. small and full are canvases (or images) of the processed picture;
  // full may be null until it is ready. Keeps the view when keepView is true.
  setImage(img, keepView = false) {
    const first = !this.img;
    this.img = img;
    if (!keepView || first) this.fitBox();
    this.draw();
  }

  setSources(small, full) {
    if (!this.img) return;
    this.img.small = small;
    this.img.full = full;
    this.draw();
  }

  minScale() { return this.img ? Math.min(this.vw / this.img.w, this.vh / this.img.h) * 0.5 : 0.01; }
  maxScale() { return 24; }

  fitBox() {
    if (!this.img) return;
    this.touched = false;
    this.t =fitTransform(this.vw, this.vh, contextRect(this.img.box, this.img.w, this.img.h, !!this.opts.tight));
    this.draw();
  }

  fitAll() {
    if (!this.img) return;
    this.t = fitTransform(this.vw, this.vh, [0, 0, this.img.w, this.img.h]);
    this.touched = true;
    this.t.scale *= 0.98;
    this.t = { ...this.t, tx: this.vw / 2 - (this.img.w / 2) * this.t.scale, ty: this.vh / 2 - (this.img.h / 2) * this.t.scale };
    this.draw();
  }

  // The part of the image on screen, as fractions [x0,y0,x1,y1].
  visibleRect() {
    if (!this.img) return null;
    const [x0, y0] = this.toImage(0, 0), [x1, y1] = this.toImage(this.vw, this.vh);
    const c = v => Math.min(1, Math.max(0, v));
    return [c(x0 / this.img.w), c(y0 / this.img.h), c(x1 / this.img.w), c(y1 / this.img.h)];
  }

  // Zoom to a box (fractions), with some room around it.
  showRegion(box) {
    if (!this.img || !box) return;
    this.touched = true;
    this.t = fitTransform(this.vw, this.vh, contextRect(box, this.img.w, this.img.h));
    this.draw();
  }

  zoomBy(f, px = this.vw / 2, py = this.vh / 2) {
    this.touched = true;
    this.t =zoomAround(this.t, f, px, py, this.minScale(), this.maxScale());
    this.draw();
  }

  // Screen point → image point.
  toImage(px, py) { return [(px - this.t.tx) / this.t.scale, (py - this.t.ty) / this.t.scale]; }

  bind() {
    const c = this.canvas;
    let drag = null;
    const pos = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    // A point on the screen as fractions of the image, or null off the image.
    const frac = ([x, y]) => {
      if (!this.img) return null;
      const [ix, iy] = this.toImage(x, y);
      const fx = ix / this.img.w, fy = iy / this.img.h;
      return fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 ? [fx, fy] : null;
    };
    c.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      c.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, tx: this.t.tx, ty: this.t.ty, moved: false };
      c.classList.add('dragging');
    });
    c.addEventListener('pointermove', e => {
      this.mouse = pos(e);
      if (drag) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) { drag.moved = true; this.touched = true; }
        this.t = { ...this.t, tx: drag.tx + e.clientX - drag.x, ty: drag.ty + e.clientY - drag.y };
      } else this.opts.onHover?.(frac(this.mouse));
      this.draw();
    });
    const end = e => {
      // A click (no drag) on the image: tell the page where.
      if (drag && !drag.moved && e.type === 'pointerup') this.opts.onClick?.(frac(pos(e)));
      drag = null;
      c.classList.remove('dragging');
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => { this.mouse = null; this.opts.onHover?.(null); this.draw(); });
    c.addEventListener('dblclick', e => { const [x, y] = pos(e); this.zoomBy(e.altKey ? 0.5 : 2, x, y); });
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const [x, y] = pos(e);
      this.mouse = [x, y];
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      if (this.loupeOn && !e.ctrlKey && !e.metaKey) {
        // With the loupe showing, the wheel sets its zoom; with Option, its size.
        const l = this.loupe;
        if (e.altKey) l.size = clampLoupe({ ...l, size: l.size * Math.exp(-dy * 0.004) }).size;
        else l.zoom = clampLoupe({ ...l, zoom: l.zoom * Math.exp(-dy * 0.004) }).zoom;
        this.opts.onLoupe?.(l);
        this.draw();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.deltaMode === 1) this.zoomBy(Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.002)), x, y);
      else { this.touched = true; this.t = { ...this.t, tx: this.t.tx - e.deltaX, ty: this.t.ty - dy }; this.draw(); }
    }, { passive: false });
    // Safari sends trackpad pinches as gesture events.
    let g = 1;
    c.addEventListener('gesturestart', e => { e.preventDefault(); g = 1; });
    c.addEventListener('gesturechange', e => {
      e.preventDefault();
      const [x, y] = this.mouse || [this.vw / 2, this.vh / 2];
      this.zoomBy(e.scale / g, x, y);
      g = e.scale;
    });
  }

  draw() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.paint(); });
  }

  paint() {
    const { ctx, dpr, img } = this;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, this.vw, this.vh);
    if (!img) return;
    const src = this.pick(this.t.scale);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, this.t.tx, this.t.ty, img.w * this.t.scale, img.h * this.t.scale);

    const b = this.showBox && boxPixels(img.box, img.w, img.h);
    const style = getComputedStyle(this.host);
    const mark = style.getPropertyValue('--mark').trim() || '#e0a100';
    if (b) {
      const x = b[0] * this.t.scale + this.t.tx, y = b[1] * this.t.scale + this.t.ty;
      const w = (b[2] - b[0]) * this.t.scale, h = (b[3] - b[1]) * this.t.scale;
      // Dim around the entry a little, and outline it.
      ctx.fillStyle = 'rgba(6,10,18,.32)';
      ctx.beginPath();
      ctx.rect(0, 0, this.vw, this.vh);
      ctx.rect(x, y, w, h);
      ctx.fill('evenodd');
      ctx.strokeStyle = mark;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
    }

    const screen = bx => {
      const p = boxPixels(bx, img.w, img.h);
      return [p[0] * this.t.scale + this.t.tx, p[1] * this.t.scale + this.t.ty, (p[2] - p[0]) * this.t.scale, (p[3] - p[1]) * this.t.scale];
    };
    // Lit lines: a light wash and an outline.
    const lineCol = style.getPropertyValue('--line').trim() || '#2f9fd8';
    for (const i of this.marks.lit) {
      const bx = this.marks.lines[i];
      if (!bx) continue;
      const [x, y, w, h] = screen(bx);
      ctx.fillStyle = lineCol + '33';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = lineCol;
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, h);
    }
    // The word the question is about.
    if (this.marks.word && this.showWord !== false) {
      const [x, y, w, h] = screen(this.marks.word);
      const word = style.getPropertyValue('--word').trim() || '#ff2d78';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,.5)';
      ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = word;
      ctx.strokeRect(x - 4, y - 4, w + 8, h + 8);
    }

    // What the agent is pointing at.
    if (this.marks.point) {
      const [x, y, w, h] = screen(this.marks.point);
      ctx.save();
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(0,0,0,.45)';
      ctx.strokeRect(x - 6, y - 6, w + 12, h + 12);
      ctx.setLineDash([8, 5]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = style.getPropertyValue('--accent').trim() || '#8fb7ed';
      ctx.strokeRect(x - 6, y - 6, w + 12, h + 12);
      ctx.restore();
    }

    if (this.loupeOn) this.paintLoupe(mark);
  }

  // The full-size picture once zoomed past the small one's detail, if it is ready.
  pick(scale) {
    const { small, full, w } = this.img;
    if (!full) return small;
    const smallScale = (small.width || w) / w;
    return scale * this.dpr > smallScale * 0.9 ? full : small;
  }

  paintLoupe(mark) {
    const { ctx, img, loupe } = this;
    const [mx, my] = this.mouse;
    const r = loupe.size / 2;
    const s = this.t.scale * loupe.zoom; // screen pixels per image pixel inside the loupe
    const [ix, iy] = this.toImage(mx, my);
    const src = this.pick(s);
    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = getComputedStyle(this.host).getPropertyValue('--stage').trim() || '#0c0d0e';
    ctx.fillRect(mx - r, my - r, r * 2, r * 2);
    ctx.imageSmoothingEnabled = s * this.dpr < 3; // past 3× real pixels, show them sharp
    ctx.drawImage(src, mx - ix * s, my - iy * s, img.w * s, img.h * s);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,.55)';
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = mark;
    ctx.stroke();
    const label = `${loupe.zoom.toFixed(loupe.zoom < 10 ? 1 : 0)}×`;
    ctx.font = '600 12px system-ui,-apple-system,sans-serif';
    const tw = ctx.measureText(label).width;
    const lx = mx - tw / 2 - 6, ly = my + r - 26;
    ctx.fillStyle = 'rgba(0,0,0,.6)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(lx, ly, tw + 12, 18, 9) : ctx.rect(lx, ly, tw + 12, 18);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.fillText(label, lx + 6, ly + 13);
  }
}
