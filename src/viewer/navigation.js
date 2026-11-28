import { CANVAS_INTRO_CONFIG, CAMERA_CONFIG } from "../config.js";
import { getNodeChildren, getNodeChildSets, makeColumnId } from "../tree/childrenModel.js";

export function createViewerNavigation({ state, panzoom, getLayout, onOpenNode }) {
  const nav = document.getElementById("week-nav");
  const controls = document.getElementById("canvas-controls");
  const list = document.getElementById("mobile-list");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let activeRoot = "intro";

  const roots = () => state.roots.filter((id) => state.nodes[id]?.kind !== "star");
  const shortLabel = (id, i) => state.nodes[id]?.title?.startsWith("Midterm") ? "Midterm" : `W${i + 1}`;

  function rootAnchor(rootId) {
    const node = state.nodes[rootId];
    const setId = getNodeChildSets(node)[0]?.id || "default";
    return getLayout()?.pos?.[makeColumnId(rootId, setId)] || null;
  }

  function targetFor(key, fit = false) {
    if (key === "intro") return { ...CAMERA_CONFIG.pointB, zoom: CAMERA_CONFIG.viewer.endZoom };
    const p = rootAnchor(key);
    if (!p) return null;
    const zoom = fit ? Math.min(1.25, Math.max(.78, innerHeight / 720)) : 1.16;
    return { x: Math.max(220, innerWidth * .24) - p.x * zoom, y: innerHeight * .34 - p.centerY * zoom, zoom };
  }

  function go(key, fit = false) {
    const target = targetFor(key, fit);
    if (!target) return;
    activeRoot = key;
    updateActive();
    panzoom.animateTo({ pan: { x: target.x, y: target.y }, zoom: target.zoom,
      duration: reduced.matches ? 0 : 750, lock: false });
  }

  function updateActive() {
    nav.querySelectorAll("button[data-target]").forEach((b) => {
      const active = b.dataset.target === activeRoot;
      b.classList.toggle("is-active", active);
      if (active) b.setAttribute("aria-current", "location"); else b.removeAttribute("aria-current");
    });
    document.querySelectorAll(".root-title").forEach((el) => el.classList.toggle("is-active", el.dataset.rootId === activeRoot));
  }

  function renderNav() {
    nav.innerHTML = `<button class="week-menu-toggle" aria-expanded="false">Sections</button><div class="week-nav-items"></div>`;
    const items = nav.querySelector(".week-nav-items");
    [["intro", "Intro"], ...roots().map((id, i) => [id, shortLabel(id, i)])].forEach(([id, label]) => {
      const b = document.createElement("button"); b.type = "button"; b.dataset.target = id; b.textContent = label;
      b.addEventListener("click", () => { go(id); nav.classList.remove("is-open"); nav.querySelector(".week-menu-toggle").setAttribute("aria-expanded", "false"); });
      items.appendChild(b);
    });
    nav.querySelector(".week-menu-toggle").addEventListener("click", (e) => {
      const open = nav.classList.toggle("is-open"); e.currentTarget.setAttribute("aria-expanded", String(open));
    });
    updateActive();
  }

  function allBounds() {
    const layout = getLayout();
    const points = Object.values(layout?.pos || {});
    if (!points.length) return null;
    const pad = 180, minX = Math.min(...points.map(p => p.x)) - pad, maxX = Math.max(...points.map(p => p.x)) + 360;
    const minY = Math.min(...points.map(p => p.yTop)) - pad, maxY = Math.max(...points.map(p => p.yTop)) + 360;
    const zoom = Math.min((innerWidth - 100) / (maxX - minX), (innerHeight - 100) / (maxY - minY));
    return { x: (innerWidth - (maxX - minX) * zoom) / 2 - minX * zoom,
      y: (innerHeight - (maxY - minY) * zoom) / 2 - minY * zoom, zoom };
  }

  function renderControls() {
    const specs = [
      ["+", "Zoom in", () => panzoom.zoomBy(1.2)], ["−", "Zoom out", () => panzoom.zoomBy(1 / 1.2)],
      ["◎", "Fit current week", () => go(activeRoot === "intro" ? roots()[0] : activeRoot, true)],
      ["▣", "Fit all", () => { const t = allBounds(); if (t) panzoom.animateTo({ pan: t, zoom: t.zoom, duration: reduced.matches ? 0 : 900, lock: false }); }],
      ["⌂", "Reset to introduction", () => go("intro")]
    ];
    controls.innerHTML = "";
    specs.forEach(([text, label, fn]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = text; b.setAttribute("aria-label", label); b.title = label; b.addEventListener("click", fn); controls.appendChild(b); });
  }

  function renderList() {
    list.innerHTML = `<header><p>the Nature of Code</p><h1>Experiments by week</h1><button type="button" class="open-map">Open map view</button></header>`;
    list.querySelector(".open-map").addEventListener("click", () => document.body.classList.add("force-map"));
    roots().forEach((rootId, i) => {
      const details = document.createElement("details"); details.open = i === 0;
      const summary = document.createElement("summary"); summary.textContent = state.nodes[rootId].title || shortLabel(rootId, i); details.appendChild(summary);
      const cards = document.createElement("div"); cards.className = "mobile-cards";
      const seen = new Set();
      const visit = id => { if (seen.has(id)) return; seen.add(id); const n = state.nodes[id]; if (!n) return;
        if (n.kind !== "root" && n.kind !== "star") {
          const b = document.createElement("button"); b.type = "button"; b.className = "mobile-card";
          b.innerHTML = `${n.thumbnailPath ? `<img src="${n.thumbnailPath}" alt="">` : ""}<span><strong>${escapeHtml(n.title || n.label || id)}</strong>${n.description ? `<small>${escapeHtml(n.description)}</small>` : ""}${n.starredId ? `<em>★ Featured outcome</em>` : ""}</span>`;
          b.setAttribute("aria-label", `Open ${n.title || n.label || id}`); b.addEventListener("click", () => onOpenNode(id)); cards.appendChild(b);
        }
        getNodeChildren(n).forEach(visit);
      };
      getNodeChildren(state.nodes[rootId]).forEach(visit); details.appendChild(cards); list.appendChild(details);
    });
  }

  renderNav(); renderControls(); renderList();
  panzoom.onChange(cam => {
    const worldY = (innerHeight / 2 - cam.y) / cam.zoom;
    const candidates = roots().map(id => ({ id, p: rootAnchor(id) })).filter(v => v.p);
    const nearest = candidates.sort((a, b) => Math.abs(a.p.centerY - worldY) - Math.abs(b.p.centerY - worldY))[0];
    const introDistance = Math.abs(CANVAS_INTRO_CONFIG.body.y - worldY);
    const next = nearest && Math.abs(nearest.p.centerY - worldY) < introDistance ? nearest.id : "intro";
    if (next !== activeRoot) { activeRoot = next; updateActive(); }
  });
  window.addEventListener("resize", () => updateActive());
  return { go, refresh: () => { renderNav(); renderList(); }, updateActive };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}
