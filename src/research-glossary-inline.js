// Research redesign R5: a dashed term opens its plain-language explanation in
// place, so the reader does not lose their spot by jumping to the glossary.
// Without JS the link still jumps to the glossary entry.

const glossary = document.querySelector("#research-glossary");
let activeLink = null;
let noteNumber = 0;

function definitionFor(href) {
  const id = decodeURIComponent((href ?? "").replace(/^#/, ""));
  if (!id.startsWith("term-")) return null;
  const entry = glossary?.querySelector(`#${CSS.escape(id)}`);
  const term = entry?.querySelector("dt")?.textContent?.trim();
  const body = entry?.querySelector("dd");
  const short = body?.querySelector("[data-term-short]");
  const text = (short ?? body)?.textContent?.trim();
  const detail = short ? [...body.children].filter(node => node !== short && node.matches("p, figure")) : [];
  return term && text ? { id, term, text, detail } : null;
}

function closeNote(link) {
  document.getElementById(link.getAttribute("aria-controls") ?? "")?.remove();
  link.setAttribute("aria-expanded", "false");
  link.removeAttribute("aria-controls");
  if (activeLink === link) activeLink = null;
}

function openNote(link, definition) {
  if (activeLink) closeNote(activeLink);
  const note = document.createElement("div");
  note.className = "research-term-note";
  note.id = `${definition.id}-note-${++noteNumber}`;
  note.setAttribute("role", "note");
  const strong = document.createElement("strong");
  strong.textContent = definition.term;
  note.append(strong, definition.text);
  if (definition.detail.length) {
    const more = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = definition.detail.some(node => node.matches("figure")) ? "看例子與圖解" : "看完整解釋";
    more.append(summary, ...definition.detail.map(node => node.cloneNode(true)));
    note.append(more);
  }
  // Open below the sentence, never inside it: the paragraph keeps reading
  // as one line of thought and the note sits right under it.
  const host = link.closest("p, li, dd, figcaption") ?? link;
  host.after(note);
  link.setAttribute("aria-expanded", "true");
  link.setAttribute("aria-controls", note.id);
  activeLink = link;
}

export function bindInlineGlossary(root = document) {
  if (!glossary) return 0;
  let bound = 0;
  for (const link of root.querySelectorAll("a.research-term[href^='#term-']")) {
    if (link.dataset.inlineGlossary === "bound") continue;
    const definition = definitionFor(link.getAttribute("href"));
    if (!definition) continue;
    link.dataset.inlineGlossary = "bound";
    link.setAttribute("aria-expanded", "false");
    link.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (link.getAttribute("aria-expanded") === "true") closeNote(link);
      else openNote(link, definition);
    });
    bound += 1;
  }
  return bound;
}

const count = bindInlineGlossary();
document.documentElement.dataset.researchInlineGlossary = String(count);
