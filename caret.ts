// A drawn text cursor that glides to each new position instead of jumping.
// It replaces the native caret only while it can place itself exactly;
// anything it can't place (a selected range, IME composition, a field it
// doesn't measure, a point hidden under another element) gets the native
// caret back, so there is always exactly one caret.

const GLIDE_MS = 70;
// Safety net for a field that moves without resizing or scrolling (something
// above it appears); cheap enough at two reads a second.
const RECHECK_MS = 500;
const MEASURED_INPUT_TYPES = new Set(["text", "search", "url", "tel"]);
// The mirror must lay text out exactly like the field does.
const MIRRORED_STYLES = [
  "boxSizing", "width", "height", "overflowX", "overflowY",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize", "fontSizeAdjust",
  "lineHeight", "fontFamily", "fontFeatureSettings", "fontKerning", "fontVariationSettings",
  "textAlign", "textTransform", "textIndent", "letterSpacing", "wordSpacing", "tabSize",
  "whiteSpace", "wordBreak", "overflowWrap",
] as const;

type Field = HTMLElement;
type Point = { x: number; y: number; height: number };

function isMeasured(el: Element): el is HTMLTextAreaElement | HTMLInputElement {
  return el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && MEASURED_INPUT_TYPES.has(el.type));
}

function supported(el: Element | null): el is Field {
  if (!(el instanceof HTMLElement)) return false;
  if (isMeasured(el)) return !el.readOnly && !el.disabled;
  return el.isContentEditable;
}

function editablePoint(field: Field): Point | null {
  const selection = getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !field.contains(selection.anchorNode)) return null;
  const range = selection.getRangeAt(0);
  const rects = range.getClientRects();
  // At a soft wrap a collapsed range has two boxes; the caret sits on the later line.
  let rect: DOMRect | undefined = rects[rects.length - 1];
  if (!rect || rect.height === 0) {
    // An empty line has no text box; its <br> (or the empty block) marks the line.
    const { startContainer, startOffset } = range;
    const node =
      startContainer instanceof Element
        ? (startContainer.childNodes[startOffset] ?? startContainer.childNodes[startOffset - 1] ?? startContainer)
        : null;
    rect = node instanceof Element ? node.getBoundingClientRect() : undefined;
    if (!rect || rect.height === 0) return null;
    return { x: rect.left, y: rect.top, height: rect.height };
  }
  return { x: rect.left, y: rect.top, height: rect.height };
}

function measuredPoint(field: HTMLTextAreaElement | HTMLInputElement, mirror: HTMLDivElement): Point | null {
  const { selectionStart, selectionEnd, value } = field;
  if (selectionStart === null || selectionStart !== selectionEnd) return null;
  const style = getComputedStyle(field);
  for (const name of MIRRORED_STYLES) mirror.style[name] = style[name];
  if (field instanceof HTMLInputElement) {
    mirror.style.whiteSpace = "pre";
    mirror.style.overflowWrap = "normal";
  }
  mirror.textContent = value.slice(0, selectionStart);
  const marker = document.createElement("span");
  // A non-empty marker so an empty or trailing line still has a box.
  marker.textContent = value.slice(selectionStart) || ".";
  mirror.append(marker);
  const box = field.getBoundingClientRect();
  const height = Number.parseFloat(style.lineHeight) || marker.offsetHeight;
  return {
    x: box.left + marker.offsetLeft - field.scrollLeft,
    y: box.top + marker.offsetTop - field.scrollTop + (marker.offsetHeight - height) / 2,
    height,
  };
}

export function startSmoothCaret(): () => void {
  const caret = document.createElement("div");
  caret.dataset.bbPlugin = "motion";
  caret.setAttribute("aria-hidden", "true");
  Object.assign(caret.style, {
    position: "fixed", left: "0", top: "0", width: "2px", borderRadius: "1px",
    pointerEvents: "none", zIndex: "2147483647", display: "none", willChange: "transform",
  });
  const mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  Object.assign(mirror.style, { position: "fixed", left: "-9999px", top: "0", visibility: "hidden", pointerEvents: "none" });
  document.body.append(caret, mirror);
  // Solid while the caret moves, then blinks like the native one.
  const blink = caret.animate(
    [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }],
    { duration: 1060, delay: 530, iterations: Infinity },
  );

  let field: Field | null = null;
  let color = "";
  let shown = false;
  let composing = false;
  let jump = false;
  let frame = 0;
  let stopped = false;
  let last = "";
  let lineY = Number.NaN;
  let glideEnd = 0;
  const resize = new ResizeObserver(() => schedule(true));

  function hide() {
    if (field) delete field.dataset.bbMotionCaret;
    caret.style.display = "none";
    shown = false;
    last = "";
  }

  function update() {
    frame = 0;
    const jumpNow = jump;
    jump = false;
    try {
      const point =
        field && !composing && document.hasFocus() && document.activeElement === field
          ? isMeasured(field) ? measuredPoint(field, mirror) : editablePoint(field)
          : null;
      if (!point || !field) return hide();
      // The native caret would be hidden under whatever covers this point too.
      // Clamped because a caret at the end of a full line sits on the field's edge.
      const box = field.getBoundingClientRect();
      const hit = document.elementFromPoint(
        Math.min(Math.max(point.x, box.left + 1), box.right - 1),
        point.y + point.height / 2,
      );
      if (!hit || !field.contains(hit)) return hide();
      field.dataset.bbMotionCaret = "";
      const at = `${point.x - 1}px, ${point.y}px`;
      // Rechecks that find the caret where it was must not restart the blink.
      if (`${at} ${point.height}` === last) return;
      last = `${at} ${point.height}`;
      caret.style.background = color;
      caret.style.height = `${point.height}px`;
      // Scrolling and resizing move the text itself, so the caret follows at once.
      // A new line (a wrap, Enter, an arrow up) jumps too: gliding there would
      // streak diagonally across the text. A move during a glide (fast typing)
      // jumps as well, so the caret never falls behind the text.
      const now = performance.now();
      const glide = shown && !jumpNow && point.y === lineY && now >= glideEnd;
      lineY = point.y;
      if (glide) glideEnd = now + GLIDE_MS;
      caret.style.transition = glide ? `transform ${GLIDE_MS}ms ease-out` : "none";
      caret.style.transform = `translate(${at})`;
      caret.style.display = "block";
      shown = true;
      blink.currentTime = 0;
    } catch {
      hide();
    }
  }

  function schedule(jumpTo: boolean) {
    jump ||= jumpTo;
    frame ||= requestAnimationFrame(update);
  }

  function focus(next: Element | null) {
    if (stopped || field === next) return;
    hide();
    if (field) resize.unobserve(field);
    field = supported(next) ? next : null;
    if (!field) return;
    // Read before the field's own caret is made transparent.
    const style = getComputedStyle(field);
    color = style.caretColor === "auto" || style.caretColor === "transparent" ? style.color : style.caretColor;
    resize.observe(field);
    schedule(true);
  }

  const onMove = () => schedule(false);
  const onJump = () => schedule(true);
  const onFocusIn = (event: FocusEvent) => focus(event.target as Element);
  const onFocusOut = () => setTimeout(() => focus(document.activeElement));
  const onCompositionStart = () => {
    composing = true;
    hide();
  };
  const onCompositionEnd = () => {
    composing = false;
    schedule(true);
  };
  const recheck = setInterval(() => field && schedule(true), RECHECK_MS);

  document.addEventListener("selectionchange", onMove);
  document.addEventListener("input", onMove, true);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("compositionstart", onCompositionStart, true);
  document.addEventListener("compositionend", onCompositionEnd, true);
  addEventListener("scroll", onJump, true);
  addEventListener("resize", onJump);
  addEventListener("blur", onJump);
  addEventListener("focus", onJump);
  focus(document.activeElement);

  return () => {
    stopped = true;
    hide();
    clearInterval(recheck);
    cancelAnimationFrame(frame);
    resize.disconnect();
    document.removeEventListener("selectionchange", onMove);
    document.removeEventListener("input", onMove, true);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("compositionstart", onCompositionStart, true);
    document.removeEventListener("compositionend", onCompositionEnd, true);
    removeEventListener("scroll", onJump, true);
    removeEventListener("resize", onJump);
    removeEventListener("blur", onJump);
    removeEventListener("focus", onJump);
    caret.remove();
    mirror.remove();
  };
}
