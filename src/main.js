// src/main.js
import { renderScene } from "./tree/renderScene.js";
import { attachPanZoom } from "./tree/interactions.js";
import { normalizeStarRoots } from "./tree/starRoots.js";
import {
  enforceSingleParentInvariant,
  getNodeChildren
} from "./tree/childrenModel.js";

import { createModalManager } from "./modal/modal.js";
import { createViewerPanel } from "./modal/viewerPanel.js";

import { CAMERA_CONFIG } from "./config.js";
import { CANVAS_INTRO_CONFIG } from "./config.js";
import { createViewerNavigation } from "./viewer/navigation.js";

// DOM
const canvasEl = document.getElementById("canvas");
const viewportEl = document.getElementById("viewport");
const wiresEl = document.getElementById("wires");

// Viewer state (read-only)
const state = {
  roots: [],
  nodes: {},
  textBoxes: [],
  canvasImages: [],
  pan: { x: CAMERA_CONFIG.pointA.x, y: CAMERA_CONFIG.pointA.y },
  zoom: CAMERA_CONFIG.viewer.startZoom
};

// Pan/zoom
const panzoom = attachPanZoom({
  canvasEl,
  viewportEl,
  wiresEl,
  state,
  minZoom: CAMERA_CONFIG.zoomLimits.min,
  maxZoom: CAMERA_CONFIG.zoomLimits.max
});

// Modal root for viewer
const modalRootEl = document.createElement("div");
modalRootEl.id = "modal-root";
document.body.appendChild(modalRootEl);

// Modal manager
const modal = createModalManager({ modalRootEl });
let currentLayout = null;

// One stable click handler survives every world re-render.
canvasEl.addEventListener("click", (event) => {
  const tile = event.target.closest(".tile-stack[data-node-id]");
  if (!tile || !canvasEl.contains(tile)) return;
  if (!event.target.closest(".square") || event.target.closest(".star-square")) return;
  event.preventDefault();
  event.stopPropagation();
  onNodeClick(tile.dataset.nodeId);
});

// Boot
await loadStateFromJson();
render();
const viewerNavigation = createViewerNavigation({ state, panzoom, getLayout: () => currentLayout, onOpenNode: onNodeClick });
setupOverlays();

// Intro animation (viewer only)
let introActive = true;
panzoom.setZoomLimits(CAMERA_CONFIG.zoomLimits.min, CAMERA_CONFIG.zoomLimits.max);
panzoom.setCamera({
  x: CAMERA_CONFIG.pointA.x,
  y: CAMERA_CONFIG.pointA.y,
  zoom: CAMERA_CONFIG.viewer.startZoom
});
render();

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const introTarget = {
  ...CAMERA_CONFIG.pointB,
  zoom: CAMERA_CONFIG.viewer.endZoom
};
const cancelIntro = () => { if (!introActive) return; introActive = false; panzoom.cancelAnimation(); panzoom.setEnabled(true); };
["pointerdown", "wheel", "touchstart"].forEach(type => canvasEl.addEventListener(type, cancelIntro, { once: true, passive: true }));
window.addEventListener("keydown", cancelIntro, { once: true });

if (reducedMotion) {
  panzoom.setCamera(introTarget);
  introActive = false;
} else animateCamera({
  from: {
    x: CAMERA_CONFIG.pointA.x,
    y: CAMERA_CONFIG.pointA.y,
    zoom: CAMERA_CONFIG.viewer.startZoom
  },
  to: {
    ...introTarget
  },
  durationMs: CAMERA_CONFIG.viewer.introMs,
  onUpdate: (cam) => {
    panzoom.setCamera(cam);
    // Layout doesn't change during camera tween; transform only.
    panzoom.applyTransform();
  },
  onDone: () => {
    // Snap to exact end values (avoid tiny float drift)
    panzoom.setCamera(introTarget);
    introActive = false;
    panzoom.setEnabled(true);
  }
});

// -----------------------------
// Rendering
// -----------------------------
function render() {
  currentLayout = renderScene({
    state,
    viewportEl,
    wiresEl,
    mode: "viewer",
    onNodeClick,
    getFilesForNode: (id) => state.nodes[id]?.files || {}
  });

  panzoom.applyTransform();
}

function setupOverlays() {
  const help = document.getElementById("help-cue");
  document.getElementById("help-close").addEventListener("click", () => { help.hidden = true; });
  const overlay = document.getElementById("about-overlay");
  const copy = document.getElementById("about-copy");
  const close = document.getElementById("about-close");
  let returnFocus = null;
  renderRichText(copy, CANVAS_INTRO_CONFIG.about.text, CANVAS_INTRO_CONFIG.about.links);
  const closeAbout = () => { if (overlay.hidden) return; overlay.hidden = true; returnFocus?.focus(); };
  window.addEventListener("open-about", () => { returnFocus = document.activeElement; overlay.hidden = false; close.focus(); });
  close.addEventListener("click", closeAbout);
  overlay.addEventListener("click", e => { if (e.target === overlay) closeAbout(); });
  window.addEventListener("keydown", e => { if (e.key === "Escape") closeAbout(); });
}

function renderRichText(el, text, links) {
  el.textContent = text;
  for (const link of links || []) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const i = node.nodeValue.indexOf(link.text); if (i < 0) continue;
      const a = document.createElement("a"); a.href = link.href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = link.text;
      node.parentNode.insertBefore(document.createTextNode(node.nodeValue.slice(0, i)), node);
      node.parentNode.insertBefore(a, node); node.nodeValue = node.nodeValue.slice(i + link.text.length); break;
    }
  }
}

// -----------------------------
// Viewer interactions
// -----------------------------
function onNodeClick(nodeId) {
  const n = state.nodes[nodeId];
  if (!n) return;

  // ⭐ Star tiles should do nothing on click
  if (n.kind === "star") return;

  const panel = createViewerPanel({
    nodeId,
    getNode: (id) => state.nodes[id],
    onRequestClose: () => modal.closeModal()
  });

  modal.openModal({
    panel,
    footerContent: panel.footerEl
  });
}

// -----------------------------
// Load JSON (static)
// -----------------------------
async function loadStateFromJson() {
  const res = await fetch("/data/sketches.json");
  if (!res.ok) throw new Error("Failed to load /data/sketches.json");

  const data = await res.json();

  state.roots = Array.isArray(data.roots) ? data.roots : [];
  state.nodes = data.nodes || {};

  // normalize expandedChildren arrays -> Sets for layout
  for (const node of Object.values(state.nodes)) {
    node.expandedChildren = new Set(
      Array.isArray(node.expandedChildren) ? node.expandedChildren : []
    );

    node.kind = node.kind || "normal";
    node.title = node.title || "";
    node.description = node.description || "";
    node.thumbnailPath = node.thumbnailPath || "";

    // Star refs may not have files; keep as {} safely
    node.files = node.files || {};
    node.sourceId = node.sourceId || "";
    node.starredId = node.starredId || "";
  }

  // Supports new childSets while enforcing one-parent-per-child globally.
  enforceSingleParentInvariant(state);

  // Keep expanded children valid after dedupe/normalization.
  for (const node of Object.values(state.nodes)) {
    const visibleChildren = new Set(getNodeChildren(node));
    node.expandedChildren = new Set(
      [...node.expandedChildren].filter((childId) => visibleChildren.has(childId))
    );
  }

  normalizeStarRoots(state);

  await loadTextBoxesFromJson();
  await loadCanvasImagesFromJson();
}

async function loadTextBoxesFromJson() {
  try {
    const res = await fetch("/data/textboxes.json");
    if (!res.ok) {
      state.textBoxes = [];
      return;
    }
    const data = await res.json();
    state.textBoxes = Array.isArray(data.textBoxes) ? data.textBoxes : [];
  } catch (_) {
    state.textBoxes = [];
  }
}

async function loadCanvasImagesFromJson() {
  try {
    const res = await fetch("/data/canvas-images.json");
    if (!res.ok) {
      state.canvasImages = [];
      return;
    }
    const data = await res.json();
    state.canvasImages = Array.isArray(data.images) ? data.images : [];
  } catch (_) {
    state.canvasImages = [];
  }
}

// -----------------------------
// Camera tween helper
// -----------------------------
function animateCamera({ from, to, durationMs, onUpdate, onDone }) {
  const t0 = performance.now();

  const ease = (t) => t * t * (3 - 2 * t); // smoothstep

  function frame(now) {
    if (!introActive) return;
    const raw = (now - t0) / durationMs;
    const t = Math.max(0, Math.min(1, raw));
    const k = ease(t);

    onUpdate({
      x: lerp(from.x, to.x, k),
      y: lerp(from.y, to.y, k),
      zoom: lerp(from.zoom, to.zoom, k)
    });

    if (t < 1) requestAnimationFrame(frame);
    else onDone?.();
  }

  requestAnimationFrame(frame);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}
