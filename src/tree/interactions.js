// src/tree/interactions.js

import { PAN_ZOOM_CONFIG } from "../config.js";

export function attachPanZoom({
  canvasEl,
  viewportEl,
  wiresEl,
  state,
  minZoom,
  maxZoom
}) {
  let enabled = true;

  // Allow constructor-provided limits (viewer uses config)
  let zoomMin = typeof minZoom === "number" ? minZoom : PAN_ZOOM_CONFIG.minZoom;
  let zoomMax = typeof maxZoom === "number" ? maxZoom : PAN_ZOOM_CONFIG.maxZoom;

  let isDragging = false;
  let dragStart = { x: 0, y: 0, panX: 0, panY: 0 };
  const pointers = new Map();
  let pinchStart = null;

  let animRaf = null;
  const changeListeners = new Set();

  function clamp(v, a, b) {
    return Math.max(a, Math.min(b, v));
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function applyTransform() {
    const t = `translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.zoom})`;
    viewportEl.style.transform = t;
    wiresEl.style.transform = t;
    for (const listener of changeListeners) listener({ x: state.pan.x, y: state.pan.y, zoom: state.zoom });
  }

  function cancelAnimation() {
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = null;
    }
  }

  function setEnabled(v) {
    enabled = !!v;
    if (!enabled) isDragging = false;
  }

  // Supports:
  //  - setZoomLimits({min, max})
  //  - setZoomLimits(min, max)
  function setZoomLimits(a, b) {
    let min, max;

    if (typeof a === "object" && a) {
      min = a.min;
      max = a.max;
    } else {
      min = a;
      max = b;
    }

    if (typeof min === "number") zoomMin = min;
    if (typeof max === "number") zoomMax = max;

    if (zoomMin > zoomMax) {
      const tmp = zoomMin;
      zoomMin = zoomMax;
      zoomMax = tmp;
    }

    state.zoom = clamp(state.zoom, zoomMin, zoomMax);
    applyTransform();
  }

  function setView({ pan, zoom }) {
    if (pan && typeof pan.x === "number" && typeof pan.y === "number") {
      state.pan.x = pan.x;
      state.pan.y = pan.y;
    }
    if (typeof zoom === "number") {
      state.zoom = clamp(zoom, zoomMin, zoomMax);
    }
    applyTransform();
  }

  // main.js expects this name
  function setCamera({ x, y, zoom }) {
    setView({
      pan: {
        x: typeof x === "number" ? x : state.pan.x,
        y: typeof y === "number" ? y : state.pan.y
      },
      zoom: typeof zoom === "number" ? zoom : state.zoom
    });
  }

  function zoomAboutPoint(newZoom, screenX, screenY) {
    const oldZoom = state.zoom;
    const z = clamp(newZoom, zoomMin, zoomMax);
    if (z === oldZoom) return;

    const worldX = (screenX - state.pan.x) / oldZoom;
    const worldY = (screenY - state.pan.y) / oldZoom;

    state.zoom = z;

    state.pan.x = screenX - worldX * z;
    state.pan.y = screenY - worldY * z;
  }

  function getCanvasLocalXY(clientX, clientY) {
    const r = canvasEl.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  }

  function animateTo({
    pan,
    zoom,
    duration = PAN_ZOOM_CONFIG.animationMs,
    easing = easeInOutCubic,
    lock = true,
    onDone
  }) {
    cancelAnimation();

    const startPan = { x: state.pan.x, y: state.pan.y };
    const startZoom = state.zoom;

    const endPan = {
      x: typeof pan?.x === "number" ? pan.x : startPan.x,
      y: typeof pan?.y === "number" ? pan.y : startPan.y
    };
    const endZoom =
      typeof zoom === "number" ? clamp(zoom, zoomMin, zoomMax) : startZoom;

    const t0 = performance.now();
    if (lock) setEnabled(false);

    function tick(now) {
      const raw = (now - t0) / Math.max(1, duration);
      const t = raw >= 1 ? 1 : raw;
      const k = easing(t);

      state.pan.x = startPan.x + (endPan.x - startPan.x) * k;
      state.pan.y = startPan.y + (endPan.y - startPan.y) * k;
      state.zoom = startZoom + (endZoom - startZoom) * k;

      applyTransform();

      if (t < 1) {
        animRaf = requestAnimationFrame(tick);
      } else {
        animRaf = null;
        if (lock) setEnabled(true);
        onDone?.();
      }
    }

    animRaf = requestAnimationFrame(tick);
  }

  function zoomBy(factor, screenX = canvasEl.clientWidth / 2, screenY = canvasEl.clientHeight / 2) {
    cancelAnimation();
    zoomAboutPoint(state.zoom * factor, screenX, screenY);
    applyTransform();
  }

  // -----------------------------
  // Mouse
  // -----------------------------
  canvasEl.addEventListener("pointerdown", (e) => {
    if (!enabled) return;
    if (e.button !== 0) return;
    if (e.target.closest("button")) return;
    if (e.target.closest(".square")) return;
    if (e.target.closest(".text-box")) return;
    if (e.target.closest(".canvas-image")) return;
    if (e.target.closest(".modal, .modal-overlay")) return;

    cancelAnimation();
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvasEl.setPointerCapture?.(e.pointerId);
    isDragging = pointers.size === 1;
    dragStart = {
      x: e.clientX,
      y: e.clientY,
      panX: state.pan.x,
      panY: state.pan.y
    };
    if (pointers.size === 2) pinchStart = getPinchState();
  });

  canvasEl.addEventListener("pointermove", (e) => {
    if (!enabled) return;
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinchStart) {
      const now = getPinchState();
      zoomAboutPoint(pinchStart.zoom * now.distance / pinchStart.distance, now.x, now.y);
    } else if (isDragging) {
      state.pan.x = dragStart.panX + e.clientX - dragStart.x;
      state.pan.y = dragStart.panY + e.clientY - dragStart.y;
    }
    applyTransform();
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    isDragging = false;
    pinchStart = null;
  }
  canvasEl.addEventListener("pointerup", endPointer);
  canvasEl.addEventListener("pointercancel", endPointer);

  function getPinchState() {
    const [a, b] = [...pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: state.zoom };
  }

  canvasEl.addEventListener(
    "wheel",
    (e) => {
      if (!enabled) return;
      e.preventDefault();

      cancelAnimation();
      const local = getCanvasLocalXY(e.clientX, e.clientY);
      zoomAboutPoint(state.zoom * Math.exp(-e.deltaY * 0.0015), local.x, local.y);
      applyTransform();
    },
    { passive: false }
  );

  // Ensure state respects limits on init
  state.zoom = clamp(state.zoom, zoomMin, zoomMax);
  applyTransform();

  return {
    applyTransform,
    setEnabled,
    setZoomLimits,
    setView,
    setCamera,
    animateTo,
    cancelAnimation,
    zoomBy,
    getCamera: () => ({ x: state.pan.x, y: state.pan.y, zoom: state.zoom }),
    onChange: listener => { changeListeners.add(listener); return () => changeListeners.delete(listener); }
  };
}
