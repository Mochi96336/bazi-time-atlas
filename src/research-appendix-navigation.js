const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const scrollKeys = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
const readingPositions = new Map();
let entrySequence = 0;
let frame = 0;
let markedTarget = null;

function newEntryKey() {
  return `${performance.timeOrigin}:${++entrySequence}`;
}

function cancelScroll() {
  cancelAnimationFrame(frame);
  frame = 0;
}

function scrollToPosition(destination, onFinish) {
  cancelScroll();
  const start = scrollY;
  const distance = Math.abs(destination() - start);
  const duration = Math.min(1450, 300 + 10 * Math.sqrt(distance));
  if (reducedMotion.matches || distance < 2) {
    window.scrollTo({ top: destination(), behavior: "instant" });
    onFinish?.();
    return;
  }

  let startedAt;
  function step(now) {
    startedAt ??= now;
    const progress = Math.min(Math.max((now - startedAt) / duration, 0), 1);
    const eased = progress * progress * (3 - 2 * progress);
    window.scrollTo({ top: start + (destination() - start) * eased, behavior: "instant" });
    frame = progress < 1 ? requestAnimationFrame(step) : 0;
    if (!frame) onFinish?.();
  }
  frame = requestAnimationFrame(step);
}

function getHashTarget(hash) {
  try {
    return document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return null;
  }
}

function markTarget(target) {
  markedTarget?.removeAttribute("data-appendix-destination");
  markedTarget = target;
  markedTarget?.setAttribute("data-appendix-destination", "");
}

function showTarget(target) {
  for (let node = target; node; node = node.parentElement) {
    if (node instanceof HTMLDetailsElement) node.open = true;
  }
}

function positionWithOffset(element, offset) {
  const top = scrollY + element.getBoundingClientRect().top - offset;
  const bottom = document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight;
  return Math.max(0, Math.min(top, bottom));
}

function focusTarget(target) {
  const heading = target.querySelector(":scope > summary, h2, h3, h4") ?? target;
  if (heading.tabIndex < 0 && !heading.hasAttribute("tabindex")) {
    heading.setAttribute("tabindex", "-1");
    heading.addEventListener("blur", () => heading.removeAttribute("tabindex"), { once: true });
  }
  heading.focus({ preventScroll: true });
}

document.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
      event.shiftKey || event.altKey) return;
  const link = event.target.closest?.('a[href^="#"]:not(.research-term):not([target]):not([download])');
  const target = link && getHashTarget(link.hash);
  if (!target) return;

  event.preventDefault();
  const changesHash = location.hash !== link.hash;
  // Enter on a link arrives as a click without a pointer (detail 0).
  const byKeyboard = event.detail === 0;
  const source = {
    ...history.state,
    appendixEntry: history.state?.appendixEntry ?? newEntryKey(),
    appendixScroll: scrollY
  };
  if (changesHash) {
    // Record the source before any disclosure can move it down the page.
    readingPositions.set(source.appendixEntry, {
      element: link,
      offset: link.getBoundingClientRect().top,
      restoreFocus: byKeyboard ? () => link.focus({ preventScroll: true }) : null
    });
    history.scrollRestoration = "manual";
    history.replaceState(source, "");
  }
  showTarget(target);
  const margin = Math.max(24, parseFloat(getComputedStyle(target).scrollMarginTop) || 0);
  const destination = () => positionWithOffset(target, margin);
  if (changesHash) {
    history.pushState({ ...source, appendixEntry: newEntryKey(), appendixScroll: destination() }, "", link.hash);
  }
  markTarget(target);
  const entry = history.state?.appendixEntry;
  if (entry) readingPositions.set(entry, {
    element: target,
    offset: margin,
    restoreFocus: byKeyboard ? () => focusTarget(target) : null
  });
  scrollToPosition(destination, () => {
    history.replaceState({ ...history.state, appendixScroll: scrollY }, "");
    if (byKeyboard) focusTarget(target);
  });
}, true);

addEventListener("popstate", event => {
  markTarget(getHashTarget(location.hash));
  const state = event.state;
  if (!Number.isFinite(state?.appendixScroll)) return;
  const position = readingPositions.get(state.appendixEntry);
  if (position?.element.isConnected && position.element.getClientRects().length) {
    position.restoreFocus?.();
    scrollToPosition(() => positionWithOffset(position.element, position.offset));
  } else {
    scrollToPosition(() => state.appendixScroll);
  }
});
for (const type of ["wheel", "touchstart", "pointerdown", "pagehide"]) {
  addEventListener(type, cancelScroll, { passive: true });
}
addEventListener("keydown", event => {
  if (scrollKeys.has(event.key)) cancelScroll();
});

if (new URLSearchParams(location.search).get("from") === "research") {
  const back = document.querySelector(".research-appendix-back a");
  if (back) back.hash = "conclusion";
}
