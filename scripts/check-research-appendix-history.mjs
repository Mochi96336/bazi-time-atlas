// Back inside the research appendix, with real keys and real time:
//   query  the address bar matches the figures shown after a change
//   focus  keyboard focus returns to the link that was followed
//   hint   從頭再看 from the conclusion brings the opening hint back
// (Not --virtual-time-budget: it produces no real frames, and the research
// view needs them to lay out its scroll height.)
import { BASE, launch, sleep, viewport } from "./research-checks/cdp.mjs";

const TOC_LINK = '.research-appendix-toc a[href="#research-lab"]';

function equal(actual, expected, label) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

async function until(b, expression, label) {
  for (let i = 0; i < 200; i++) {
    if (await b.ev(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return;
    await sleep(100);
  }
  throw new Error(label);
}

async function press(b, key, code, text) {
  await b.send("Input.dispatchKeyEvent", { type:"keyDown", key, code:key, windowsVirtualKeyCode:code, text });
  await b.send("Input.dispatchKeyEvent", { type:"keyUp", key, code:key, windowsVirtualKeyCode:code });
}

async function followLabLink(b) {
  await b.send("Page.navigate", { url:`${BASE}/recurrence.html?date=2026-09-13&delta=0` });
  await until(b, `document.querySelector("#recurrence-instrument").dataset.deltaYears === "0"
    && document.querySelector("#target-instant-offset")
    && document.querySelector("#research-lab-fan").dataset.ready === "true"`, "the appendix did not load");
  await b.ev(`document.querySelector(".research-appendix-directory").open = true, document.querySelector('${TOC_LINK}').focus(), 1`);
  await press(b, "Enter", 13, "\r");
  await until(b, `location.hash === "#research-lab" && document.activeElement.id === "research-lab-title"`,
    "Enter did not reach the lab heading");
}

async function back(b) {
  await b.ev("history.back(), 1");
  await until(b, `location.hash === "" && scrollY < 5`, "Back did not return to the contents");
}

const cases = {
  async query(b) {
    await followLabLink(b);
    const boundary = await b.ev(`(() => {
      const fire = (node, value, ...types) => { node.value = value; for (const type of types) node.dispatchEvent(new Event(type, { bubbles:true })); };
      fire(document.querySelector("#delta-number"), "1980", "input", "change");
      const boundary = document.querySelector("#day-boundary-convention");
      fire(boundary, boundary.options[1].value, "change");
      return boundary.value;
    })()`);
    await until(b, `document.querySelector("#recurrence-instrument").dataset.deltaYears === "1980"
      && location.search.includes("delta=1980") && location.search.includes("dayBoundary=")`, "the change did not reach the query");
    await back(b);
    equal(await b.ev(`document.querySelector("#recurrence-instrument").dataset.deltaYears`), "1980", "Back must keep the calculation");
    equal(await b.ev(`new URLSearchParams(location.search).get("delta")`), "1980", "the query must match the calculation");
    equal(await b.ev(`new URLSearchParams(location.search).get("dayBoundary")`), boundary, "the query must match the clock settings");
  },
  async focus(b) {
    await followLabLink(b);
    await back(b);
    equal(await b.ev(`document.activeElement === document.querySelector('${TOC_LINK}')`), true, "Back must return focus to the followed link");
    await press(b, "Tab", 9);
    equal(await b.ev("document.activeElement.hash"), "#research-glossary", "Tab must continue through the contents");
    await b.ev("history.forward(), 1");
    await until(b, `location.hash === "#research-lab" && document.activeElement.id === "research-lab-title"`,
      "Forward must return focus to the lab heading");
  },
  async hint(b) {
    await b.send("Page.navigate", { url:`${BASE}/?view=research#conclusion` });
    await until(b, `__research.ready && document.body.dataset.researchScene === "end"`, "the conclusion did not open");
    equal(await b.ev(`document.querySelector("#research-hint").classList.contains("gone")`), true, "the hint must stay out of the conclusion");
    await b.ev(`document.querySelector("#research-again").click(), 1`);
    await until(b, `document.body.dataset.researchScene === "open0" && !document.querySelector("#research-hint").classList.contains("gone")`,
      "從頭再看 did not return to the opening");
    // hidden by opacity, so read what is painted once the fade is over
    await sleep(1500);
    equal(await b.ev(`getComputedStyle(document.querySelector("#research-hint")).opacity`), "1", "the opening hint must be visible");
  }
};

const failures = [];
for (const [name, run] of Object.entries(cases)) {
  const b = await launch();
  try {
    await viewport(b, 1280, 800);
    await run(b);
    console.log("[appendix-history] PASS", name);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  } finally {
    b.close();
  }
}
if (failures.length) {
  console.error(`Error: appendix history failed: ${failures.join(" | ")}`);
  process.exit(1);
}
