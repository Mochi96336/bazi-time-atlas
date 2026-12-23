// The home page fits the window: with or without 工具 open there is nothing to
// scroll to, and opening 工具 leaves the wheel the same height. The 四柱結構
// panel opens below the tools row, and the research view (which does scroll)
// shows no scrollbar, so the wheel keeps its width on the way in and out.
import { BASE, launch, sleep, viewport } from "./research-checks/cdp.mjs";

const SIZES = [[1280, 720], [1536, 730], [1920, 950], [1024, 768], [390, 844]];
const measure = `(() => {
  scrollTo(0, 99999);
  const scrolled = scrollY;
  scrollTo(0, 0);
  return { scrolled, height:Math.round(document.querySelector("#kinetic-instrument").getBoundingClientRect().height) };
})()`;

async function until(b, expression, label) {
  for (let i = 0; i < 200; i++) {
    if (await b.ev(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return;
    await sleep(100);
  }
  throw new Error(label);
}

const b = await launch();
try {
  for (const [width, height] of SIZES) {
    const size = `${width}x${height}`;
    await viewport(b, width, height);
    await b.send("Page.navigate", { url:"about:blank" });
    await b.send("Page.navigate", { url:`${BASE}/?instant=2026-10-14T09:00:00.000Z` });
    await until(b, `document.readyState === "complete" && document.querySelector("#kinetic-wheel").getAttribute("viewBox")
      && document.querySelector("#kinetic-wheel").childElementCount`, `${size}: the home did not load`);
    await sleep(500);
    const home = await b.ev(measure);
    if (home.scrolled) throw new Error(`${size}: the home scrolls ${home.scrolled}px`);
    if (width > 820) {
      await b.ev(`document.querySelector("#analysis-toggle").click(), 1`);
      await until(b, `document.querySelector("#kinetic-instrument").dataset.analysisOpen === "true"`, `${size}: 工具 did not open`);
      await sleep(800);
      const tools = await b.ev(measure);
      if (tools.scrolled) throw new Error(`${size}: the home scrolls ${tools.scrolled}px with 工具 open`);
      if (tools.height !== home.height) throw new Error(`${size}: 工具 changes the wheel height from ${home.height} to ${tools.height}`);
      await b.ev(`document.querySelector(".atlas-visible-ten-gods-cell").click(), 1`);
      await until(b, `document.querySelector("#ganzhi-inspector").getBoundingClientRect().height > 100`, `${size}: 四柱結構 did not open`);
      const gap = await b.ev(`document.querySelector("#ganzhi-inspector").getBoundingClientRect().top
        - document.querySelector(".instrument-toolbar").getBoundingClientRect().bottom`);
      if (!(gap >= 0)) throw new Error(`${size}: 四柱結構 covers ${-gap}px of the tools row`);
    }
    console.log(`ok ${size}`);
  }
  await b.send("Page.navigate", { url:`${BASE}/?view=research` });
  await until(b, "globalThis.__research?.ready", "the research view did not load");
  const bar = await b.ev("getComputedStyle(document.documentElement).scrollbarWidth");
  if (bar !== "none") throw new Error(`the research view shows a scrollbar (${bar})`);
  console.log("ok research scrollbar");
} finally {
  b.close();
}
