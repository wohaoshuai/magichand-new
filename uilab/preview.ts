import type { UiBoardItem, UiCatalog } from './types'
import type { UiTheme } from './utils'
import { PAN_SLOP_MOUSE, PAN_SLOP_TOUCH } from '../src/lib/pan'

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
  // Keep these in sync with src/lib/pan.ts (mouse 4px / touch+pen 6px slop).
  var PAN_SLOP_MOUSE = ${PAN_SLOP_MOUSE};
  var PAN_SLOP_TOUCH = ${PAN_SLOP_TOUCH};
  var activePress = null;
  var dragging = false;
  var dragPointerId = null;
  var dragCaptureTarget = null;
  var panning = false;
  var panPointerId = null;
  var panCaptureTarget = null;
  var panStartScreenX = 0;
  var panStartScreenY = 0;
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
  function setPanningClass(on) {
    document.documentElement.classList.toggle('uilab-preview-panning', on);
  }
  function panSlopFor(pointerType) {
    return pointerType === 'mouse' ? PAN_SLOP_MOUSE : PAN_SLOP_TOUCH;
  }
  function isPointerGestureType(type) {
    return !type || type === 'pointerdown' || type === 'mousedown' || type === 'touchstart';
  }
  function hasElementGestureHandlers(node) {
    if (!node) return false;
    try {
      var listeners = node.__uilabGestureListeners;
      if (listeners && listeners.length > 0) {
        for (var i = 0; i < listeners.length; i++) {
          if (isPointerGestureType(listeners[i].type)) return true;
        }
      }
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
        if (!isPointerGestureType(list[j].type)) continue;
        if (/setTimeout|setInterval|long|hold|press/i.test(list[j].source || '')) return true;
      }
    }
    return false;
  }
  function hasElementWheelHandlers(node) {
    if (!node) return false;
    try {
      var listeners = node.__uilabGestureListeners;
      if (listeners && listeners.length > 0) {
        for (var i = 0; i < listeners.length; i++) {
          if (listeners[i].type === 'wheel') return true;
        }
      }
      if (node.onwheel) return true;
      if (node.getAttribute && node.hasAttribute('data-uillab-own-wheel')) return true;
    } catch (err) {}
    return false;
  }
  function hasInternalWheelHandler(target) {
    var node = target;
    while (node && node !== window) {
      if (hasElementWheelHandlers(node)) return true;
      if (node.parentNode) node = node.parentNode;
      else if (node.host) node = node.host;
      else break;
    }
    var globals = [document, window];
    for (var i = 0; i < globals.length; i++) {
      var list = globals[i] && globals[i].__uilabGestureListeners;
      if (!list) continue;
      for (var j = 0; j < list.length; j++) {
        if (list[j].type === 'wheel') return true;
      }
    }
    return false;
  }
  function isScrollableNode(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
      var style = window.getComputedStyle(node);
      if (!style) return false;
      var overflowY = style.overflowY;
      var overflowX = style.overflowX;
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) return true;
      if ((overflowX === 'auto' || overflowX === 'scroll') && node.scrollWidth > node.clientWidth + 1) return true;
    } catch (err) {}
    return false;
  }
  function isScrollableAncestor(target) {
    var node = target;
    while (node && node !== window) {
      if (isScrollableNode(node)) return true;
      if (node.parentNode) node = node.parentNode;
      else if (node.host) node = node.host;
      else break;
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
  function pressClaimedByInner(press) {
    if (!press) return false;
    if (press.mouseDownSeen && (!press.mouseDownBubbled || (press.mouseDownEvent && press.mouseDownEvent.defaultPrevented))) {
      return true;
    }
    if (press.touchStartSeen && (!press.touchStartBubbled || (press.touchStartEvent && press.touchStartEvent.defaultPrevented))) {
      return true;
    }
    return false;
  }

  // Bridge listeners are registered before the listener patch below so only
  // component-authored gesture listeners are tracked as internal handlers.
  window.addEventListener('keydown', function(e){ if (e.key === 'Meta') post('meta', { pressed: true }); }, true);
  window.addEventListener('keyup', function(e){ if (e.key === 'Meta') post('meta', { pressed: false }); }, true);
  window.addEventListener('uilab-longpress-claim', captureClaim, true);
  window.addEventListener('blur', function(e){
    // A capture listener also sees element blurs (e.g. clicking away from an
    // input inside the preview); only an actual window blur cancels gestures.
    if (e && e.target && e.target !== window) return;
    cancelPress();
    if (panning) {
      var releasedPanId = panPointerId;
      panning = false;
      panPointerId = null;
      setPanningClass(false);
      if (panCaptureTarget && panCaptureTarget.hasPointerCapture) {
        try { panCaptureTarget.releasePointerCapture(releasedPanId); } catch (err) {}
      }
      panCaptureTarget = null;
      suppressClickUntil = Date.now() + 80;
      post('pan-end', { x: 0, y: 0, cancelled: true, pointerId: releasedPanId });
    }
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
    post('pointer-down', { pointerId: e.pointerId, pointerType: press.pointerType });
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
    if (panning && e.pointerId === panPointerId) {
      e.preventDefault();
      e.stopPropagation();
      // Screen-space deltas keep the pan 1:1 even as the iframe moves with the canvas.
      post('pan-move', {
        x: e.clientX,
        y: e.clientY,
        dx: e.screenX - panStartScreenX,
        dy: e.screenY - panStartScreenY,
        pointerId: e.pointerId
      });
      return;
    }
    if (!activePress || activePress.pointerId !== e.pointerId) return;
    if (activePress.claimed) {
      cancelPress();
      return;
    }
    var moveX = e.clientX - activePress.startX;
    var moveY = e.clientY - activePress.startY;
    var moveDistance = Math.hypot(moveX, moveY);
    var slop = panSlopFor(activePress.pointerType);
    if (moveDistance <= slop) return;
    // Internal mousedown/touchstart handlers that claimed the gesture win over pan.
    if (pressClaimedByInner(activePress)) {
      cancelPress();
      return;
    }
    // Dragging over a preview pans the canvas unless the component owns the
    // gesture. Holding still still reaches the long-press item drag below.
    var press = activePress;
    cancelPress();
    panning = true;
    panPointerId = e.pointerId;
    // Start from the point where the gesture crossed the slop so panning
    // eases in instead of jumping by the dead zone (same as main app / Draw).
    var anchorRatio = slop / moveDistance;
    panStartScreenX = press.startScreenX + (e.screenX - press.startScreenX) * anchorRatio;
    panStartScreenY = press.startScreenY + (e.screenY - press.startScreenY) * anchorRatio;
    panCaptureTarget = press.target || null;
    setPanningClass(true);
    suppressClickUntil = Date.now() + 1400;
    if (panCaptureTarget && panCaptureTarget.setPointerCapture) {
      suppressCaptureTracking = true;
      try { panCaptureTarget.setPointerCapture(e.pointerId); } catch (err) {}
      suppressCaptureTracking = false;
    }
    post('pan-start', {
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
      pointerType: press.pointerType || 'mouse'
    });
    post('pan-move', {
      x: e.clientX,
      y: e.clientY,
      dx: e.screenX - panStartScreenX,
      dy: e.screenY - panStartScreenY,
      pointerId: e.pointerId
    });
    e.preventDefault();
    e.stopPropagation();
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
    if (panning && (!e || e.pointerId === panPointerId)) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      var releasedPanId = panPointerId;
      panning = false;
      panPointerId = null;
      setPanningClass(false);
      if (panCaptureTarget && panCaptureTarget.hasPointerCapture) {
        try { panCaptureTarget.releasePointerCapture(releasedPanId); } catch (err) {}
      }
      panCaptureTarget = null;
      // Only swallow the trailing click dispatched right after this pointerup;
      // a genuine next click inside the preview should work normally.
      suppressClickUntil = Date.now() + 80;
      post('pan-end', {
        x: e ? e.clientX : 0,
        y: e ? e.clientY : 0,
        cancelled: !!cancelled,
        pointerId: releasedPanId
      });
      return;
    }
    if (activePress && (!e || e.pointerId === activePress.pointerId)) cancelPress();
  }
  window.addEventListener('pointerup', function(e){ finish(e, false); }, true);
  window.addEventListener('pointercancel', function(e){ finish(e, true); }, true);
  window.addEventListener('contextmenu', function(e){ if (dragging || panning || activePress) { e.preventDefault(); e.stopPropagation(); } }, true);
  window.addEventListener('selectstart', function(e){ if (dragging || panning || activePress) e.preventDefault(); }, true);
  window.addEventListener('click', function(e){ if (Date.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); } }, true);

  // Trackpad/mouse wheel over a preview pans the canvas unless the component
  // owns wheel events or has a scrollable ancestor. Component listeners run
  // before this bubble listener and can preventDefault/stopPropagation.
  window.addEventListener('wheel', function(e){
    if (e.defaultPrevented) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      return;
    }
    if (hasInternalWheelHandler(e.target) || isScrollableAncestor(e.target)) return;
    e.preventDefault();
    post('wheel', {
      deltaX: e.deltaX || 0,
      deltaY: e.deltaY || 0,
      deltaMode: e.deltaMode || 0,
      shiftKey: !!e.shiftKey
    });
  }, { passive: false });

  // Detect component-owned pointerdown/mousedown/touchstart handlers (including
  // inline attributes and pointer capture) so internal long-press gestures win.
  (function patchInternalGestureDetection(){
    try {
      var origAdd = window.EventTarget && EventTarget.prototype.addEventListener;
      if (origAdd && !origAdd.__uilabPatched) {
        var patchedAdd = function(type, listener, options) {
          try {
            if (type === 'pointerdown' || type === 'mousedown' || type === 'touchstart' || type === 'wheel') {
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
html.uilab-preview-dragging, html.uilab-preview-dragging *,
html.uilab-preview-panning, html.uilab-preview-panning * { -webkit-user-select: none !important; user-select: none !important; }`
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
