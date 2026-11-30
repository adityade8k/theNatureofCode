/**
 * p5 Runner in an iframe using srcdoc.
 *
 * Goals:
 * 1) If user provides index.html, preview should show the FULL HTML page (like p5 web editor).
 * 2) Thumbnail capture + hover preview MUST still work reliably.
 * 3) Fullscreen canvas styling should ONLY apply to our fallback shell, not user HTML layouts.
 *
 * New:
 * - fitToFrame (opt-in): used ONLY for starred hover tiles so the canvas fits the tile.
 */

export function createP5Runner({ iframeEl, fitToFrame = false, previewOrigin = null, runtimeUrls = null, uploadedUrls = {} }) {
  let thumbHandlers = new Set();
  let errorHandlers = new Set();
  let consoleHandlers = new Set();
  let canvasDimHandlers = new Set();
  let pendingDocument = null;

  function run({ nodeId, files }) {
    let html = buildSrcdoc({ nodeId, files: files || {}, fitToFrame, uploadedUrls });
    if (runtimeUrls) {
      html = html.replace(/(<script\b[^>]*?\bsrc=["'])(?:https:\/\/cdn\.jsdelivr\.net\/npm\/p5@1\.9\.0\/lib\/|https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/p5\.js\/1\.9\.0\/(?:addons\/)?)(p5(?:\.sound)?\.min\.js)(["'])/gi,
        (original,start,name,end)=>runtimeUrls[name] ? start+runtimeUrls[name]+end : original);
    }
    if (previewOrigin) {
      pendingDocument = html;
      iframeEl.src = previewOrigin + '/frame';
    } else {
      iframeEl.srcdoc = html;
    }
  }

  function requestThumbnail(nonce = null) {
    try {
      iframeEl.contentWindow?.postMessage({ type: "REQ_THUMB", nonce }, "*");
    } catch (_) {}
  }

  function pause() {
    try {
      iframeEl.contentWindow?.postMessage({ type: "P5_PAUSE" }, "*");
    } catch (_) {}
  }

  function resume() {
    try {
      iframeEl.contentWindow?.postMessage({ type: "P5_RESUME" }, "*");
    } catch (_) {}
  }

  function setScale(scale = 1) {
    try {
      iframeEl.contentWindow?.postMessage({ type: "P5_SET_SCALE", scale }, "*");
    } catch (_) {}
  }

  function onThumb(fn) {
    thumbHandlers.add(fn);
    return () => thumbHandlers.delete(fn);
  }

  function onError(fn) {
    errorHandlers.add(fn);
    return () => errorHandlers.delete(fn);
  }

  function onConsole(fn) {
    consoleHandlers.add(fn);
    return () => consoleHandlers.delete(fn);
  }

  function onCanvasDim(fn) {
    canvasDimHandlers.add(fn);
    return () => canvasDimHandlers.delete(fn);
  }

  function handleMessage(ev) {
    if (ev.source !== iframeEl.contentWindow) return;
    const msg = ev.data;
    if (!msg || typeof msg !== "object") return;
    if (pendingDocument && ev.origin === previewOrigin && msg.type === 'P5_FRAME_READY') {
      ev.source.postMessage({type:'P5_DOCUMENT', html:pendingDocument}, previewOrigin);
      pendingDocument = null;
      return;
    }

    if (msg.type === "P5_THUMB") {
      for (const fn of thumbHandlers) fn(msg.nodeId, msg.dataUrl, msg.nonce ?? null);
    }

    if (msg.type === "P5_THUMB_ERR") {
      for (const fn of errorHandlers) fn(msg.nodeId, msg.error, msg.nonce ?? null);
    }

    if (msg.type === "CONSOLE_LOG" || msg.type === "CONSOLE_WARN" || msg.type === "CONSOLE_ERROR") {
      const level = msg.type.replace("CONSOLE_", "").toLowerCase();
      for (const fn of consoleHandlers) {
        fn({ level, args: msg.args || [], location: msg.location || null });
      }
    }

    if (msg.type === "P5_CANVAS_DIM") {
      for (const fn of canvasDimHandlers) {
        fn(msg.nodeId, msg.width, msg.height, msg.cssWidth, msg.cssHeight);
      }
    }
  }

  window.addEventListener("message", handleMessage);

  function destroy() {
    window.removeEventListener("message", handleMessage);
    thumbHandlers.clear();
    errorHandlers.clear();
    consoleHandlers.clear();
    canvasDimHandlers.clear();
  }

  return {
    run,
    requestThumbnail,
    pause,
    resume,
    setScale,
    onThumb,
    onError,
    onConsole,
    onCanvasDim,
    destroy
  };
}

/* -------------------------------------------------- */
/* iframe srcdoc builder */
/* -------------------------------------------------- */

function buildSrcdoc({ nodeId, files, fitToFrame = false, uploadedUrls }) {
  const cssText = buildCss(files, fitToFrame);
  const userHtml = files["index.html"];

  if (typeof userHtml === "string" && userHtml.trim()) {
    return buildFromUserIndexHtml({ nodeId, indexHtml: userHtml, cssText, files, fitToFrame, uploadedUrls });
  }

  return buildFallbackShell({ nodeId, cssText, files });
}

function buildCss(files, fitToFrame) {
  // IMPORTANT:
  // - Only fullscreen-canvas rules apply to fallback shell (.__p5runner)
  // - User-provided index.html pages should render their own layout normally.
  // - Fit-to-frame mode is opt-in and only applies when we add __p5fit to html/body.
  const parts = [
    `
html.__p5runner, body.__p5runner {
  width:100%;
  height:100%;
  margin:0;
  background:#000;
  overflow:hidden;
}

/* Only stretch canvas in fallback mode */
body.__p5runner canvas {
  width:100% !important;
  height:100% !important;
  display:block;
}

/* Fit-to-frame mode (used by starred hover tiles).
   Applied only when we add the __p5fit class to html/body in the srcdoc. */
html.__p5fit, body.__p5fit {
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  background: #000;
  overflow: hidden;
  position: relative;
  box-sizing: border-box;
}

/* Force the primary canvas to fill the iframe perfectly */
body.__p5fit {
  display: flex;
  align-items: center;
  justify-content: center;
}

body.__p5fit canvas {
  width: 100% !important;
  height: 100% !important;
  max-width: 100% !important;
  max-height: 100% !important;
  display: block !important;
  object-fit: contain;
  margin: 0 !important;
  padding: 0 !important;
  position: absolute;
  top: 0;
  left: 0;
}

/* For starred tiles, let canvas be natural size (no fit-to-frame) */
html:not(.__p5fit) body:not(.__p5fit) {
  margin: 0;
  padding: 0;
  background: #000;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 100vh;
}

html:not(.__p5fit) body:not(.__p5fit) canvas {
  display: block;
  margin: 0 auto;
}
`
  ];

  for (const [p, c] of Object.entries(files)) {
    if (p.endsWith(".css")) parts.push(`/* ${p} */\n${c}`);
  }

  return parts.join("\n");
}

function countLines(s) {
  if (!s || typeof s !== "string") return 0;
  return (s.match(/\n/g) || []).length + 1;
}

function buildJsBlocksWithMap(files) {
  const paths = Object.keys(files).filter(p => p.endsWith(".js"));
  const ordered = paths.includes("sketch.js")
    ? [...paths.filter(p => p !== "sketch.js"), "sketch.js"]
    : paths;

  const blocks = ordered.map((p) => {
    const raw = files[p] || "";
    const escaped = raw.replace(/<\/script>/gi, '<\\/script>');
    return { html: `<script>${escaped}\n//# sourceURL=${p}\n</script>`, file: p };
  });

  return { blocks };
}

function buildJsBlocks(files) {
  const { blocks } = buildJsBlocksWithMap(files);
  return blocks.map((b) => b.html).join("\n");
}

function buildConsoleInterceptionScript() {
  // Console interception must run FIRST, before any user scripts
  // This ensures all console.log calls are captured
  return `
<script>
(function(){
  // Intercept console methods IMMEDIATELY (before any user scripts run)
  const originalLog = console.log;
  const originalWarn = console.warn;
  const originalError = console.error;

  function extractLocation(stack) {
    if (!stack || typeof stack !== "string") return null;
    const lines = stack.split("\\n").slice(1);
    for (const line of lines) {
      if (line.includes("sendConsole") || line.includes("console.") || line.includes("buildConsoleInterceptionScript")) {
        continue;
      }
      const match = line.match(/\\(?([^()]+):(\\d+):(\\d+)\\)?$/);
      if (match) {
        return {
          file: match[1],
          line: Number(match[2]),
          column: Number(match[3])
        };
      }
    }
    return null;
  }

  function sendConsole(level, args, location) {
    try {
      parent.postMessage({
        type: "CONSOLE_" + level.toUpperCase(),
        location: location || null,
        args: Array.from(args).map(arg => {
          if (typeof arg === "object" && arg !== null) {
            try {
              return JSON.stringify(arg, null, 2);
            } catch {
              return String(arg);
            }
          }
          return String(arg);
        })
      }, "*");
    } catch (e) {
      // Ignore errors
    }
  }

  console.log = function(...args) {
    originalLog.apply(console, args);
    sendConsole("log", args, extractLocation(new Error().stack));
  };

  console.warn = function(...args) {
    originalWarn.apply(console, args);
    sendConsole("warn", args, extractLocation(new Error().stack));
  };

  console.error = function(...args) {
    originalError.apply(console, args);
    sendConsole("error", args, extractLocation(new Error().stack));
  };

  function resolveLocation(filename, lineno, colno) {
    const map = window.__SRCDOC_LINE_MAP;
    if (map && lineno != null && (!filename || filename === "about:srcdoc" || String(filename).includes("srcdoc"))) {
      let best = null;
      for (const entry of map) {
        if (entry.startLine <= lineno) best = entry;
        else break;
      }
      if (best) {
        return { file: best.file, line: lineno - best.startLine + 1, column: colno };
      }
    }
    return { file: filename || "", line: lineno, column: colno };
  }

  window.addEventListener("error", (e) => {
    if (e.target && e.target.tagName === 'IMG') {
      const imgSrc = e.target.src || e.target.getAttribute('src') || 'unknown';
      sendConsole("error", ["Failed to load image: " + imgSrc], {
        file: imgSrc,
        line: e.lineno || null,
        column: e.colno || null
      });
    } else {
      const loc = resolveLocation(e.filename, e.lineno, e.colno);
      sendConsole("error", [e.message || String(e)], loc);
    }
  });

  // Catch unhandled promise rejections
  window.addEventListener("unhandledrejection", (e) => {
    const loc = extractLocation(e?.reason?.stack);
    sendConsole("error", ["Unhandled promise rejection:", e.reason], loc);
  });
})();
</script>`;
}

function buildThumbBridgeScript({ nodeId }) {
  // Reliable thumbnail sending:
  // - On REQ_THUMB, retry until canvas exists (p5 may not have created it yet)
  // - Always reply either P5_THUMB or P5_THUMB_ERR (so parent never hangs)
  return `
<script>
(function(){
  function findCanvas() {
    // p5 default canvas is just <canvas> appended to body; also allow multiple canvases
    const c = document.querySelector("canvas");
    return c || null;
  }

  function sendThumb(nonce) {
    const c = findCanvas();
    if (!c) {
      parent.postMessage({
        type: "P5_THUMB_ERR",
        nodeId: "${nodeId}",
        error: "No canvas found",
        nonce
      }, "*");
      return;
    }
    try {
      parent.postMessage({
        type: "P5_THUMB",
        nodeId: "${nodeId}",
        dataUrl: c.toDataURL("image/png"),
        nonce
      }, "*");
    } catch (e) {
      parent.postMessage({
        type: "P5_THUMB_ERR",
        nodeId: "${nodeId}",
        error: String(e),
        nonce
      }, "*");
    }
  }

  function sendCanvasDimensions() {
    const c = findCanvas();
    if (c) {
      const rect = c.getBoundingClientRect();
      parent.postMessage({
        type: "P5_CANVAS_DIM",
        nodeId: "${nodeId}",
        width: c.width,
        height: c.height,
        cssWidth: rect?.width || c.clientWidth || c.width,
        cssHeight: rect?.height || c.clientHeight || c.height
      }, "*");
    }
  }

  function sendThumbWhenReady(nonce) {
    // retry for up to ~1s (20 * 50ms)
    let tries = 0;
    const maxTries = 20;

    function tick() {
      const c = findCanvas();
      if (c) {
        // wait a frame so it has a chance to draw at least once
        requestAnimationFrame(() => {
          sendThumb(nonce);
          sendCanvasDimensions();
        });
        return;
      }
      tries++;
      if (tries >= maxTries) {
        parent.postMessage({
          type: "P5_THUMB_ERR",
          nodeId: "${nodeId}",
          error: "Canvas not created in time",
          nonce
        }, "*");
        return;
      }
      setTimeout(tick, 50);
    }

    tick();
  }

  // Send canvas dimensions when canvas is ready (for starred tiles)
  let dimsSent = false;
  function trySendCanvasDims() {
    const c = findCanvas();
    if (c && !dimsSent) {
      dimsSent = true;
      // Wait a frame to ensure canvas is fully initialized
      requestAnimationFrame(() => {
        sendCanvasDimensions();
      });
    }
  }
  
  // Try to send dimensions periodically until canvas is ready
  const dimsInterval = setInterval(() => {
    trySendCanvasDims();
    if (dimsSent) clearInterval(dimsInterval);
  }, 50);
  
  // Also try on window load
  if (document.readyState === "complete") {
    trySendCanvasDims();
  } else {
    window.addEventListener("load", trySendCanvasDims);
  }

  window.addEventListener("message", function(ev){
    const d = ev.data;
    if (!d || typeof d !== "object") return;

    if (d.type === "REQ_THUMB") {
      sendThumbWhenReady(d.nonce ?? null);
    }

    if (d.type === "P5_SET_SCALE") {
      const c = findCanvas();
      if (c) {
        const s = typeof d.scale === "number" && isFinite(d.scale) ? d.scale : 1;
        c.style.transformOrigin = "0 0";
        c.style.transform = "scale(" + s + ")";
      }
    }

    if (d.type === "P5_PAUSE" && window.noLoop) window.noLoop();
    if (d.type === "P5_RESUME" && window.loop) window.loop();
  });
})();
</script>
`;
}

function buildFromUserIndexHtml({ nodeId, indexHtml, cssText, files, fitToFrame = false, uploadedUrls }) {
  let html = indexHtml;

  // Ensure head/body exist
  if (!/<head/i.test(html)) html = html.replace(/<html[^>]*>/i, "$&<head></head>");
  if (!/<body/i.test(html)) html = html.replace(/<\/head>/i, "</head><body></body>");

  // CRITICAL: Inject console interception FIRST in <head> before any user scripts
  // This ensures console.log calls from scripts in <head> are captured
  html = html.replace(/<head[^>]*>/i, "$&" + buildConsoleInterceptionScript());

  // If requested, force-fit the sketch to the iframe (used by starred hover tiles).
  // This is opt-in so normal editor/viewer previews (p5 web-editor-like) are unaffected.
  if (fitToFrame) {
    html = addClassToTag(html, "html", "__p5fit");
    html = addClassToTag(html, "body", "__p5fit");
  }

  // Replace CSS links with inline styles
  html = html.replace(/<link[^>]*href=["']([^"']*\.css)["'][^>]*>/gi, (match, href) => {
    // Try exact path first, then filename only
    const cssContent = files[href] || files[href.split("/").pop()] || "";
    return cssContent ? `<style>${cssContent}</style>` : match;
  });

  // Replace JS script src with inline scripts (but preserve p5 CDN and handle uploaded files)
  // Use a more flexible regex that handles multi-line script tags
  html = html.replace(/<script([^>]*?)src=["']([^"']*\.js)["']([^>]*?)><\/script>/gis, (match, before, src, after) => {
    // Keep p5 CDN links and external URLs
    if (src.includes("cdn.jsdelivr.net") || src.includes("p5") || src.startsWith("http") || src.startsWith("//")) {
      return match;
    }
    
    // Normalize the path (remove leading slashes and trailing whitespace)
    const normalizedSrc = src.trim().replace(/^\/+/, "");
    const fileName = normalizedSrc.split("/").pop();
    
    // Try multiple path variations to find the file
    let jsContent = null;
    const possibleKeys = [
      normalizedSrc,
      src,
      fileName,
      src.trim(),
      `/${normalizedSrc}`,
      normalizedSrc.replace(/^\.\//, ""), // Remove ./ prefix if present
    ];
    
    for (const key of possibleKeys) {
      if (files[key] !== undefined) {
        jsContent = files[key];
        break;
      }
    }
    
    // Check if it's an uploaded file (starts with #UPLOADED_FILE#)
    if (typeof jsContent === 'string' && jsContent.startsWith('#UPLOADED_FILE#')) {
      const asset = jsContent.split('#')[2]?.split('/').pop();
      return asset ? `<script${before}src="${uploadedUrls[asset] || '/assets/'+encodeURIComponent(asset)}"${after}></script>` : match;
    }
    
    // Regular file - inline it
    if (jsContent && typeof jsContent === 'string' && !jsContent.startsWith('#UPLOADED_FILE#')) {
      // Escape </script> tags to prevent breaking HTML
      const escaped = jsContent.replace(/<\/script>/gi, '<\\/script>');
      const sourceUrl = normalizedSrc || fileName || "inline-script.js";
      return `<script>${escaped}\n//# sourceURL=${sourceUrl}\n</script>`;
    }
    
    // File not found - keep original (might be a runtime error, but don't break HTML)
    return match;
  });
  
  // Build list of uploaded files (files that start with #UPLOADED_FILE#)
  const uploadedFiles = [];
  for (const [logicalPath, content] of Object.entries(files)) {
    if (typeof content === 'string' && content.startsWith('#UPLOADED_FILE#')) {
      uploadedFiles.push(logicalPath);
      // Also add filename only
      const fileName = logicalPath.split('/').pop();
      if (fileName && fileName !== logicalPath) {
        uploadedFiles.push(fileName);
      }
    }
  }
  
  // Inject asset server that uses /file/ endpoint for all uploaded files
  // The /file/ endpoint will look up the mapping on the server
  // IMPORTANT: This must run BEFORE p5.js loads
  if (uploadedFiles.length > 0) {
    const uploadedFilesJson = JSON.stringify(uploadedFiles).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
    
    // Build asset mapping from files (logical name -> actual filename)
    const assetMapping = {};
    for (const [logicalPath, content] of Object.entries(files)) {
      if (typeof content === 'string' && content.startsWith('#UPLOADED_FILE#')) {
        const parts = content.split('#');
        if (parts.length >= 3) {
          const serverPath = parts[2].trim();
          const fileName = serverPath.startsWith('assets/') 
            ? serverPath.substring(7) 
            : serverPath.split('/').pop();
          const url=uploadedUrls[fileName] || '/assets/'+fileName.split('/').map(encodeURIComponent).join('/');
          assetMapping[logicalPath] = url;
          assetMapping[logicalPath.split('/').pop()] = url; // Also map by filename
        }
      }
    }
    const assetMappingJson = JSON.stringify(assetMapping).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
    
    const assetServerScript = `<script>
(function() {
  const uploadedFiles = ${uploadedFilesJson};
  const uploadedFilesSet = new Set(uploadedFiles);
  const assetMapping = ${assetMappingJson};
  
  // Check if a path is one of our uploaded files
  function isUploadedFile(path) {
    if (!path || typeof path !== 'string') return false;
    // Normalize path - remove leading slashes and /editor/ prefix
    // Use string methods instead of regex to avoid template literal issues
    let normalized = path;
    while (normalized.startsWith('/')) {
      normalized = normalized.substring(1);
    }
    if (normalized.startsWith('editor/')) {
      normalized = normalized.substring(7);
    }
    const fileName = normalized.split('/').pop();
    return uploadedFilesSet.has(normalized) || uploadedFilesSet.has(fileName) || uploadedFilesSet.has(path) || uploadedFilesSet.has(path.split('/').pop());
  }
  
  // The archive records the real filename alongside each logical sketch path.
  function normalizeToFilePath(path) {
    if (!path || typeof path !== 'string') return path;
    // Use string methods instead of regex to avoid template literal issues
    let normalized = path;
    while (normalized.startsWith('/')) {
      normalized = normalized.substring(1);
    }
    if (normalized.startsWith('editor/')) {
      normalized = normalized.substring(7);
    }
    
    return assetMapping[normalized] || assetMapping[normalized.split('/').pop()] || path;
  }
  
  // Override XMLHttpRequest to intercept all HTTP requests (p5 uses this for assets)
  const OriginalXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = function() {
    const xhr = new OriginalXHR();
    const originalOpen = xhr.open;
    xhr.open = function(method, url, ...args) {
      if (typeof url === 'string' && !url.startsWith('http') && !url.startsWith('data:') && !url.startsWith('/file/')) {
        if (isUploadedFile(url)) {
          url = normalizeToFilePath(url);
        }
      }
      return originalOpen.call(this, method, url, ...args);
    };
    return xhr;
  };
  
  // Override fetch for other asset loading
  const originalFetch = window.fetch;
  window.fetch = function(input, init) {
    if (typeof input === 'string' && !input.startsWith('http') && !input.startsWith('data:') && !input.startsWith('/file/')) {
      if (isUploadedFile(input)) {
        const filePath = normalizeToFilePath(input);
        return originalFetch.call(this, filePath, init);
      }
    }
    return originalFetch.apply(this, arguments);
  };
  
  // Override p5's loadImage - this is the main way p5 loads images
  // Set up the override immediately and also when p5 loads
  function setupLoadImageOverride() {
    if (typeof window.loadImage === 'function') {
      const originalLoadImage = window.loadImage;
      window.loadImage = function(path, successCallback, failureCallback) {
        if (isUploadedFile(path)) {
          const filePath = normalizeToFilePath(path);
          return originalLoadImage.call(this, filePath, successCallback, failureCallback);
        }
        return originalLoadImage.apply(this, arguments);
      };
      return true;
    }
    return false;
  }
  
  // Set up loadImage override immediately and also when p5 loads
  // This must happen BEFORE p5.js script runs
  window.__p5AssetOverride = setupLoadImageOverride;
  
  // Try to set up immediately (in case p5 is already loaded)
  setupLoadImageOverride();
  
  // Also intercept p5's internal image loading by overriding Image constructor
  // This catches images created before loadImage override is set up
  const OriginalImage = window.Image;
  window.Image = function(...args) {
    const img = new OriginalImage(...args);
    // Override src setter to intercept image paths
    let currentSrc = '';
    Object.defineProperty(img, 'src', {
      set: function(value) {
        currentSrc = value;
        if (typeof value === 'string' && isUploadedFile(value)) {
          value = normalizeToFilePath(value);
        }
        img.setAttribute('src', value);
      },
      get: function() {
        return currentSrc || img.getAttribute('src') || '';
      },
      configurable: true,
      enumerable: true
    });
    return img;
  };
  
  // Copy Image static properties
  Object.setPrototypeOf(window.Image, OriginalImage);
  Object.setPrototypeOf(window.Image.prototype, OriginalImage.prototype);
  
  // Fix existing img elements immediately
  function fixExistingImages() {
    document.querySelectorAll('img').forEach(function(img) {
      const src = img.getAttribute('src') || img.src;
      if (src && isUploadedFile(src)) {
        const filePath = normalizeToFilePath(src);
        if (img.src !== filePath && !img.src.includes('/file/')) {
          img.src = filePath;
        }
      }
    });
  }
  
  // Run immediately and also after DOM is ready
  fixExistingImages();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fixExistingImages);
  }
  
  // Also watch for new images
  if (window.MutationObserver) {
    const imgObserver = new MutationObserver(function(mutations) {
      mutations.forEach(function(mutation) {
        mutation.addedNodes.forEach(function(node) {
          if (node.nodeType === 1) {
            if (node.tagName === 'IMG') {
              const src = node.getAttribute('src') || node.src;
              if (src && isUploadedFile(src)) {
                node.src = normalizeToFilePath(src);
              }
            }
            const imgs = node.querySelectorAll && node.querySelectorAll('img');
            if (imgs) {
              imgs.forEach(function(img) {
                const src = img.getAttribute('src') || img.src;
                if (src && isUploadedFile(src)) {
                  img.src = normalizeToFilePath(src);
                }
              });
            }
          }
        });
      });
    });
    
    imgObserver.observe(document.body || document.documentElement, {
      childList: true,
      subtree: true
    });
  }
  
  // Run override immediately and also after p5 loads
  const runOverride = () => {
    if (window.__p5AssetOverride) {
      window.__p5AssetOverride();
    }
    // Also try to set up loadImage override immediately
    setupLoadImageOverride();
  };
  
  // Run immediately
  runOverride();
  
  // Also run after DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runOverride);
  } else {
    setTimeout(runOverride, 0);
  }
  
  // Also try to run when p5 is loaded (check more frequently at first)
  const checkP5 = setInterval(() => {
    if (window.loadImage && typeof window.loadImage === 'function') {
      if (setupLoadImageOverride()) {
        clearInterval(checkP5);
      }
    }
  }, 10);
  
  setTimeout(() => clearInterval(checkP5), 5000);
})();
</script>`;
    html = html.replace(/<\/head>/i, assetServerScript + "</head>");
  }

  // IMPORTANT: Only use files that are explicitly linked in HTML (like p5 web editor)
  // Do NOT inject CSS or JS files that aren't linked - this simulates a real directory structure

  // Inject: thumb bridge + p5 before </body>
  // Only add p5 if not already present (needed for thumb capture)
  if (!html.includes("p5.min.js") && !html.includes("p5.js")) {
  html = html.replace(
    /<\/body>/i,
    `
${buildThumbBridgeScript({ nodeId })}
<script src="https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js"></script>
</body>`
  );
  } else {
    html = html.replace(/<\/body>/i, `${buildThumbBridgeScript({ nodeId })}\n</body>`);
  }

  // Do NOT inject jsText or cssText automatically
  // Only files explicitly linked in HTML (via <link> or <script src>) are used
  // This matches the behavior of p5 web editor

  if(fitToFrame){
    const fit='<style>html,body{margin:0!important;width:100%!important;height:100%!important}body{display:grid!important;place-content:center;overflow:auto}main:has(canvas){display:contents}canvas{max-width:100vw!important;max-height:100vh!important;width:auto!important;height:auto!important;object-fit:contain}</style>';
    html=html.replace(/<\/head>/i,()=>fit+'</head>');
  }
  const lineMap = computeLineMapFromHtml(html);
  if (lineMap.length > 0) {
    html = html.replace(/<head([^>]*)>/i, "<head$1>" + buildLineMapScript(lineMap));
  }

  return html;
}

function addClassToTag(html, tagName, className) {
  // Adds className to the first <tagName ...> occurrence, preserving existing classes.
  const reTag = new RegExp(`<${tagName}([^>]*)>`, "i");
  const m = html.match(reTag);
  if (!m) return html;

  const attrs = m[1] || "";
  const hasClass = /\sclass\s*=\s*["'][^"']*["']/i.test(attrs);

  if (hasClass) {
    return html.replace(reTag, (full, a) => {
      return `<${tagName}${a.replace(/\sclass\s*=\s*["']([^"']*)["']/i, (m0, cls) => {
        const parts = String(cls).split(/\s+/).filter(Boolean);
        if (!parts.includes(className)) parts.push(className);
        return ` class="${parts.join(" ")}"`;
      })}>`;
    });
  }

  return html.replace(reTag, `<${tagName}${attrs} class="${className}">`);
}

function buildLineMapScript(lineMap) {
  if (!lineMap || lineMap.length === 0) return "";
  return `<script>window.__SRCDOC_LINE_MAP=${JSON.stringify(lineMap)};</script>`;
}

function computeLineMapFromHtml(html) {
  const lines = html.split("\n");
  const map = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const match = line.match(/\/\/#\s*sourceURL=(.+)/);
    if (match) {
      const file = match[1].trim();
      let j = i;
      while (j >= 0 && !/<\s*script[\s>]/i.test(lines[j])) j--;
      if (j >= 0) {
        map.push({ startLine: j + 2, file });
      }
    }
  }
  return map.sort((a, b) => a.startLine - b.startLine);
}

function buildFallbackShell({ nodeId, cssText, files }) {
  const { blocks } = buildJsBlocksWithMap(files);
  const prefix = `<!doctype html>
<html class="__p5runner">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<style>${cssText || ''}</style>
</head>
<body class="__p5runner">
${buildThumbBridgeScript({ nodeId })}
<script src="https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js"></script>
`;
  let lineMap = [];
  let currentLine = countLines(prefix);
  let html = prefix;
  for (const block of blocks) {
    lineMap.push({ startLine: currentLine, file: block.file });
    html += block.html;
    currentLine += countLines(block.html);
  }
  html += "\n</body>\n</html>";
  const lineMapScript = buildLineMapScript(lineMap);
  const consoleScript = buildConsoleInterceptionScript();
  html = html.replace("<head>", "<head>" + lineMapScript + consoleScript);
  return html;
}
