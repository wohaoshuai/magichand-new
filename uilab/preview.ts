import type { UiBoardItem, UiCatalog } from './types'
import type { UiTheme } from './utils'

/**
 * The preview document is laid out at 480×300 design pixels. The wrapper
 * iframe is sized 480×300 × UI scale and `html { zoom: scale }` re-lays out /
 * rasterizes the component at that scale, so component fonts and controls
 * grow together with the UI scale without blurring.
 */
function buildGestureBridgeScript(item: UiBoardItem): string {
  return `<script>
(function(){
  var ITEM_ID = ${JSON.stringify(item.id)};
  var LONG_PRESS_MS = 460;
  var activePress = null;
  var dragging = false;
  var dragPointerId = null;
  var dragCaptureTarget = null;
  var suppressClickUntil = 0;
  var dragStartScreenX = 0;
  var dragStartScreenY = 0;
  var internalCaptureClaim = null;
  var suppressCaptureTracking = false;

  function post(type, data) {
    try {
      window.parent.postMessage(Object.assign({ source: 'uilab-preview', type: type, itemId: ITEM_ID }, data || {}), '*');
    } catch (err) {}
  }
  function cancelPress() {
    if (activePress && activePress.timer) window.clearTimeout(activePress.timer);
    activePress = null;
  }
  function setDraggingClass(on) {
    document.documentElement.classList.toggle('uilab-preview-dragging', on);
  }
  function hasElementGestureHandlers(node) {
    if (!node) return false;
    try {
      var listeners = node.__uilabGestureListeners;
      if (listeners && listeners.length > 0) return true;
      if (node.onpointerdown || node.onmousedown || node.ontouchstart) return true;
      if (node.getAttribute && (node.hasAttribute('data-uillab-own-gesture') || node.hasAttribute('data-uillab-longpress'))) {
        return true;
      }
    } catch (err) {}
    return false;
  }
  function hasInternalGestureHandler(target) {
    var node = target;
    while (node && node !== window) {
      if (hasElementGestureHandlers(node)) return true;
      if (node.parentNode) node = node.parentNode;
      else if (node.host) node = node.host;
      else break;
    }
    var globals = [document, window];
    for (var i = 0; i < globals.length; i++) {
      var list = globals[i] && globals[i].__uilabGestureListeners;
      if (!list) continue;
      for (var j = 0; j < list.length; j++) {
        if (/setTimeout|setInterval|long|hold|press/i.test(list[j].source || '')) return true;
      }
    }
    return false;
  }
  function internalOwnsTarget(target) {
    if (!target || !target.closest) return false;
    return Boolean(target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'));
  }
  function captureClaim() {
    if (activePress) activePress.claimed = true;
  }

  // Bridge listeners are registered before the listener patch below so only
  // component-authored gesture listeners are tracked as internal handlers.
  window.addEventListener('keydown', function(e){ if (e.key === 'Meta') post('meta', { pressed: true }); }, true);
  window.addEventListener('keyup', function(e){ if (e.key === 'Meta') post('meta', { pressed: false }); }, true);
  window.addEventListener('uilab-longpress-claim', captureClaim, true);
  window.addEventListener('blur', function(){
    cancelPress();
    if (dragging) {
      var releasedId = dragPointerId;
      dragging = false;
      dragPointerId = null;
      setDraggingClass(false);
      if (dragCaptureTarget && dragCaptureTarget.hasPointerCapture) {
        try { dragCaptureTarget.releasePointerCapture(releasedId); } catch (err) {}
      }
      dragCaptureTarget = null;
      suppressClickUntil = Date.now() + 200;
      post('drag-end', { x: 0, y: 0, cancelled: true });
    }
  }, true);

  // Track whether a mouse/touch event was claimed by internal handlers. If an
  // internal handler stopped propagation (so the bubble listener is missing)
  // or called preventDefault, board long-press stands down.
  window.addEventListener('mousedown', function(e){
    if (!activePress) return;
    activePress.mouseDownSeen = true;
    activePress.mouseDownEvent = e;
  }, true);
  window.addEventListener('mousedown', function(e){
    if (!activePress) return;
    activePress.mouseDownSeen = true;
    activePress.mouseDownBubbled = true;
    activePress.mouseDownEvent = e;
  }, false);
  window.addEventListener('touchstart', function(e){
    if (!activePress) return;
    activePress.touchStartSeen = true;
    activePress.touchStartEvent = e;
  }, true);
  window.addEventListener('touchstart', function(e){
    if (!activePress) return;
    activePress.touchStartSeen = true;
    activePress.touchStartBubbled = true;
    activePress.touchStartEvent = e;
  }, false);

  // Bubble phase: internal target/ancestor pointerdown handlers run first and
  // can preventDefault / stopPropagation to keep their own long-press gesture.
  window.addEventListener('pointerdown', function(e){
    if (!e.isPrimary) return;
    if (typeof e.button === 'number' && e.button !== 0) return;
    if (e.defaultPrevented) return;
    var target = e.target;
    if (internalOwnsTarget(target)) return;
    if (internalCaptureClaim) {
      var captureRecent =
        internalCaptureClaim.pointerId === e.pointerId &&
        Date.now() - internalCaptureClaim.at < 250;
      internalCaptureClaim = null;
      if (captureRecent) return;
    }
    if (hasInternalGestureHandler(target)) return;
    cancelPress();
    var press = {
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startX: e.clientX,
      startY: e.clientY,
      startScreenX: e.screenX,
      startScreenY: e.screenY,
      target: target,
      timer: null,
      cancelled: false,
      claimed: false,
      mouseDownSeen: false,
      mouseDownBubbled: false,
      mouseDownEvent: null,
      touchStartSeen: false,
      touchStartBubbled: false,
      touchStartEvent: null
    };
    activePress = press;
    press.timer = window.setTimeout(function(){
      if (activePress !== press || press.cancelled || press.claimed) return;
      if (press.mouseDownSeen && (!press.mouseDownBubbled || (press.mouseDownEvent && press.mouseDownEvent.defaultPrevented))) {
        cancelPress();
        return;
      }
      if (press.touchStartSeen && (!press.touchStartBubbled || (press.touchStartEvent && press.touchStartEvent.defaultPrevented))) {
        cancelPress();
        return;
      }
      if (press.pointerType === 'mouse') {
        var selection = '';
        try { selection = window.getSelection ? String(window.getSelection()) : ''; } catch (err) {}
        if (selection) {
          cancelPress();
          return;
        }
      }
      activePress = null;
      dragging = true;
      dragPointerId = press.pointerId;
      dragStartScreenX = press.startScreenX;
      dragStartScreenY = press.startScreenY;
      dragCaptureTarget = press.target || null;
      setDraggingClass(true);
      suppressClickUntil = Date.now() + 1400;
      if (dragCaptureTarget && dragCaptureTarget.setPointerCapture) {
        suppressCaptureTracking = true;
        try { dragCaptureTarget.setPointerCapture(press.pointerId); } catch (err) {}
        suppressCaptureTracking = false;
      }
      post('drag-start', { x: press.startX, y: press.startY, pointerId: press.pointerId });
    }, LONG_PRESS_MS);
  }, false);

  window.addEventListener('pointermove', function(e){
    if (dragging && e.pointerId === dragPointerId) {
      e.preventDefault();
      e.stopPropagation();
      // Send screen-space movement so the moving iframe cannot feed its own
      // translation back into the drag coordinates (which causes drift).
      post('drag-move', {
        x: e.clientX,
        y: e.clientY,
        dx: e.screenX - dragStartScreenX,
        dy: e.screenY - dragStartScreenY,
        pointerId: e.pointerId
      });
      return;
    }
    if (!activePress || activePress.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - activePress.startX, e.clientY - activePress.startY) > 8) cancelPress();
  }, true);

  function finish(e, cancelled) {
    if (dragging && e.pointerId === dragPointerId) {
      e.preventDefault();
      e.stopPropagation();
      var releasedId = dragPointerId;
      dragging = false;
      dragPointerId = null;
      setDraggingClass(false);
      if (dragCaptureTarget && dragCaptureTarget.hasPointerCapture) {
        try { dragCaptureTarget.releasePointerCapture(releasedId); } catch (err) {}
      }
      dragCaptureTarget = null;
      suppressClickUntil = Date.now() + 600;
      post('drag-end', { x: e.clientX, y: e.clientY, cancelled: !!cancelled });
      return;
    }
    if (activePress && (!e || e.pointerId === activePress.pointerId)) cancelPress();
  }
  window.addEventListener('pointerup', function(e){ finish(e, false); }, true);
  window.addEventListener('pointercancel', function(e){ finish(e, true); }, true);
  window.addEventListener('contextmenu', function(e){ if (dragging || activePress) { e.preventDefault(); e.stopPropagation(); } }, true);
  window.addEventListener('selectstart', function(e){ if (dragging || activePress) e.preventDefault(); }, true);
  window.addEventListener('click', function(e){ if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); } }, true);

  // Detect component-owned pointerdown/mousedown/touchstart handlers (including
  // inline attributes and pointer capture) so internal long-press gestures win.
  (function patchInternalGestureDetection(){
    try {
      var origAdd = window.EventTarget && EventTarget.prototype.addEventListener;
      if (origAdd && !origAdd.__uilabPatched) {
        var patchedAdd = function(type, listener, options) {
          try {
            if (type === 'pointerdown' || type === 'mousedown' || type === 'touchstart') {
              if (!this.__uilabGestureListeners) this.__uilabGestureListeners = [];
              var source = '';
              try {
                if (typeof listener === 'function') source = String(listener);
                else if (listener && typeof listener.handleEvent === 'function') source = String(listener.handleEvent);
              } catch (err) {}
              this.__uilabGestureListeners.push({ type: type, source: source });
            }
          } catch (err) {}
          return origAdd.apply(this, arguments);
        };
        patchedAdd.__uilabPatched = true;
        EventTarget.prototype.addEventListener = patchedAdd;
      }
      var origSetCapture = window.Element && Element.prototype.setPointerCapture;
      if (origSetCapture && !origSetCapture.__uilabPatched) {
        var patchedSetCapture = function(id) {
          if (!suppressCaptureTracking) {
            try {
              if (activePress && activePress.pointerId === id) activePress.claimed = true;
              else internalCaptureClaim = { pointerId: id, at: Date.now() };
            } catch (err) {}
          }
          return origSetCapture.apply(this, arguments);
        };
        patchedSetCapture.__uilabPatched = true;
        Element.prototype.setPointerCapture = patchedSetCapture;
      }
    } catch (err) {}
  })();
})();
</script>`
}

export interface PreviewBuildOptions {
  /** Forward Cmd key state and long-press item dragging (mouse/touch/pen) to the parent. */
  gestureBridge?: boolean
}

export function buildPreviewSrcDoc(
  item: UiBoardItem,
  catalog: UiCatalog,
  theme: UiTheme,
  scale = 1,
  options: PreviewBuildOptions = {},
): string {
  const safeScale = Number.isFinite(scale) ? Math.min(2, Math.max(0.5, scale)) : 1
  const baseCss = catalog.baseCss || ''
  const gestureCss = options.gestureBridge
    ? `html, body { -webkit-touch-callout: none; touch-action: none; }
html.uilab-preview-dragging, html.uilab-preview-dragging * { -webkit-user-select: none !important; user-select: none !important; }`
    : ''
  const frameCss = `html, body { width: 100%; height: 100%; }
html { zoom: ${safeScale}; -webkit-text-size-adjust: auto; text-size-adjust: auto; }
body { display: grid; place-items: center; overflow: hidden; background: transparent; padding: 14px; }
${gestureCss}`
  const gestureScript = options.gestureBridge ? buildGestureBridgeScript(item) : ''
  return `<!doctype html>
<html lang="en" data-theme="${theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${gestureScript}
<style>${baseCss}
${frameCss}
${item.preview.css}</style>
</head>
<body>${item.preview.html}</body>
</html>`
}
