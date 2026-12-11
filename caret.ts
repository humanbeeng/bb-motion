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
const TRANSPARENT = "rgba(0, 0, 0, 0)";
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
  // ProseMirror's gap cursor hides the native caret and draws its own.
  if (field.classList.contains("ProseMirror-hideselection")) return null;
  const selection = getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !field.contains(selection.anchorNode)) return null;
  const anchor = selection.anchorNode;
  // Inside a non-editable island the browser shows no caret, so neither do we.
  const holder = anchor instanceof HTMLElement ? anchor : anchor?.parentElement;
  if (!holder?.isContentEditable) return null;
  const range = selection.getRangeAt(0);
  const rects = range.getClientRects();
  let rect: DOMRect | undefined = rects[rects.length - 1];
  if (!rect || rect.height === 0) {
    // An empty line has no text box; the <br> that holds it open marks the line.
    const { startContainer, startOffset } = range;
    const node = startContainer.childNodes[startOffset];
    rect = node?.nodeName === "BR" ? (node as Element).getBoundingClientRect() : undefined;
    if (!rect || rect.height === 0) return null;
  }
  return { x: rect.left, y: rect.top, height: rect.height };
}

function measuredPoint(field: HTMLTextAreaElement | HTMLInputElement, mirror: HTMLDivElement): Point | null {
  const { selectionStart, selectionEnd, value } = field;
  if (selectionStart === null || selectionStart !== selectionEnd) return null;
  const style = getComputedStyle(field);
  for (const name of MIRRORED_STYLES) mirror.style[name] = style[name];
  const input = field instanceof HTMLInputElement;
  if (input) {
    mirror.style.whiteSpace = "pre";
    mirror.style.overflowWrap = "normal";
  }
  let rect: DOMRect | undefined;
  if (selectionStart === value.length && value !== "" && !value.endsWith("\n")) {
    // At the end, measure the end of the text itself: a space that ends a full
    // line hangs past the edge, and the native caret stays on that line.
    const text = document.createTextNode(value);
    mirror.replaceChildren(text);
    const range = document.createRange();
    range.setStart(text, value.length);
    const rects = range.getClientRects();
    rect = rects[rects.length - 1];
  } else {
    // One character, so the marker's box is a single line; a zero-width space
    // still has a line box on an empty or new last line.
    const marker = document.createElement("span");
    marker.textContent = value[selectionStart] ?? "\u200b";
    mirror.replaceChildren(value.slice(0, selectionStart), marker, value.slice(selectionStart + 1));
    rect = marker.getBoundingClientRect();
  }
  if (!rect) return null;
  const box = field.getBoundingClientRect();
  const from = mirror.getBoundingClientRect();
  const padLeft = Number.parseFloat(style.paddingLeft);
  const padTop = Number.parseFloat(style.paddingTop);
  const contentWidth = field.clientWidth - padLeft - Number.parseFloat(style.paddingRight);
  let x = rect.left - from.left - field.clientLeft - padLeft;
  // Wrapped text, and an input whose text fits, keep the caret inside the
  // content box the way the native caret does; a longer input scrolls instead.
  if (!input || mirror.scrollWidth <= mirror.clientWidth) x = Math.min(x, contentWidth - 1);
  const left = box.left + field.clientLeft + padLeft;
  const top = box.top + field.clientTop + padTop;
  // An input centres its single line in its content box; a div mirror would not.
  const y = input
    ? (field.clientHeight - padTop - Number.parseFloat(style.paddingBottom) - rect.height) / 2
    : rect.top - from.top - field.clientTop - padTop - field.scrollTop;
  return { x: left + x - field.scrollLeft, y: top + y, height: rect.height };
}

// The box that clips a measured field's text: the padding box of a textarea,
// the content box of an input.
function clipBox(field: HTMLTextAreaElement | HTMLInputElement) {
  const box = field.getBoundingClientRect();
  const style = getComputedStyle(field);
  const inset = field instanceof HTMLInputElement;
  const padLeft = inset ? Number.parseFloat(style.paddingLeft) : 0;
  const padTop = inset ? Number.parseFloat(style.paddingTop) : 0;
  const left = box.left + field.clientLeft + padLeft;
  const top = box.top + field.clientTop + padTop;
  return {
    left,
    top,
    right: left + field.clientWidth - padLeft - (inset ? Number.parseFloat(style.paddingRight) : 0),
    bottom: top + field.clientHeight - padTop - (inset ? Number.parseFloat(style.paddingBottom) : 0),
  };
}

export function startSmoothCaret(): () => void {
  // Owned here, not in the plugin's stylesheet, so the native caret is hidden
  // exactly as long as this caret exists.
  const rule = document.createElement("style");
  rule.dataset.bbPlugin = "motion";
  rule.textContent = "[data-bb-motion-caret] { caret-color: transparent !important; }";
  const caret = document.createElement("div");
  caret.dataset.bbPlugin = "motion";
  caret.setAttribute("aria-hidden", "true");
  // Native caret width, so turning this on changes only the motion.
  Object.assign(caret.style, {
    position: "fixed", left: "0", top: "0", width: "1px",
    pointerEvents: "none", zIndex: "2147483647", display: "none", willChange: "transform",
  });
  const mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  Object.assign(mirror.style, { position: "fixed", left: "-9999px", top: "0", visibility: "hidden", pointerEvents: "none" });
  document.head.append(rule);
  document.body.append(caret, mirror);
  // Solid while the caret moves, then blinks like the native one.
  const blink = caret.animate(
    [{ opacity: 1 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }],
    { duration: 1060, delay: 530, iterations: Infinity },
  );
  blink.pause();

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
    blink.pause();
    shown = false;
    last = "";
  }

  function update() {
    frame = 0;
    const jumpNow = jump;
    jump = false;
    if (field && !field.isConnected) return focus(document.activeElement);
    try {
      const point =
        field && !composing && document.hasFocus() && document.activeElement === field
          ? isMeasured(field) ? measuredPoint(field, mirror) : editablePoint(field)
          : null;
      if (!point || !field) return hide();
      // Where the native caret would be clipped, even in part (text scrolled
      // away), it shows its own stub instead. Half a pixel absorbs rounding.
      if (isMeasured(field)) {
        const clip = clipBox(field);
        const inside =
          point.x >= clip.left - 0.5 && point.x + 1 <= clip.right + 0.5 &&
          point.y >= clip.top - 0.5 && point.y + point.height <= clip.bottom + 0.5;
        if (!inside) return hide();
      }
      // The native caret would be hidden under whatever covers this point too.
      // The hit point is clamped because a caret at the end of a full line sits
      // on the field's edge.
      const box = field.getBoundingClientRect();
      if (point.x < box.left - 1 || point.x > box.right + 1) return hide();
      const hit = document.elementFromPoint(
        Math.min(Math.max(point.x, box.left + 1), box.right - 1),
        point.y + point.height / 2,
      );
      if (!hit || !field.contains(hit)) return hide();
      field.dataset.bbMotionCaret = "";
      // Whole pixels, as the native caret is painted: a fractional position
      // blurs a 1px line across two pixels.
      const top = Math.round(point.y);
      const height = Math.ceil(point.y + point.height) - top;
      const at = `${Math.floor(point.x)}px, ${top}px`;
      // Rechecks that find the caret where it was must not restart the blink.
      if (`${at} ${height}` === last) return;
      last = `${at} ${height}`;
      caret.style.background = color;
      caret.style.height = `${height}px`;
      // Scrolling and resizing move the text itself, so the caret follows at once.
      // A new line (a wrap, Enter, an arrow up) jumps too: gliding there would
      // streak diagonally across the text. A move during a glide (fast typing)
      // jumps as well, so the caret never falls behind the text.
      const now = performance.now();
      const glide = shown && !jumpNow && top === lineY && now >= glideEnd;
      lineY = top;
      if (glide) glideEnd = now + GLIDE_MS;
      caret.style.transition = glide ? `transform ${GLIDE_MS}ms ease-out` : "none";
      caret.style.transform = `translate(${at})`;
      caret.style.display = "block";
      shown = true;
      blink.currentTime = 0;
      blink.play();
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
    // Read before the field is marked, while its own caret colour still shows.
    const style = getComputedStyle(field);
    // A field that hides its own caret keeps it hidden. Right-to-left text is
    // left native because the mirror and the hit test assume left-to-right.
    if (style.caretColor === TRANSPARENT || style.direction === "rtl") {
      field = null;
      return;
    }
    color = style.caretColor === "auto" ? style.color : style.caretColor;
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
    blink.cancel();
    caret.remove();
    mirror.remove();
    rule.remove();
  };
}
