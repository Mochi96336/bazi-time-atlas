// Entering 研究 with any of the home's tools in use closes them: nothing of
// the tools stays usable, 分類 leaves no colours on the wheel, and Back shows
// the plain home. Checked on desktop and phone, and for a direct address.
import { BASE, launch, sleep, viewport } from "./research-checks/cdp.mjs";

const HOME = `${BASE}/?instant=2026-10-14T09:00:00.000Z`;
const TOOLS = {
  "工具": null,
  "太陽時": "#solar-time-tool-button",
  "找時間": "#inverse-time-search-button",
  "分類": "#classification-overlay-button",
  "四柱結構": ".atlas-visible-ten-gods-cell"
};
// Anything still open, or any home control a reader could press.
const leftovers = `(() => {
  const { analysisOpen, inverseTimeSearch, classificationOverlay, ganzhiInspectorOpen, instantEditorOpen } = document.querySelector("#kinetic-instrument").dataset;
  const left = [...document.querySelectorAll(".kinetic-shell :is(button, input, select), #mobile-time-dock :is(button, input)")]
    .filter(node => !node.closest("#research-ui") && node.checkVisibility({ visibilityProperty:true })).map(node => node.id || node.textContent.trim());
  if (analysisOpen === "true") left.push("tools open");
  if (inverseTimeSearch === "active") left.push("找時間 active");
  if (classificationOverlay === "on") left.push("分類 colours on");
  if (ganzhiInspectorOpen === "true") left.push("四柱結構 open");
  if (instantEditorOpen === "true") left.push("editor open");
  return left.join(", ");
})()`;

async function until(b, expression, label) {
  for (let i = 0; i < 200; i++) {
    if (await b.ev(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return;
    await sleep(100);
  }
  throw new Error(label);
}
async function open(b, url) {
  await b.send("Page.navigate", { url:"about:blank" });
  await b.send("Page.navigate", { url });
}
const inResearch = `globalThis.__research?.ready && document.body.dataset.view === "research"`;

async function check(width, height) {
  const b = await launch();
  try {
    await viewport(b, width, height);
    for (const [name, selector] of Object.entries(TOOLS)) {
      const label = `${width}x${height} ${name}`;
      await open(b, HOME);
      await until(b, `document.readyState === "complete" && document.querySelector("#kinetic-instrument").dataset.selectedInstantMs
        && document.querySelector("#inverse-time-search-button")`, `${label}: the home did not load`);
      await b.ev(`document.querySelector("#analysis-toggle").click(), 1`);
      if (selector) {
        await until(b, `document.querySelector('${selector}').checkVisibility()`, `${label}: no control`);
        await b.ev(`document.querySelector('${selector}').click(), 1`);
      }
      await sleep(300);
      if (!(await b.ev(leftovers)).includes("tools open")) throw new Error(`${label}: 工具 did not open`);
      await b.ev(`document.querySelector(".site-nav .research-link").click(), 1`);
      await until(b, inResearch, `${label}: research did not open`);
      const left = await b.ev(leftovers);
      if (left) throw new Error(`${label}: still there in research: ${left}`);
      await b.ev("history.back(), 1");
      await until(b, `document.body.dataset.view !== "research" && document.querySelector("#analysis-toggle").checkVisibility()`,
        `${label}: Back did not return to the plain home`);
      console.log(`ok ${label}`);
    }
    await open(b, `${BASE}/?view=research&tools=1&classification=1`);
    await until(b, inResearch, "direct address: research did not open");
    const left = await b.ev(leftovers);
    if (left) throw new Error(`${width}x${height} direct address: still there in research: ${left}`);
    console.log(`ok ${width}x${height} direct address`);
  } finally {
    b.close();
  }
}

await Promise.all([check(1280, 720), check(390, 844)]);
