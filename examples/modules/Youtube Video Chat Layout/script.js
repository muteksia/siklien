(function () {
  "use strict";

  /* =========================================================
   * Configuration
   * ========================================================= */

  const OUTER_SELECTOR = "#player > #player-container-outer";
  const STYLE_ID = "ytvcl-fullscreen-style";
  const HANDLE_ID = "ytvcl-resize-handle";
  const HANDLE_SIZE = 10; // px
  const VAR_NAME = "--ytvcl-video-h"; // CSS variable holding the current panel height
  const VIDEO_RATIO = 16 / 9;
  const DRAG_CLASS = "ytvcl-dragging";
  const PLAYER_BG_CLASS = "ytvcl-player-bg";

  const CHAT_FRAME_ID = "chatframe";
  const CHAT_INNER_STYLE_ID = "ytvcl-chat-inner-style";
  const CHAT_INNER_CSS = `
    body > yt-live-chat-app {
      min-height: unset !important;
    }
  `;

  const STORAGE_KEY = "ytvcl-panel-height";

  // Supported YouTube layouts. The first one whose probe element exists wins.
  const TARGETS = [
    {
      // Full-bleed (theater-like) layout
      id: "#full-bleed-container",
      probe: "#full-bleed-container #movie_player",
      style: {
        position: "fixed",
        top: "0",
        "z-index": "999",
        display: "flex",
        "flex-direction": "column",
      },
      widenOuter: false,
    },
    {
      // Default layout
      id: "#player",
      probe: "#player #movie_player",
      style: {
        position: "fixed",
        top: "0",
        "z-index": "999",
        display: "flex",
        width: "100%",
        height: "50%",
        "flex-direction": "column",
        "justify-content": "center",
        "align-items": "center",
      },
      widenOuter: true,
    },
  ];

  /* =========================================================
   * Global styles
   * ========================================================= */

  const styleEl = document.createElement("style");
  styleEl.id = STYLE_ID;
  styleEl.textContent = `
    body { overflow: hidden !important; }

    /* Hide YouTube page chrome */
    #masthead,
    #cinematics-full-bleed-container,
    #cinematics-container { display: none !important; }

    /* Chat panel sits below the player and fills the rest of the screen */
    #chat {
      position: fixed !important;
      left: 0 !important;
      top: var(${VAR_NAME}, 0px) !important;
      width: 100% !important;
      height: calc(100% - var(${VAR_NAME}, 0px)) !important;
      z-index: 999 !important;
      margin: 0 !important;
      border: none !important;
      box-sizing: border-box !important;
      max-width: 100vw !important;
      min-height: unset !important;
    }

    #chat *,
    #chat iframe {
      box-sizing: border-box !important;
      max-width: 100% !important;
    }

    #chat iframe {
      width: 100% !important;
      height: 100% !important;
      max-height: 100% !important;
    }

    #player,
    #full-bleed-container {
      overflow: hidden !important;
      max-width: 100vw !important;
    }

    /* Background color matches the current theme */
    #player.${PLAYER_BG_CLASS}, 
    #chat {
      background-color: #ffffff !important;
    }

    html[dark] #player.${PLAYER_BG_CLASS},
    html[dark] #chat {
      background-color: #0f0f0f !important;
    }

    /* Drag handle between the player and the chat */
    #${HANDLE_ID} {
      position: fixed;
      left: 0;
      right: 0;
      top: max(0px, calc(var(${VAR_NAME}, 0px) - ${HANDLE_SIZE / 2}px));
      height: ${HANDLE_SIZE}px;
      cursor: row-resize;
      touch-action: none;
      z-index: 10000;
      background: rgba(255, 255, 255, 0.15);
      transition: background-color 0.12s ease;
    }

    #${HANDLE_ID}:hover,
    body.${DRAG_CLASS} #${HANDLE_ID} {
      background: rgba(255, 255, 255, 0.45);
    }

    body.${DRAG_CLASS},
    body.${DRAG_CLASS} * {
      cursor: row-resize !important;
      user-select: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(styleEl);

  /* =========================================================
   * Shared state
   * ========================================================= */

  const state = {
    cancelled: false,
    target: null, // element being resized (#player or #full-bleed-container)
    targetCfg: null, // matching entry from TARGETS
    targetOriginalStyle: null, // original inline style, restored on detach
    outer: null, // #player-container-outer (only used when widenOuter is true)
    outerOriginalStyle: null,
    handle: null, // drag handle element
    height: 0, // currently applied height (px)
    drag: null, // active drag: { pointerId, startY, startH }
    layoutRaf: 0, // requestAnimationFrame id for throttled layout
    pendingHeight: null, // latest requested height, applied on next frame
    checkQueued: false, // true when a target check is already scheduled
  };

  /* =========================================================
   * Chat iframe helpers
   * ========================================================= */

  function getChatFrame() {
    return document.getElementById(CHAT_FRAME_ID);
  }

  // Inject a small style into the chat iframe's document (same-origin only).
  function injectChatFrameStyle() {
    const frame = getChatFrame();
    if (!frame) return;

    let doc;
    try {
      doc = frame.contentDocument;
    } catch (_) {
      return; // cross-origin or not ready yet
    }
    if (!doc || !doc.head || doc.getElementById(CHAT_INNER_STYLE_ID)) return;

    const style = doc.createElement("style");
    style.id = CHAT_INNER_STYLE_ID;
    style.textContent = CHAT_INNER_CSS;
    doc.head.appendChild(style);
  }

  /* =========================================================
   * Layout
   * ========================================================= */

  function loadSavedHeight() {
    try {
      const v = parseFloat(localStorage.getItem(STORAGE_KEY));
      return Number.isFinite(v) ? v : null;
    } catch (_) {
      return null;
    }
  }

  function saveHeight(h) {
    try {
      localStorage.setItem(STORAGE_KEY, String(h));
    } catch (_) {
      // Storage not available (private mode or something), skip.
    }
  }

  function clampHeight(h) {
    return Math.round(Math.min(Math.max(h, 0), window.innerHeight));
  }

  // Width that keeps the 16:9 ratio for a given height, capped by the host width.
  function calcOuterWidth(h) {
    const host = document.querySelector("#player");
    const hostWidth = Math.min(
      host ? host.clientWidth : window.innerWidth,
      window.innerWidth,
    );
    const idealWidth = h * VIDEO_RATIO;
    return Math.floor(Math.max(Math.min(idealWidth, hostWidth), 0));
  }

  // Apply a new height to the player and update the CSS variable used by the chat.
  function applyHeight(rawHeight) {
    if (!state.target) return;

    const h = clampHeight(rawHeight);
    state.height = h;

    state.target.style.setProperty("height", `${h}px`, "important");
    document.documentElement.style.setProperty(VAR_NAME, `${h}px`);

    if (state.targetCfg?.widenOuter && state.outer) {
      const w = `${calcOuterWidth(h)}px`;
      state.outer.style.setProperty("min-width", "0", "important");
      state.outer.style.setProperty("width", w, "important");
      state.outer.style.setProperty("max-width", w, "important");
    }
  }

  // Apply the pending height (if any) and notify YouTube only when it actually changed.
  function flushPendingHeight() {
    if (state.pendingHeight === null) return;

    const prev = state.height;
    applyHeight(state.pendingHeight);
    state.pendingHeight = null;

    if (state.height !== prev) {
      window.dispatchEvent(new Event("resize"));
    }
  }

  // Throttle layout updates to one per animation frame while dragging.
  function scheduleHeight(rawHeight) {
    state.pendingHeight = rawHeight;
    if (state.layoutRaf) return;

    state.layoutRaf = requestAnimationFrame(() => {
      state.layoutRaf = 0;
      flushPendingHeight();
    });
  }

  function cancelPendingLayout() {
    if (state.layoutRaf) {
      cancelAnimationFrame(state.layoutRaf);
      state.layoutRaf = 0;
    }
    state.pendingHeight = null;
  }

  /* =========================================================
   * Drag handling
   * ========================================================= */

  function onPointerDown(e) {
    // Only the primary mouse button starts a drag.
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();

    state.drag = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startH: state.height,
    };
    state.handle.setPointerCapture(e.pointerId);
    document.body.classList.add(DRAG_CLASS);
  }

  function onPointerMove(e) {
    const drag = state.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;

    scheduleHeight(drag.startH + (e.clientY - drag.startY));
  }

  function onPointerUp(e) {
    const drag = state.drag;
    if (!drag || e.pointerId !== drag.pointerId) return;

    state.drag = null;
    if (state.handle?.hasPointerCapture(e.pointerId)) {
      state.handle.releasePointerCapture(e.pointerId);
    }
    document.body.classList.remove(DRAG_CLASS);

    // Apply the final height immediately instead of waiting for the next frame.
    if (state.layoutRaf) {
      cancelAnimationFrame(state.layoutRaf);
      state.layoutRaf = 0;
    }
    flushPendingHeight();

    // Save the last height for next use.
    saveHeight(state.height);
  }

  /* =========================================================
   * Attach / detach
   * ========================================================= */

  function attach(el, cfg) {
    state.target = el;
    state.targetCfg = cfg;
    state.targetOriginalStyle = el.getAttribute("style");

    // Apply the layout styles for this target.
    for (const [prop, value] of Object.entries(cfg.style)) {
      el.style.setProperty(prop, value, "important");
    }
    el.style.setProperty("max-height", "none", "important");
    el.style.setProperty("min-height", "0", "important");

    if (cfg.id === "#player") {
      el.classList.add(PLAYER_BG_CLASS);
    }

    if (cfg.widenOuter) {
      state.outer = document.querySelector(OUTER_SELECTOR);
      state.outerOriginalStyle = state.outer?.getAttribute("style") ?? null;
    }

    // Create the drag handle.
    const handle = document.createElement("div");
    handle.id = HANDLE_ID;
    handle.addEventListener("pointerdown", onPointerDown);
    handle.addEventListener("pointermove", onPointerMove);
    handle.addEventListener("pointerup", onPointerUp);
    handle.addEventListener("pointercancel", onPointerUp);
    document.body.appendChild(handle);
    state.handle = handle;

    const saved = loadSavedHeight();
    applyHeight(saved ?? el.getBoundingClientRect().height);
  }

  function restoreStyle(el, original) {
    if (!el) return;
    if (original === null) el.removeAttribute("style");
    else el.setAttribute("style", original);
  }

  function detach() {
    if (!state.target) return;

    if (state.drag) {
      state.drag = null;
      document.body.classList.remove(DRAG_CLASS);
    }
    cancelPendingLayout();

    state.handle?.remove();

    state.target.classList.remove(PLAYER_BG_CLASS);
    restoreStyle(state.target, state.targetOriginalStyle);
    restoreStyle(state.outer, state.outerOriginalStyle);

    document.documentElement.style.removeProperty(VAR_NAME);

    state.target = null;
    state.targetCfg = null;
    state.targetOriginalStyle = null;
    state.outer = null;
    state.outerOriginalStyle = null;
    state.handle = null;
    state.height = 0;

    window.dispatchEvent(new Event("resize"));
  }

  /* =========================================================
   * Target detection
   * ========================================================= */

  // Return the first layout whose probe element exists on the page.
  function findTarget() {
    for (const cfg of TARGETS) {
      if (!document.querySelector(cfg.probe)) continue;

      const el = document.querySelector(cfg.id);
      if (el) return { el, cfg };
    }
    return null;
  }

  function checkTarget() {
    state.checkQueued = false;
    if (state.cancelled) return;

    injectChatFrameStyle();

    // Re-inject the chat style whenever the chat iframe reloads.
    const chatFrame = getChatFrame();
    if (chatFrame && chatFrame.onload !== injectChatFrameStyle) {
      chatFrame.onload = injectChatFrameStyle;
    }

    const found = findTarget();

    if (!found) {
      detach();
      return;
    }

    // Re-attach only when the target element has changed.
    if (found.el !== state.target) {
      detach();
      attach(found.el, found.cfg);
    }
  }

  // Batch DOM mutations into one check per animation frame.
  const observer = new MutationObserver(() => {
    if (state.checkQueued || state.cancelled) return;

    state.checkQueued = true;
    requestAnimationFrame(checkTarget);
  });

  function onWindowResize() {
    if (state.target) applyHeight(state.height);
  }

  /* =========================================================
   * Cleanup (called when the script is unloaded)
   * ========================================================= */

  function cleanup() {
    state.cancelled = true;
    observer.disconnect();
    window.removeEventListener("resize", onWindowResize);

    detach();
    document.body.classList.remove(DRAG_CLASS);

    const chatFrame = getChatFrame();
    if (chatFrame) {
      chatFrame.onload = null;
      try {
        chatFrame.contentDocument
          ?.getElementById(CHAT_INNER_STYLE_ID)
          ?.remove();
      } catch (_) {
        // Ignore cross-origin or detached frame errors.
      }
    }

    styleEl.remove();
  }

  /* =========================================================
   * Start
   * ========================================================= */

  if (typeof onCleanup === "function") onCleanup(cleanup);

  window.addEventListener("resize", onWindowResize);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });

  checkTarget();
})();
