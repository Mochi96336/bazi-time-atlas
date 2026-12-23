import { spawnSync } from "node:child_process";

const baseURL = process.env.BASE_URL ?? "http://127.0.0.1:4173/";

function findBrowser() {
  if (process.env.CHROMIUM_BIN) return process.env.CHROMIUM_BIN;
  for (const candidate of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
    const probe = spawnSync("sh", ["-lc", `command -v ${candidate}`], { encoding:"utf8" });
    if (probe.status === 0 && probe.stdout.trim()) return probe.stdout.trim();
  }
  throw new Error("No system Chromium/Chrome executable found");
}

function attr(tag, name) {
  return tag.match(new RegExp(`${name}="([^"]*)"`))?.[1] ?? null;
}

function tagById(dom, id) {
  return dom.match(new RegExp(`<[^>]+id="${id}"[^>]*>`))?.[0] ?? "";
}

function dump() {
  const url = new URL("scripts/fixtures/view-shells.html", baseURL).href;
  const result = spawnSync(findBrowser(), [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--force-device-scale-factor=1",
    "--hide-scrollbars",
    "--run-all-compositor-stages-before-draw",
    "--virtual-time-budget=6500",
    "--window-size=1700,2200",
    "--dump-dom",
    url
  ], { encoding:"utf8", maxBuffer:12 * 1024 * 1024 });
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? "");
    throw new Error(`cross-view shell probe failed: ${url}`);
  }
  return { url, dom:result.stdout };
}

function requireEqual(actual, expected, message, url) {
  if (actual !== expected) throw new Error(`${message}: expected ${expected}, got ${actual}: ${url}`);
}

function looksDarkOrTranslucent(token) {
  if (!token || token === "missing") return false;
  const [backgroundColor, backgroundImage] = token.split("|");
  if (backgroundImage && backgroundImage !== "none") return true;
  const rgba = backgroundColor?.match(/rgba?\(([^)]+)\)/);
  if (!rgba) return false;
  const values = rgba[1].split(/[ ,/]+/).filter(Boolean).map(Number);
  const [r, g, b, a = 1] = values;
  if (![r, g, b, a].every(Number.isFinite)) return false;
  if (a < 0.2) return true;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 130;
}

const { url, dom } = dump();
const probe = tagById(dom, "probe");
if (!probe || attr(probe, "data-ready") !== "true") {
  throw new Error(`cross-view shell fixture did not settle: ${url}`);
}

const expectedNav = "時間圖譜|研究";
const navIds = ["atlasmobile", "recurrencemobile", "birthmobile", "sexagenarymobile", "sexagenarydesktop"];
for (const id of navIds) {
  requireEqual(attr(probe, `data-${id}-nav`), expectedNav, `${id} navigation drifted`, url);
  requireEqual(attr(probe, `data-${id}-research-count`), "1", `${id} must expose one research destination`, url);
  requireEqual(attr(probe, `data-${id}-research-last`), "true", `${id} research destination must remain last`, url);
  requireEqual(attr(probe, `data-${id}-research-class`), "true", `${id} research destination lost its secondary role class`, url);
  requireEqual(attr(probe, `data-${id}-research-href`), id === "recurrencemobile" ? "./recurrence.html" : "./?view=research", `${id} research destination changed target`, url);

  const researchSize = Number.parseFloat(attr(probe, `data-${id}-research-font-size`) ?? "");
  const primarySize = Number.parseFloat(attr(probe, `data-${id}-primary-font-size`) ?? "");
  if (!Number.isFinite(researchSize) || !Number.isFinite(primarySize) || !(researchSize < primarySize)) {
    throw new Error(`${id} research destination must be visually subordinate (${researchSize} !< ${primarySize}): ${url}`);
  }
}
requireEqual(attr(probe, "data-all-nav-match"), "true", "cross-view navigation contract failed", url);

for (const id of ["atlasmobile", "recurrencemobile", "birthmobile", "sexagenarymobile"]) {
  requireEqual(attr(probe, `data-${id}-width`), "390", `${id} is not a true 390px viewport`, url);
}
requireEqual(attr(probe, "data-sexagenarydesktop-width"), "1200", "sexagenary desktop fixture width drifted", url);

requireEqual(attr(probe, "data-recurrence-lede-hidden"), "false", "Research question must remain visible in the mobile first-screen flow", url);
requireEqual(attr(probe, "data-recurrence-scope-hidden"), "true", "Recurrence mobile model scope note must stay out of the first-screen instrument flow", url);
requireEqual(attr(probe, "data-recurrence-outline-visible"), "true", "Recurrence mobile lost its compact three-part research outline", url);
requireEqual(attr(probe, "data-recurrence-outline-count"), "3", "Recurrence research outline must expose exactly three existing task owners", url);
requireEqual(attr(probe, "data-recurrence-reading-fans-visible"), "true", "01 and lab cycle fans must be drawn outside any disclosure", url);
requireEqual(attr(probe, "data-recurrence-lab-tools-closed"), "true", "The original phase fan and its tools belong in the closed researcher-tools disclosure", url);
requireEqual(attr(probe, "data-recurrence-phase-fan-primary-visible"), "true", "Original three-cycle fan must stay complete (not a nested disclosure) once researcher tools are open", url);
requireEqual(attr(probe, "data-recurrence-sexagenary-details-open"), "false", "60-day supporting evidence must stay closed by default", url);
requireEqual(attr(probe, "data-recurrence-sexagenary-after-derivation"), "true", "60 Ganzhi source must sit after the lab's cycle fan and before the researcher tools", url);
requireEqual(attr(probe, "data-recurrence-task-nav-visible"), "false", "Retired Research task-card navigation returned", url);
requireEqual(attr(probe, "data-recurrence-task-head-before-instrument"), "true", "Recurrence mobile must introduce section 01 before the instrument", url);
requireEqual(attr(probe, "data-recurrence-delta-controls-after-instrument"), "true", "Recurrence Δ settings must leave the year-strip header and live with the lower derivation rail", url);
requireEqual(attr(probe, "data-recurrence-delta-rail-owns-zero"), "true", "Zero-year baseline must stay in the canonical six-step derivation data even when the selected ladder hides it visually", url);
requireEqual(attr(probe, "data-recurrence-derivation-grammar"), "condition-ladder", "Research 01 must use the selected condition-ladder grammar", url);
requireEqual(attr(probe, "data-recurrence-local-year-day-visible"), "true", "The first local Year+Day recurrence must be visible and identified in the derivation rail", url);
requireEqual(attr(probe, "data-recurrence-primary-comparison-ready"), "true", "Primary named Year/Day comparison did not initialize", url);
requireEqual(attr(probe, "data-recurrence-no-giant-cards"), "true", "Two giant Year/Day cards must be absent; base/target must live inline on the original Year bar", url);
requireEqual(attr(probe, "data-recurrence-derivation-thesis-starts-in-first-viewport"), "true", "Research answer must start in the first mobile viewport and the derivation thesis must precede the date explorer", url);
requireEqual(attr(probe, "data-recurrence-discrete-tools-open-in-lab"), "true", "Research tools must be open inside the lab, not behind a disclosure", url);
requireEqual(attr(probe, "data-recurrence-year-day-single-owner"), "true", "Single-date Year/Day evidence must keep one owner without duplicating the zero-year baseline", url);
requireEqual(attr(probe, "data-recurrence-comparison-before-fan"), "true", "Named Year/Day comparison must precede the primary phase instrument", url);
requireEqual(attr(probe, "data-recurrence-candidate-in-delta-dock"), "true", "Recurrence candidates must share the time-displacement owner", url);
requireEqual(attr(probe, "data-recurrence-candidate-in-toolbar"), "false", "Recurrence candidates leaked back into the instrument toolbar", url);
requireEqual(attr(probe, "data-recurrence-delta-number-in-dock"), "true", "Recurrence numeric displacement control left the unified dock", url);
requireEqual(attr(probe, "data-recurrence-delta-slider-public"), "true", "Recurrence slider must remain visibly exposed beside the lower derivation rail", url);
requireEqual(attr(probe, "data-recurrence-delta-play-visible"), "true", "Recurrence time progression must expose one canonical Play control", url);
requireEqual(attr(probe, "data-recurrence-candidate-count"), "6", "Canonical recurrence candidates changed count", url);
requireEqual(attr(probe, "data-recurrence-duplicate-candidates-hidden"), "true", "Other time must not visibly repeat the public recurrence candidates", url);
requireEqual(attr(probe, "data-recurrence-shift-toolbar-one-row"), "true", "Other time toolbar must remain one physical row while open", url);
requireEqual(attr(probe, "data-recurrence-question-text"), "八字多久會重複一次？", "Research question changed", url);
// The opening answers in one sentence, then a to-scale overview; no alignment table.
requireEqual(attr(probe, "data-recurrence-alignment-count"), "0", "Research opening must not bring back the alignment table", url);
requireEqual(attr(probe, "data-recurrence-next-text"), "橫線是時間，按比例畫：1,980 年只是 24,000 年的一小段。", "Research overview caption changed", url);
requireEqual(attr(probe, "data-recurrence-spine-discrete"), "曆法上三個循環全部對上", "Research discrete spine lost fixed main-story state", url);
requireEqual(attr(probe, "data-recurrence-spine-astronomy"), "但真正的節氣沒有回來", "Research astronomy spine lost fixed main-story state", url);
requireEqual(attr(probe, "data-recurrence-spine-evidence"), "所以 24,000 年不是四柱的週期", "Research evidence spine lost fixed main-story state", url);

for (const [label, dataName, minHeight] of [
  ["research outline link", "data-recurrence-outline-link-height", 42],
  ["numeric displacement input", "data-recurrence-delta-number-height", 32],
  ["base-date input", "data-recurrence-base-date-input-height", 32],
  ["selected-date input", "data-recurrence-target-date-input-height", 42],
  ["model-boundary disclosure", "data-recurrence-model-boundary-summary-height", 42],
  ["displacement slider", "data-recurrence-delta-slider-height", 32],
  ["time-progression play", "data-recurrence-delta-play-height", 28],
  ["direct-time input", "data-recurrence-jump-instant-height", 32],
  ["relative-step button", "data-recurrence-delta-step-button-height", 32],
  ["base-editor summary", "data-recurrence-base-editor-summary-height", 32]
]) {
  const height = Number(attr(probe, dataName));
  if (!Number.isFinite(height) || height < minHeight) {
    throw new Error(`Recurrence mobile ${label} fell below its interaction floor (${height}px < ${minHeight}px): ${url}`);
  }
}

const outlineTop = Number(attr(probe, "data-recurrence-outline-top"));
const outlineBottom = Number(attr(probe, "data-recurrence-outline-bottom"));
const outlineHeight = Number(attr(probe, "data-recurrence-outline-height"));
const taskHeadTop = Number(attr(probe, "data-recurrence-task-head-top"));
const taskHeadBottom = Number(attr(probe, "data-recurrence-task-head-bottom"));
const phaseFanTop = Number(attr(probe, "data-recurrence-phase-fan-panel-top"));
const phaseFanHeight = Number(attr(probe, "data-recurrence-phase-fan-panel-height"));
const phaseFanWidth = Number(attr(probe, "data-recurrence-phase-fan-panel-width"));
const instrumentHeight = Number(attr(probe, "data-recurrence-instrument-height"));
const comparisonTop = Number(attr(probe, "data-recurrence-primary-comparison-top"));
const comparisonBottom = Number(attr(probe, "data-recurrence-primary-comparison-bottom"));
const sexagenaryDetailsHeight = Number(attr(probe, "data-recurrence-sexagenary-details-height"));
const astronomyTransitionBottom = Number(attr(probe, "data-recurrence-astronomy-transition-bottom"));
const astronomyTaskTop = Number(attr(probe, "data-recurrence-astronomy-task-top"));
const derivationTop = Number(attr(probe, "data-recurrence-derivation-top"));
const deltaSettingsHeight = Number(attr(probe, "data-recurrence-delta-settings-height"));
const zeroDeltaStepHeight = Number(attr(probe, "data-recurrence-zero-delta-step-height"));
const publicDeltaSliderWidth = Number(attr(probe, "data-recurrence-public-delta-slider-width"));
const shiftToolbarHeight = Number(attr(probe, "data-recurrence-shift-toolbar-height"));
if (
  ![outlineTop, outlineBottom, outlineHeight, taskHeadTop, taskHeadBottom, comparisonTop, comparisonBottom, phaseFanTop, derivationTop].every(Number.isFinite)
  || !(outlineTop < outlineBottom && outlineBottom <= taskHeadTop && taskHeadTop < taskHeadBottom
    // Research redesign R2: the fan is 01's figure; the named Year/Day
    // comparison and Δ rail follow it inside the opened "try it" tools.
    && taskHeadBottom < phaseFanTop && phaseFanTop < comparisonTop
    && comparisonTop < comparisonBottom && comparisonBottom <= derivationTop)
  || outlineHeight > 280
) {
  throw new Error(
    `Recurrence mobile outline must stay compact and preserve the 01 reading order ` +
    `(outline=${outlineTop}..${outlineBottom}/h${outlineHeight}, task=${taskHeadTop}..${taskHeadBottom}, namedCycle=${comparisonTop}..${comparisonBottom}, phaseFanRail=${phaseFanTop}, deltaRail=${derivationTop}): ${url}`
  );
}
// The primary phase fan must occupy actual layout space instead of being a
// hidden disclosure. Preserve its complete diagram and ensure it fits 390px.
if (
  !Number.isFinite(phaseFanHeight) || !Number.isFinite(instrumentHeight) ||
  !Number.isFinite(phaseFanWidth) || instrumentHeight <= 0 ||
  phaseFanHeight < instrumentHeight || phaseFanWidth < 300 || phaseFanWidth > 390 ||
  !(phaseFanTop + phaseFanHeight <= derivationTop)
) {
  throw new Error(`Research primary phase fan must remain fully laid out before Δ controls (fan=${phaseFanWidth}x${phaseFanHeight}, instrument=${instrumentHeight}, next=${derivationTop}): ${url}`);
}
if (
  !Number.isFinite(deltaSettingsHeight)
  || !Number.isFinite(zeroDeltaStepHeight)
  || !Number.isFinite(publicDeltaSliderWidth)
  || deltaSettingsHeight < 32
  || deltaSettingsHeight > 40
  || zeroDeltaStepHeight !== 0
  || publicDeltaSliderWidth < 170
  || !Number.isFinite(shiftToolbarHeight)
  || shiftToolbarHeight < 44
  || shiftToolbarHeight > 52
) {
  throw new Error(
    "Lower time-progression rail must expose a usable slider, readable Play/Other time controls and keep the superseded zero-year card hidden under the condition ladder " +
    "(settings=" + deltaSettingsHeight + ", sliderW=" + publicDeltaSliderWidth +
    ", zeroStep=" + zeroDeltaStepHeight + ", shiftToolbarH=" + shiftToolbarHeight + "): " + url
  );
}
// Research redesign R5: every disclosure row shares one 48px touch target.
if (!Number.isFinite(sexagenaryDetailsHeight) || sexagenaryDetailsHeight < 44 || sexagenaryDetailsHeight > 56) {
  throw new Error(`60-day supporting evidence must collapse to one compact rail by default (${sexagenaryDetailsHeight}px): ${url}`);
}
if (!Number.isFinite(astronomyTransitionBottom) || !Number.isFinite(astronomyTaskTop) || astronomyTaskTop <= astronomyTransitionBottom) {
  throw new Error(`Research section 02 must remain after the 01→02 transition (${astronomyTransitionBottom}px → ${astronomyTaskTop}px): ${url}`);
}

requireEqual(attr(probe, "data-birth-color-scheme"), "dark", "Birth left the dark instrument color scheme", url);
requireEqual(attr(probe, "data-sex-color-scheme"), "dark", "legacy Ganzhi mobile redirect left the Atlas dark instrument color scheme", url);
requireEqual(attr(probe, "data-sex-desktop-color-scheme"), "dark", "bare legacy Sexagenary redirect left the Atlas dark instrument color scheme", url);
// Repair C2: Birth shares the site field tokens (--site-field-raised).
if (!/^#?0e121a$/i.test(attr(probe, "data-birth-paper") ?? "")) {
  throw new Error(`Birth paper token drifted from the instrument shell (${attr(probe, "data-birth-paper")}): ${url}`);
}

const controlsTop = Number(attr(probe, "data-birth-controls-top"));
const stageTop = Number(attr(probe, "data-birth-stage-top"));
if (!Number.isFinite(controlsTop) || !Number.isFinite(stageTop) || !(controlsTop < stageTop)) {
  throw new Error(`Birth mobile editor must precede the result stage (${controlsTop} !< ${stageTop}): ${url}`);
}
requireEqual(attr(probe, "data-birth-field-hint-hidden"), "true", "Birth mobile verbose field hint returned to primary flow", url);
requireEqual(attr(probe, "data-birth-time-basis-hidden"), "true", "Birth mobile verbose time-basis note returned to primary flow", url);

for (const [name, dataName] of [
  ["solar preview", "data-birth-solar-surface"],
  ["Ten Gods derivation", "data-birth-ten-god-surface"],
  ["relation topology", "data-birth-relation-surface"]
]) {
  const token = attr(probe, dataName);
  if (!looksDarkOrTranslucent(token)) {
    throw new Error(`Birth ${name} regressed to a bright report surface (${token}): ${url}`);
  }
}

requireEqual(attr(probe, "data-sex-legacy-wheel-absent"), "true", "legacy Ganzhi mobile URL still owns an independent Sexagenary wheel", url);
requireEqual(attr(probe, "data-sex-reference-visible"), "true", "legacy Ganzhi mobile URL did not open the Atlas reference inspector", url);
requireEqual(attr(probe, "data-sex-reference-mode"), "reference", "legacy Ganzhi mobile URL was mistaken for contextual pillar inspection", url);
requireEqual(attr(probe, "data-sex-reference-pillar"), "", "standalone Ganzhi reference incorrectly claimed pillar ownership", url);
requireEqual(attr(probe, "data-sex-reference-ganzhi"), "丁卯", "legacy Ganzhi mobile URL resolved the wrong reference item", url);
requireEqual(attr(probe, "data-sex-reference-ready"), "true", "legacy Ganzhi mobile reference failed to resolve", url);
requireEqual(attr(probe, "data-sex-reference-ordinal"), "04 / 60", "legacy Ganzhi mobile ordinal drifted", url);
requireEqual(attr(probe, "data-sex-reference-stem-name"), "丁", "Atlas reference stem did not follow the legacy ?ganzhi=丁卯 selection", url);
requireEqual(attr(probe, "data-sex-reference-stem-meta"), "陰 · 火 · 4 / 10", "Atlas reference stem metadata is stale or incomplete", url);
requireEqual(attr(probe, "data-sex-reference-branch-name"), "卯", "Atlas reference branch did not follow the legacy selection", url);
requireEqual(attr(probe, "data-sex-reference-branch-meta"), "陰 · 木 · 4 / 12", "Atlas reference branch metadata is stale or incomplete", url);
requireEqual(attr(probe, "data-sex-reference-grid-count"), "60", "Atlas standalone reference lost the full 60-item disclosure", url);

requireEqual(attr(probe, "data-sex-desktop-legacy-wheel-absent"), "true", "bare legacy Sexagenary URL still owns an independent wheel", url);
requireEqual(attr(probe, "data-sex-desktop-reference-visible"), "true", "bare legacy Sexagenary URL did not open the Atlas reference inspector", url);
requireEqual(attr(probe, "data-sex-desktop-reference-mode"), "reference", "bare legacy Sexagenary URL was mistaken for contextual pillar inspection", url);
requireEqual(attr(probe, "data-sex-desktop-reference-pillar"), "", "bare legacy Sexagenary default incorrectly claimed pillar ownership", url);
requireEqual(attr(probe, "data-sex-desktop-reference-ganzhi"), "甲子", "bare legacy Sexagenary URL did not preserve its historical default 甲子 selection", url);
requireEqual(attr(probe, "data-sex-desktop-reference-ready"), "true", "bare legacy Sexagenary default reference failed to resolve", url);
requireEqual(attr(probe, "data-sex-desktop-reference-ordinal"), "01 / 60", "bare legacy Sexagenary default ordinal drifted", url);
requireEqual(attr(probe, "data-sex-desktop-reference-stem-name"), "甲", "bare legacy Sexagenary default stem drifted", url);
requireEqual(attr(probe, "data-sex-desktop-reference-branch-name"), "子", "bare legacy Sexagenary default branch drifted", url);
requireEqual(attr(probe, "data-sex-desktop-reference-grid-count"), "60", "bare legacy Sexagenary default lost the full 60-item disclosure", url);

console.log(`[view-shells] PASS two-destination nav + legacy Ganzhi routing + concise first-screen Research: ${url}`);