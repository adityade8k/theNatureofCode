/**
 * Modal shell manager.
 *
 * - Creates a modal in #modal-root
 * - Mounts a "panel" inside it (panel provides DOM + behavior)
 * - open/close lifecycle
 *
 * Panel contract:
 *   const panel = createPanel({ mode, nodeId, getNodeDraft, setNodeDraft, onRequestClose })
 *   panel.el -> root element to mount into modal-body
 *   panel.onOpen?.()
 *   panel.onClose?.()
 */

export function createModalManager({ modalRootEl }) {
  const modalEl = document.createElement("div");
  modalEl.className = "modal";
  modalEl.innerHTML = `
    <div class="modal-body" id="modal-body"></div>
    <div class="modal-footer" id="modal-footer"></div>
  `;

  modalRootEl.appendChild(modalEl);

  const bodyEl = modalEl.querySelector("#modal-body");
  const footerEl = modalEl.querySelector("#modal-footer");

  let currentPanel = null;
  let returnFocusEl = null;

  function openModal({ panel, footerContent }) {
    returnFocusEl = document.activeElement;
    // cleanup old
    if (currentPanel?.onClose) currentPanel.onClose();
    currentPanel = null;
    bodyEl.innerHTML = "";
    footerEl.innerHTML = "";

    // body
    currentPanel = panel;
    if (panel?.el) bodyEl.appendChild(panel.el);

    // footer
    if (footerContent) {
      if (typeof footerContent === "string") footerEl.innerHTML = footerContent;
      else footerEl.appendChild(footerContent);
    }

    // open
    modalEl.classList.add("open");
    modalEl.setAttribute("role", "dialog");
    modalEl.setAttribute("aria-modal", "true");

    // call hook
    if (currentPanel?.onOpen) currentPanel.onOpen();
    requestAnimationFrame(() => modalEl.querySelector("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")?.focus());
  }

  function closeModal() {
    if (!modalEl.classList.contains("open")) return;

    modalEl.classList.remove("open");

    if (currentPanel?.onClose) currentPanel.onClose();
    currentPanel = null;

    bodyEl.innerHTML = "";
    footerEl.innerHTML = "";
    returnFocusEl?.focus?.();
  }

  // Escape to close (panel may also close itself)
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modalEl.classList.contains("open")) {
      closeModal();
    }
    if (e.key === "Tab" && modalEl.classList.contains("open")) {
      const items = [...modalEl.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")].filter(el => !el.disabled);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  return { openModal, closeModal, modalEl, bodyEl, footerEl };
}
