import {
  GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD,
  canonicalRecurrenceCandidates,
  findFirstLocalYearSequenceDayRecurrence,
  recurrenceState,
  validateGregorianDate
} from "./recurrence/gregorian-cycle.js";
import { BERGER_MODEL } from "./recurrence/berger-orbit.js";
import { projectOriginalStripSelection } from "./recurrence/original-strip-date-projection.js";
import { projectExplicitResearchTargetDate } from "./recurrence/explicit-target-date-projection.js";
import { createDeltaPlaybackController } from "./recurrence/delta-playback-controller.js";
import {
  phaseAngleOnFan,
  phaseFanCells,
  signedShortestPhase
} from "./recurrence/phase-fan-geometry.js";
import { publishResearchTimeSelection } from "./research/research-time-state.js";
import { zeroPhaseRadialRuns } from "./recurrence/phase-fan-zero-seam.js";
import { explainDiscreteResult } from "./recurrence/discrete-reading.js";

const NS = "http://www.w3.org/2000/svg";
const CX = 600;
const CY = 820;
const CURSOR_ANGLE = -90;
const FAN_START = -170;
const FAN_END = -10;
const RING_LABEL_ANGLE = -148;
const MAX_GREGORIAN_YEAR = 10_000_000;
const FINE_SLIDER_MAX = GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD;
const PHASE_MODULUS = Object.freeze({ gregorian:400, year:60, day:60 });
const DELTA_PLAY_YEARS_PER_SECOND = 20;
const DEFAULT_FAN_VIEWBOX = "0 0 1200 720";
const MOBILE_FAN_VIEWBOX = "0 90 1200 630";
// R16's native zero-phase seam is the proposed default on this Draft branch.
// Keep a deliberate legacy fallback: ?r16-seam=0 restores the original solid
// reference line without modifying the phase model, ring geometry or labels.
const ZERO_SEAM_ENABLED = new URLSearchParams(location.search).get("r16-seam")!=="0";
const mobileFanMedia = window.matchMedia("(max-width: 480px)");
// Retain #614's independently reversible label polish (without touching
// the #617 native zero-phase seam or the frozen R16 ring palette).
const r16PolishOptIn = new URLSearchParams(location.search).get("r16-polish")==="1";

const svg = document.querySelector("#recurrence-wheel");
const instrument = document.querySelector("#recurrence-instrument");
const yearInput = document.querySelector("#base-year");
const monthInput = document.querySelector("#base-month");
const dayInput = document.querySelector("#base-day");
const selectedDateForm = document.querySelector("#research-target-date-form");
const selectedDateInput = document.querySelector("#research-target-date-input");
const selectedDateFeedback = document.querySelector("#research-target-date-feedback");
const deltaNumber = document.querySelector("#delta-number");
const deltaSlider = document.querySelector("#delta-slider");
const deltaPlayButton = document.querySelector("#research-delta-play");
const deltaPlayIcon = deltaPlayButton?.querySelector(".research-delta-play-icon");
const deltaPlayLabel = deltaPlayButton?.querySelector(".research-delta-play-label");
const jumpInstantForm = document.querySelector("#research-jump-instant-form");
const jumpInstantInput = document.querySelector("#research-jump-instant");
const deltaStep = document.querySelector("#research-delta-step");
const deltaStepMinus = document.querySelector("#research-delta-step-minus");
const deltaStepPlus = document.querySelector("#research-delta-step-plus");
const deltaNumberApply = document.querySelector("#research-delta-number-apply");
const baseEditor = document.querySelector("#research-base-editor");
const shiftFeedback = document.querySelector("#research-shift-feedback");
const candidateButtons = document.querySelector("#candidate-buttons");
const derivationSteps = document.querySelector("#discrete-derivation-steps");
const discreteRouteLocal = document.querySelector("#research-discrete-route-local");
const researchEntryLocal = document.querySelector('[data-research-entry="local"]');
const researchEntryGlobal = document.querySelector('[data-research-entry="global"]');
const cursorGroup = document.querySelector("#recurrence-cursor");
const DERIVATION_STRUCTURAL_DELTAS = Object.freeze([0, 400, 1200, 8000, 24_000]);

// Radial scale follows the same product grammar as the main atlas: shorter
// recurrence cycles live inside, longer cycles live outside. Astronomy remains
// the outer comparison layer rather than another discrete gear.
const ringSpecs = Object.freeze({
  day: { group: document.querySelector("#day-ring"), inner:270, outer:360, sectors:60, phasePerSector:1, modulus:60, className:"day-sector", displayLabel:"日序 · 60 日" },
  year: { group: document.querySelector("#year-ring"), inner:360, outer:450, sectors:60, phasePerSector:1, modulus:60, className:"year-sector", displayLabel:"年序 · 60 年" },
  gregorian: { group: document.querySelector("#gregorian-ring"), inner:450, outer:560, sectors:40, phasePerSector:10, modulus:400, className:"gregorian-sector", displayLabel:"公曆結構 · 400 年" }
});

let currentBase = { year:2026, month:9, day:13 };
let currentDelta = 0;
let lastRenderedDelta = null;
const ARRIVAL_DELTA_SOURCES = new Set(["entry-local", "entry-global", "derivation", "canonical"]);
let candidateStates = [];
let deltaPlaybackController = null;

function polar(radius, angleDegrees) {
  const angle = angleDegrees * Math.PI / 180;
  return { x:CX + Math.cos(angle) * radius, y:CY + Math.sin(angle) * radius };
}

function annularSectorPath(inner, outer, startDegrees, endDegrees) {
  let end = endDegrees;
  while (end <= startDegrees) end += 360;
  const span = end - startDegrees;
  const p1 = polar(outer, startDegrees);
  const p2 = polar(outer, end);
  const p3 = polar(inner, end);
  const p4 = polar(inner, startDegrees);
  return `M ${p1.x.toFixed(3)} ${p1.y.toFixed(3)} A ${outer} ${outer} 0 ${span > 180 ? 1 : 0} 1 ${p2.x.toFixed(3)} ${p2.y.toFixed(3)} L ${p3.x.toFixed(3)} ${p3.y.toFixed(3)} A ${inner} ${inner} 0 ${span > 180 ? 1 : 0} 0 ${p4.x.toFixed(3)} ${p4.y.toFixed(3)} Z`;
}

function arcPath(radius, startDegrees, endDegrees) {
  const p1 = polar(radius, startDegrees);
  const p2 = polar(radius, endDegrees);
  return `M ${p1.x.toFixed(3)} ${p1.y.toFixed(3)} A ${radius} ${radius} 0 0 1 ${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`;
}

function svgEl(tag, attrs = {}, parent = svg) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  parent.appendChild(node);
  return node;
}

function setText(id, value) {
  const node = document.querySelector(`#${id}`);
  if (node) node.textContent = value;
}

function formatSigned(value) {
  if (value === 0) return "0";
  return `${value > 0 ? "+" : "−"}${Math.abs(value)}`;
}

function renderGuides() {
  const group = document.querySelector("#recurrence-guides");
  for (const [key, spec] of Object.entries(ringSpecs)) {
    svgEl("path", {
      d:annularSectorPath(spec.inner + 2, spec.outer - 2, FAN_START, FAN_END),
      class:`phase-band phase-band-${key}`
    }, group);
  }
  [270, 360, 450, 560].forEach(radius => {
    svgEl("path", { d:arcPath(radius, FAN_START, FAN_END), class:"recurrence-guide" }, group);
  });
}

function renderRing(key) {
  const spec = ringSpecs[key];
  const cells = phaseFanCells({ modulus:spec.modulus, sectors:spec.sectors, fanStart:FAN_START, fanEnd:FAN_END });
  spec.group.classList.add("recurrence-track", "phase-gauge-track");
  spec.group.dataset.phaseGeometry = "signed-shortest-fan";
  spec.group.dataset.phaseModulus = String(spec.modulus);
  spec.group.dataset.radialScale = key;

  for (const cell of cells) {
    svgEl("path", {
      d:annularSectorPath(spec.inner, spec.outer, cell.startAngle + .06, cell.endAngle - .06),
      class:`phase-sector ${spec.className}`,
      "data-phase-cell":cell.index,
      "data-signed-start":cell.signedStart
    }, spec.group);

    const tickAngle = cell.startAngle;
    const major = cell.index % 10 === 0 || cell.index === spec.sectors / 2;
    const p1 = polar(spec.outer - (major ? 10 : 5), tickAngle);
    const p2 = polar(spec.outer, tickAngle);
    svgEl("line", {
      x1:p1.x, y1:p1.y, x2:p2.x, y2:p2.y,
      class:`phase-tick${major ? " major" : ""}`
    }, spec.group);

    if (cell.index % 10 === 0 || cell.index === spec.sectors / 2) {
      const radius = (spec.inner + spec.outer) / 2;
      const angle = cell.startAngle + (cell.endAngle - cell.startAngle) / 2;
      const p = polar(radius, angle);
      const label = svgEl("text", {
        x:p.x,
        y:p.y,
        class:"phase-label",
        transform:`rotate(${angle + 90} ${p.x} ${p.y})`
      }, spec.group);
      label.textContent = formatSigned(cell.signedStart);
    }
  }

  const directLabelPoint = polar((spec.inner + spec.outer) / 2, RING_LABEL_ANGLE);
  const directLabel = svgEl("text", {
    x:directLabelPoint.x,
    y:directLabelPoint.y,
    class:`phase-ring-name phase-ring-name-${key}`,
    "data-phase-ring-label":key
  }, spec.group);
  directLabel.textContent = spec.displayLabel;
}

function renderCursor() {
  // R16's original baseline crosses every ring, even when no phase is closed.
  // In native mode the zero direction is a faint reference, not a claim
  // that the three phase cycles are all aligned.
  if(ZERO_SEAM_ENABLED){
    // Keep the *reference* zero direction readable even when no ring returns.
    // A faint, dashed datum is not a connected return seam; exact closures
    // below are the only bright solid geometry within the annuli.
    const from=polar(270,CURSOR_ANGLE),to=polar(560,CURSOR_ANGLE);
    svgEl("line",{
      x1:from.x,y1:from.y,x2:to.x,y2:to.y,
      class:"cursor-reference-guide", "aria-hidden":"true"
    },cursorGroup);
  }
  const sections=ZERO_SEAM_ENABLED ? [[258,270],[560,575]] : [[258,575]];
  for(const [innerRadius,outerRadius] of sections){
    const inner=polar(innerRadius,CURSOR_ANGLE);
    const outer=polar(outerRadius,CURSOR_ANGLE);
    svgEl("line",{x1:inner.x,y1:inner.y,x2:outer.x,y2:outer.y,class:"cursor-halo"},cursorGroup);
    svgEl("line",{x1:inner.x,y1:inner.y,x2:outer.x,y2:outer.y,class:"cursor-line"},cursorGroup);
  }
  const labelPoint = polar(595, CURSOR_ANGLE);
  const label = svgEl("text", { x:labelPoint.x, y:labelPoint.y, class:"cursor-label" }, cursorGroup);
  label.textContent = "基準 · 0";
}

// Only the *existing* nonzero phase text may be shifted. The pointer line,
// exact angular position, 160 sector boundaries and all static ring names
// remain the same. Use rendered text bounds rather than angle-specific hacks.
function avoidR16MobileNameCollisions() {
  if(!r16PolishOptIn)return;
  const labels=[...cursorGroup.querySelectorAll('.return-marker-label:not([data-phase-closed="true"])')];
  // Every pass is a fresh calculation. Otherwise orientation changes can
  // compound old offsets or leave mobile-sized text on the desktop.
  for(const label of labels){
    if(label.dataset.r16BaseX===undefined){
      label.dataset.r16BaseX=label.getAttribute("x");
      label.dataset.r16BaseY=label.getAttribute("y");
    }
    label.setAttribute("x",label.dataset.r16BaseX);
    label.setAttribute("y",label.dataset.r16BaseY);
    label.style.removeProperty("font-size");
    delete label.dataset.r16TextOffset;
    delete label.dataset.r16TextSize;
    delete label.dataset.r16AvoidFailed;
  }
  if(!mobileFanMedia.matches||!instrument.getClientRects().length)return;
  // At common closure all three phases are zero: there is no moving
  // label to place. Avoid measuring the fixed names needlessly.
  if(!labels.length){
    instrument.dataset.r16LayoutReads="0";
    return;
  }
  const names=[...svg.querySelectorAll("[data-phase-ring-label]")];
  const clearance=6; // CSS pixels (unaffected by SVG viewBox)
  let measuredRects=0;
  const measure=element=>{
    measuredRects++;
    return element.getBoundingClientRect();
  };
  const adjacent=(a,b)=>
    a.left<b.right+clearance&&a.right+clearance>b.left&&
    a.top<b.bottom+clearance&&a.bottom+clearance>b.top;
  // Fixed ring names do not change within a phase update. Share these
  // measured rectangles across all three moving labels.
  // Text the phone layout does not render (display:none) has no bounds and
  // cannot collide.
  const rendered=rect=>rect.width>0||rect.height>0;
  const fixedBounds=names.map(measure).filter(rendered);
  const positioned=[];
  for(const label of labels){
    // Earlier moving labels can change; the original ring-name rectangles
    // cannot. Evaluate candidate SVG translations without layout reads.
    const rivals=[...fixedBounds,...positioned.map(measure).filter(rendered)];
    const x=Number(label.getAttribute("x")),y=Number(label.getAttribute("y"));
    const originalSize=Number.parseFloat(getComputedStyle(label).fontSize);
    const initial=measure(label);
    if(!rendered(initial)||rivals.every(rect=>!adjacent(initial,rect))){
      positioned.push(label);continue;
    }
    const matrix=label.getScreenCTM();
    const offsets=[[0,0],[-12,-8],[12,-10],[20,-10],[-21,-13],
      [30,-14],[0,-18],[-26,0],[32,0],[-32,-15],
      [0,22],[40,-20],[-40,-20],[26,18],[-26,18],
      [-50,-15],[-55,0],[-64,-18],[-72,0],[-72,24],
      [50,-15],[55,0],[64,-18],[72,0],[72,24],
      [0,-32],[0,32],[-50,30],[50,30]];
    const sizes=[originalSize,26,23,20,17,14].filter((n,i,a)=>
      n<=originalSize&&a.indexOf(n)===i
    );
    let used=null;
    if(matrix){
      for(const fontSize of sizes){
        if(fontSize!==originalSize)label.style.fontSize=fontSize+"px";
        // One actual geometry measurement at each font size. Candidate
        // translations use the SVG-to-screen transform, with no writes.
        const rect=fontSize===originalSize?initial:measure(label);
        for(const [dx,dy] of offsets){
          const sx=matrix.a*dx+matrix.c*dy;
          const sy=matrix.b*dx+matrix.d*dy;
          const moved={
            left:rect.left+sx,right:rect.right+sx,
            top:rect.top+sy,bottom:rect.bottom+sy
          };
          if(rivals.every(rival=>!adjacent(moved,rival))){
            used={dx,dy,fontSize};break;
          }
        }
        if(used)break;
      }
    }
    if(!used){
      label.style.removeProperty("font-size");
      label.dataset.r16AvoidFailed="true";
    }else{
      // Commit the chosen location only once; the pointer line never moves.
      if(used.dx||used.dy){
        label.setAttribute("x",(x+used.dx).toFixed(3));
        label.setAttribute("y",(y+used.dy).toFixed(3));
        label.dataset.r16TextOffset=[used.dx,used.dy].join(",");
      }
      if(used.fontSize!==originalSize)label.dataset.r16TextSize=String(used.fontSize);
    }
    positioned.push(label);
  }
  instrument.dataset.r16LayoutReads=String(measuredRects);
}

let r16ReflowRequest=0;
let r16ReflowSettledTimer=0;
function scheduleR16LabelReflow(){
  if(!r16PolishOptIn)return;
  if(r16ReflowRequest)cancelAnimationFrame(r16ReflowRequest);
  if(r16ReflowSettledTimer)clearTimeout(r16ReflowSettledTimer);
  // Flush current layout immediately; a closed <details> has empty bounds,
  // so this can be a no-op until it has been opened.
  avoidR16MobileNameCollisions();
  // Recheck at frame layout and at the settled layout. Headless Chromium and
  // browser tabs can defer a rAF when <details> was just revealed.
  r16ReflowRequest=requestAnimationFrame(()=>{
    r16ReflowRequest=0;
    avoidR16MobileNameCollisions();
  });
  r16ReflowSettledTimer=setTimeout(()=>{
    r16ReflowSettledTimer=0;
    avoidR16MobileNameCollisions();
  },100);
}

function renderReturnMarkers(state, arriveAtZero = false) {
  cursorGroup.querySelectorAll("[data-return-marker], [data-closure-seam]").forEach(node => node.remove());
  const phases = {
    day:state.phases.day,
    year:state.phases.yearSequence,
    gregorian:state.phases.gregorian
  };

  if(ZERO_SEAM_ENABLED){
    const bands=["day","year","gregorian"].map(key=>({
      key,inner:ringSpecs[key].inner,outer:ringSpecs[key].outer
    }));
    // Drawing these exact contiguous runs underneath R16's native markers
    // fills the old 5px band-edge gaps without linking nonzero rings.
    for(const run of zeroPhaseRadialRuns(bands,phases)){
      const p1=polar(run.inner,CURSOR_ANGLE);
      const p2=polar(run.outer,CURSOR_ANGLE);
      svgEl("line",{
        x1:p1.x,y1:p1.y,x2:p2.x,y2:p2.y,
        class:"return-closure-seam",
        "data-closure-seam":run.keys.join(","),
        "data-closure-inner":run.inner,
        "data-closure-outer":run.outer
      },cursorGroup);
    }
  }

  for (const [key, spec] of Object.entries(ringSpecs)) {
    const phase = phases[key];
    if (phase === null) continue;
    const signed = signedShortestPhase(phase, spec.modulus);
    const angle = phaseAngleOnFan({
      phase,
      modulus:spec.modulus,
      fanStart:FAN_START,
      fanEnd:FAN_END,
      referenceAngle:CURSOR_ANGLE
    });
    const p1 = polar(spec.inner + 5, angle);
    const p2 = polar(spec.outer - 5, angle);
    svgEl("line", {
      x1:p1.x,
      y1:p1.y,
      x2:p2.x,
      y2:p2.y,
      class:`return-marker return-marker-${key}${phase === 0 ? " is-closed" : ""}`,
      "data-return-marker":key,
      "data-return-angle":angle.toFixed(3),
      "data-phase-raw":phase,
      "data-phase-signed":signed,
      "data-phase-modulus":spec.modulus
    }, cursorGroup);
    if (phase === 0) {
      const zeroPoint = polar((spec.inner + spec.outer) / 2, angle);
      svgEl("circle", {
        cx:zeroPoint.x,
        cy:zeroPoint.y,
        r:4.1,
        class:`return-marker-zero-node return-marker-zero-node-${key}${arriveAtZero ? " is-arriving" : ""}`,
        "data-return-marker":`${key}-zero-node`,
        "data-phase-zero-owner":key
      }, cursorGroup);
    }
    const labelPoint = polar(spec.outer + 9, angle);
    const label = svgEl("text", {
      x:labelPoint.x,
      y:labelPoint.y,
      class:`return-marker-label return-marker-label-${key}`,
      "data-return-marker":`${key}-label`,
      "data-phase-closed":String(phase===0)
    }, cursorGroup);
    label.textContent = formatSigned(signed);
  }
  avoidR16MobileNameCollisions();
}

function readBaseDate() {
  return {
    year:Number(yearInput.value),
    month:Number(monthInput.value),
    day:Number(dayInput.value)
  };
}

function parseDateParam(value) {
  const match = /^(\d{1,7})-(\d{2})-(\d{2})$/.exec(value ?? "");
  if (!match) return null;
  const date = { year:Number(match[1]), month:Number(match[2]), day:Number(match[3]) };
  return validateGregorianDate(date) ? date : null;
}

function maxSelectableDelta(baseYear = currentBase.year) {
  const gregorianLimit = Math.max(0, MAX_GREGORIAN_YEAR - baseYear);
  const fineLimit = Math.min(FINE_SLIDER_MAX, gregorianLimit);
  const modelUpperYear = BERGER_MODEL.epochYear + BERGER_MODEL.validityYearsFromEpoch;
  const modelForwardLimit = Math.max(0, Math.floor(modelUpperYear - baseYear));
  return Math.min(gregorianLimit, Math.max(fineLimit, modelForwardLimit));
}

function clampDelta(value) {
  const numeric = Math.round(Number(value) || 0);
  return Math.max(0, Math.min(maxSelectableDelta(), numeric));
}

function applyQueryPreset() {
  const params = new URLSearchParams(location.search);
  const directDate = parseDateParam(params.get("date"));
  // R3 compatibility only: old parallel ?mode=dates links no longer open a
  // second UI. Preserve the user's former COMPARE date by promoting it to the
  // original Research base date at Δ=0; retain the discarded old base in a
  // dataset for audit instead of pretending both states still exist.
  const legacyCompare = params.get("mode")==="dates"
    ? parseDateParam(params.get("compare"))
    : null;
  const legacyBase = params.get("mode")==="dates"
    ? parseDateParam(params.get("base"))
    : null;
  const queryDate = directDate ?? legacyCompare;
  if (queryDate) {
    currentBase = queryDate;
    yearInput.value = String(queryDate.year);
    monthInput.value = String(queryDate.month);
    dayInput.value = String(queryDate.day);
  }

  const rawDelta = legacyCompare ? "0" : params.get("delta");
  const parsedDelta = rawDelta === null ? 0 : Number(rawDelta);
  const queryDelta = Number.isFinite(parsedDelta) ? clampDelta(parsedDelta) : 0;

  if (legacyCompare) {
    instrument.dataset.legacyDateLinkMigrated = "compare-to-original-date";
    instrument.dataset.legacyDateLinkBase = legacyBase ? formatDate(legacyBase) : "invalid";
    const migrated = new URL(location.href);
    migrated.searchParams.delete("mode");
    migrated.searchParams.delete("base");
    migrated.searchParams.delete("compare");
    migrated.searchParams.delete("wheel");
    migrated.searchParams.set("date",formatDate(queryDate));
    migrated.searchParams.set("delta","0");
    history.replaceState(history.state,"",migrated.pathname+migrated.search+migrated.hash);
  }
  if (queryDate || rawDelta !== null) instrument.dataset.queryPreset = "1";
  return queryDelta;
}

function formatDate(date) {
  const pad = value => String(value).padStart(2, "0");
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}
function formatDateSlash(date) {
  return formatDate(date).replaceAll("-", "/");
}

function showShiftFeedback(message = "") {
  if (!shiftFeedback) return;
  shiftFeedback.hidden = !message;
  shiftFeedback.textContent = message;
}

function selectedClockText() {
  const enabled = document.querySelector("#target-instant-enabled");
  const time = document.querySelector("#target-instant-time");
  if (enabled?.checked && time?.value) return time.value.slice(0,5);
  const params = new URLSearchParams(location.search);
  if (params.get("targetClock") !== "fixed-zone") return "";
  const queryTime = params.get("targetTime") ?? "";
  return /^\d{2}:\d{2}/.test(queryTime) ? queryTime.slice(0,5) : "";
}

function syncShiftToolbar(state) {
  setText("research-base-summary", formatDateSlash(currentBase));
  const targetText = state?.targetValid ? formatDateSlash(state.targetDate) : "";
  const clock = selectedClockText();
  if (jumpInstantInput && document.activeElement !== jumpInstantInput && targetText) {
    jumpInstantInput.value = clock ? `${targetText} ${clock}` : targetText;
  }
  if (deltaStepMinus) deltaStepMinus.disabled = currentDelta <= 0;
  if (deltaStepPlus) deltaStepPlus.disabled = currentDelta >= maxSelectableDelta();
}

function parseJumpInstant(rawValue) {
  const match = /^(\d{1,8})[\/-](\d{1,2})[\/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(rawValue.trim());
  if (!match) return null;
  const date = { year:Number(match[1]), month:Number(match[2]), day:Number(match[3]) };
  if (!validateGregorianDate(date)) return null;
  if (match[4] === undefined) return { date, time:null };
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  return {
    date,
    time:`${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}:${String(second).padStart(2,"0")}`
  };
}

function applyToolbarTargetClock(timeText) {
  if (!timeText) return;
  const enabled = document.querySelector("#target-instant-enabled");
  const time = document.querySelector("#target-instant-time");
  const offset = document.querySelector("#target-instant-offset");
  if (enabled && time) {
    time.value = timeText;
    if (!enabled.checked) {
      enabled.checked = true;
      enabled.dispatchEvent(new Event("change", { bubbles:true }));
    }
    time.dispatchEvent(new Event("change", { bubbles:true }));
    return;
  }
  // The proof-chain controller is normally present before a human can use
  // this toolbar. Preserve intent through its canonical query contract if a
  // very early interaction happens before that module has mounted.
  const url = new URL(location.href);
  url.searchParams.set("targetClock", "fixed-zone");
  url.searchParams.set("targetTime", timeText);
  if (!url.searchParams.has("ut1Offset")) url.searchParams.set("ut1Offset", offset?.value || "8");
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

function applyJumpInstant(event) {
  event.preventDefault();
  const parsed = parseJumpInstant(jumpInstantInput?.value ?? "");
  if (!parsed) {
    showShiftFeedback("請輸入 YYYY/MM/DD 或 YYYY/MM/DD HH:MM");
    return;
  }
  const projection = projectExplicitResearchTargetDate(currentBase,currentDelta,parsed.date);
  if (projection.status !== "applied") {
    showShiftFeedback("這個時間無法沿用目前推演年數");
    return;
  }
  currentBase = projection.baseDate;
  yearInput.value = String(currentBase.year);
  monthInput.value = String(currentBase.month);
  dayInput.value = String(currentBase.day);
  instrument.dataset.baseDateValid = "true";
  if (selectedDateInput) selectedDateInput.value = formatDateSlash(projection.targetDate);
  updateDeltaControlBounds();
  rebuildCandidates();
  setDelta(currentDelta,{source:"other-shift-time"});
  applyToolbarTargetClock(parsed.time);
  showShiftFeedback("");
}

function shiftBySelectedStep(direction) {
  const step = Number(deltaStep?.value);
  if (!Number.isFinite(step) || step <= 0) return;
  setDelta(currentDelta + direction * step, { source:direction < 0 ? "step-minus" : "step-plus" });
  showShiftFeedback("");
}


// Once the reader has changed the date or Δ, the address bar follows what is
// shown. Back/Forward inside the page only moves the reading position, so an
// older entry's query is brought up to date instead of undoing the change.
let queryFollowsState = false;
addEventListener("popstate", () => { if (queryFollowsState) syncQueryState(); });

function syncQueryState() {
  queryFollowsState = true;
  const url = new URL(location.href);
  url.searchParams.set("date", formatDate(currentBase));
  url.searchParams.set("delta", String(currentDelta));
  history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

function updateDeltaControlBounds() {
  const max = maxSelectableDelta();
  deltaNumber.max = String(max);
  instrument.dataset.maxSelectableDeltaYears = String(max);
}

function updateDeltaScaleMode() {
  const deep = currentDelta > FINE_SLIDER_MAX;
  const visibleDelta = Math.min(currentDelta, FINE_SLIDER_MAX);
  deltaSlider.value = String(visibleDelta);
  deltaSlider.dataset.outOfRange = String(deep);
  deltaSlider.style.setProperty("--delta-progress", `${(visibleDelta / FINE_SLIDER_MAX) * 100}%`);
  setText("delta-slider-output", `${deep ? "+" : ""}${currentDelta.toLocaleString("en-US")} 年`);
  instrument.dataset.deltaMode = deep ? "deep" : "fine";
  setText(
    "delta-range-note",
    deep
      ? `深時間 +${currentDelta.toLocaleString("en-US")} 年；滑桿仍保留 0–24,000 年細部尺度。`
      : "滑桿：0–24,000 年；深時間 exact 候選可由下方排名直接跳轉。"
  );
}

function stateMeaning(state, localYears) {
  return explainDiscreteResult(state, localYears);
}

function derivationPhase(label, closed, phase, modulus) {
  if (phase === null) return `<span><small>${label}</small><em class="phase-no">—</em></span>`;
  const signed = signedShortestPhase(phase, modulus);
  return `<span><small>${label}</small><em class="${closed ? "phase-ok" : "phase-no"}">${closed ? "0" : formatSigned(signed)}</em></span>`;
}

function visibleDerivationDeltas(localYears) {
  // Structural milestones explain the pieces first. Then place the
  // base-date-specific Year+Day recurrence immediately before the global
  // closure so the reader can see which extra condition remains.
  const global = GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD;
  const structural = DERIVATION_STRUCTURAL_DELTAS.filter(deltaYears => deltaYears !== global);
  return [...new Set([
    ...structural,
    ...(Number.isInteger(localYears) && localYears !== global ? [localYears] : []),
    global
  ])];
}

function derivationMeaning(deltaYears, localYears) {
  if (deltaYears === 0) return "選定日期本身 · 三個離散相位的基準點";
  if (deltaYears === localYears && deltaYears === GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD) {
    return "60 年序＋60 日序首次重遇，且公曆結構也同時歸零";
  }
  if (deltaYears === localYears) return "60 年序＋60 日序首次重遇；公曆／季節代理尚未回到基準";
  if (deltaYears === 400) return "400 年＝146,097 日；公曆結構回到 0，作為季節／月序的離散代理里程碑";
  if (deltaYears === 1200) return "公曆結構＋60 年序同時回到 0；60 日序仍未回來";
  if (deltaYears === 8000) return "公曆結構＋60 日序同時回到 0；60 年序仍未回來";
  if (deltaYears === GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD) {
    return "LCM(1,200, 8,000) = 24,000；三個離散曆法相位全歸零，但仍只是天文校驗前的候選";
  }
  return "離散相位比較";
}

function derivationBrief(state) {
  if (!state.targetValid) return "目標日期不存在 · 日序無法比較";
  const phases = [
    ["公曆", state.closed.gregorian],
    ["年序", state.closed.yearSequence],
    ["日序", state.closed.day]
  ];
  const aligned = phases.filter(([, closed]) => closed).map(([label]) => label);
  const shifted = phases.filter(([, closed]) => !closed).map(([label]) => label);
  return `${aligned.length ? aligned.join("＋") + "歸零" : "皆未歸零"}；${shifted.length ? shifted.join("＋") + "仍偏" : "三項全歸零"}`;
}

function renderDerivation(states, localYears) {
  if (!derivationSteps) return;
  const wasStructuralOpen = derivationSteps.querySelector("#research-structural-milestones")?.open === true;
  derivationSteps.replaceChildren();
  const structuralDetails = document.createElement("details");
  structuralDetails.id = "research-structural-milestones";
  structuralDetails.className = "research-structural-milestones";
  structuralDetails.open = wasStructuralOpen || [400,1200,8000].includes(currentDelta);
  structuralDetails.innerHTML = '<summary><span>補充驗算 · +400 / +1,200 / +8,000 年</span><small>比較哪些序位已歸零、哪些仍偏離</small></summary>';
  const structuralGrid = document.createElement("div");
  structuralGrid.className = "research-structural-milestone-grid";
  structuralDetails.appendChild(structuralGrid);
  if (discreteRouteLocal) {
    discreteRouteLocal.textContent = Number.isInteger(localYears)
      ? `+${localYears.toLocaleString("en-US")}`
      : "局部重遇";
  }
  const localState = Number.isInteger(localYears)
    ? recurrenceState(currentBase,localYears)
    : null;

  for (const deltaYears of visibleDerivationDeltas(localYears)) {
    const state = deltaYears === 0
      ? recurrenceState(currentBase,0)
      : states.find(candidate => candidate.deltaYears === deltaYears);
    if (!state) continue;

    if (deltaYears === GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD &&
        localState &&
        localYears !== GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD) {
      const bridge = document.createElement("div");
      const gregorianSigned = signedShortestPhase(localState.phases.gregorian,400);
      bridge.className = "discrete-derivation-bridge";
      bridge.dataset.fromDeltaYears = String(localYears);
      bridge.dataset.toDeltaYears = String(GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD);
      bridge.innerHTML = `<span>還缺：太陽年中的季節位置</span><strong>公曆 ${formatSigned(gregorianSigned)} → 0</strong><small>不是在局部重遇後再補 20 年：那會使年／日序偏離；必須找三項於同一 Δ 同時歸零。不是找 ${localYears.toLocaleString("en-US")} 的倍數；而是把判定收緊到季節位置代理也回基準</small>`;
      derivationSteps.appendChild(bridge);
    }

    const button = document.createElement("button");
    const isLocalYearDay = deltaYears === localYears && state.closed.yearSequence && state.closed.day;
    button.type = "button";
    button.className = `discrete-derivation-step${isLocalYearDay ? " is-local-recurrence" : ""}${deltaYears === GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD ? " is-global-closure" : ""}`;
    button.dataset.deltaYears = String(deltaYears);
    button.dataset.milestone = isLocalYearDay
      ? "local-year-day"
      : deltaYears === GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD
        ? "global-discrete"
        : "structural";
    button.title = derivationMeaning(deltaYears, localYears);
    const isStructural = !isLocalYearDay && [400, 1200, 8000].includes(deltaYears);
    const explanatoryCopy = isStructural ? derivationBrief(state) : derivationMeaning(deltaYears, localYears);
    button.innerHTML = `<strong>${deltaYears === 0 ? "0 年" : `+${deltaYears.toLocaleString("en-US")} 年`}</strong><span class="discrete-derivation-phases">${derivationPhase("公曆", state.closed.gregorian, state.phases.gregorian, 400)}${derivationPhase("年序", state.closed.yearSequence, state.phases.yearSequence, 60)}${derivationPhase("日序", state.closed.day, state.phases.day, 60)}</span><small>${explanatoryCopy}</small>`;
    button.addEventListener("click", () => setDelta(deltaYears, { source:"derivation" }));
    if (isStructural) structuralGrid.appendChild(button);
    else derivationSteps.appendChild(button);
  }
  if (structuralGrid.childElementCount) derivationSteps.appendChild(structuralDetails);
}

function rebuildCandidates() {
  const local = findFirstLocalYearSequenceDayRecurrence(currentBase);
  const localYears = local?.deltaYears ?? null;
  candidateStates = canonicalRecurrenceCandidates(currentBase);
  candidateButtons.replaceChildren();
  renderDerivation(candidateStates, localYears);

  candidateStates.forEach(state => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.deltaYears = String(state.deltaYears);
    button.textContent = state.deltaYears === localYears ? `局部 ${state.deltaYears}` : state.deltaYears.toLocaleString("en-US");
    button.addEventListener("click", () => setDelta(state.deltaYears, { source:"canonical" }));
    candidateButtons.appendChild(button);

  });

  instrument.dataset.localYearSequenceDayRecurrence = local ? String(local.deltaYears) : "none";
}

function setClosureArticle(key, closed, phase) {
  const article = document.querySelector(`[data-closure="${key}"]`);
  const modulus = PHASE_MODULUS[key];
  const signed = phase === null ? null : signedShortestPhase(phase, modulus);
  article.classList.toggle("is-closed", closed);
  article.classList.toggle("is-open", !closed);
  if (phase === null) {
    delete article.dataset.phaseRaw;
    delete article.dataset.phaseSigned;
    delete article.dataset.phaseModulus;
  } else {
    article.dataset.phaseRaw = String(phase);
    article.dataset.phaseSigned = String(signed);
    article.dataset.phaseModulus = String(modulus);
  }
  setText(`${key}-status`, phase === null ? "—" : closed ? "0" : formatSigned(signed));
}

function phaseReadout(phase, modulus) {
  if (phase === null) return "—";
  const signed = signedShortestPhase(phase, modulus);
  return `${phase} / ${modulus}${signed === 0 ? "" : ` · 最短 ${formatSigned(signed)}`}`;
}

function syncResearchEntry(state, localYears) {
  const hasLocal = Number.isInteger(localYears) && localYears > 0;
  if (researchEntryLocal) {
    researchEntryLocal.disabled = !hasLocal;
    if (hasLocal) researchEntryLocal.dataset.deltaYears = String(localYears);
    else delete researchEntryLocal.dataset.deltaYears;
    researchEntryLocal.setAttribute("aria-pressed", String(hasLocal && currentDelta === localYears));
    setText("research-entry-local-years", hasLocal ? `+${localYears.toLocaleString("en-US")} 年` : "暫無局部重遇");
    const localState = hasLocal ? recurrenceState(currentBase, localYears) : null;
    setText("research-entry-local-detail", !localState ? "此基準日期尚無可用的局部重遇"
      : !localState.targetValid ? "目標日期不存在，不能認定日序歸零"
      : localState.closed.gregorian ? "三項序位歸零 · 仍須節界驗真"
      : "年、日歸零 · 公曆代理尚未歸零");
  }
  researchEntryGlobal?.setAttribute("aria-pressed", String(currentDelta === GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD));

  let reading;
  if (currentDelta === 0) {
    reading = "Δ=0 是同一基準，不是週期重遇。";
  } else if (!state.targetValid) {
    reading = "目標日期不存在；不能判定日序或完整閉合。";
  } else if (state.closed.gregorian && state.closed.yearSequence && state.closed.day) {
    reading = "三項離散序位皆為 0；只成立候選，仍需 02 驗十二節界。";
  } else if (state.closed.yearSequence && state.closed.day) {
    reading = "年序與日序已歸零；公曆代理尚未歸零。";
  } else {
    reading = `公曆代理${state.closed.gregorian ? "歸零" : "未歸零"} · 年序${state.closed.yearSequence ? "歸零" : "未歸零"} · 日序${state.closed.day ? "歸零" : "未歸零"}。`;
  }
  setText("research-entry-selection", `目前 Δ=${currentDelta.toLocaleString("en-US")} 年：${reading}`);
}

function renderState() {
  let state;
  try {
    state = recurrenceState(currentBase, currentDelta);
  } catch (error) {
    setText("closure-summary", error.message);
    return;
  }

  // A milestone selection is a discrete comparison, not motion through all
  // intervening years. Never cue a return on Δ=0, initial load, scrubbing,
  // playback, or an unchanged selection.
  const milestoneArrival = lastRenderedDelta !== null &&
    lastRenderedDelta !== currentDelta &&
    currentDelta > 0 && state.targetValid &&
    ARRIVAL_DELTA_SOURCES.has(instrument.dataset.deltaSource);
  renderReturnMarkers(state, milestoneArrival);
  lastRenderedDelta = currentDelta;
  instrument.dataset.phaseArrival = milestoneArrival ? String(currentDelta) : "none";

  setText("gregorian-phase-readout", phaseReadout(state.phases.gregorian, 400));
  setText("year-phase-readout", phaseReadout(state.phases.yearSequence, 60));
  setText("day-phase-readout", phaseReadout(state.phases.day, 60));
  setText("delta-readout", `${currentDelta.toLocaleString("en-US")} 年`);
  setText("target-date-readout", state.targetValid ? formatDate(state.targetDate) : `${state.targetDate.year}-${String(state.targetDate.month).padStart(2,"0")}-${String(state.targetDate.day).padStart(2,"0")}（不存在）`);

  setClosureArticle("gregorian", state.closed.gregorian, state.phases.gregorian);
  setClosureArticle("year", state.closed.yearSequence, state.phases.yearSequence);
  setClosureArticle("day", state.closed.day, state.phases.day);

  const localYears = findFirstLocalYearSequenceDayRecurrence(currentBase)?.deltaYears ?? null;
  setText("closure-summary", stateMeaning(state, localYears));
  syncResearchEntry(state, localYears);
  // The supporting candidates are normally folded, but selecting one from
  // the shared Delta control must reveal the evidence it is highlighting.
  if ([400,1200,8000].includes(currentDelta)) {
    const structuralDetails = document.querySelector("#research-structural-milestones");
    if (structuralDetails) structuralDetails.open = true;
  }

  instrument.dataset.baseDate = formatDate(currentBase);
  instrument.dataset.targetDate = state.targetValid ? formatDate(state.targetDate) : "invalid";
  if (selectedDateInput && document.activeElement !== selectedDateInput) {
    selectedDateInput.value = formatDate(state.targetDate).replaceAll("-", "/");
  }
  instrument.dataset.deltaYears = String(currentDelta);
  setText("research-controls-base", formatDate(currentBase).replaceAll("-","/"));
  setText("research-controls-delta", currentDelta.toLocaleString("en-US")+" 年");
  instrument.dataset.phaseDisplay = "signed-shortest";
  instrument.dataset.gregorianPhase = String(state.phases.gregorian);
  instrument.dataset.yearSequencePhase = String(state.phases.yearSequence);
  instrument.dataset.dayPhase = state.phases.day === null ? "invalid" : String(state.phases.day);
  instrument.dataset.gregorianPhaseSigned = String(signedShortestPhase(state.phases.gregorian, 400));
  instrument.dataset.yearSequencePhaseSigned = String(signedShortestPhase(state.phases.yearSequence, 60));
  instrument.dataset.dayPhaseSigned = state.phases.day === null ? "invalid" : String(signedShortestPhase(state.phases.day, 60));
  instrument.dataset.gregorianClosed = String(state.closed.gregorian);
  instrument.dataset.yearSequenceClosed = String(state.closed.yearSequence);
  instrument.dataset.dayClosed = String(state.closed.day);
  instrument.dataset.globalClosed = String(state.closed.gregorian && state.closed.yearSequence && state.closed.day);
  syncShiftToolbar(state);

  publishResearchTimeSelection({
    owner:"discrete",
    baseDate:{ ...currentBase },
    deltaYears:currentDelta
  });

  candidateButtons.querySelectorAll("button").forEach(button => button.classList.toggle("active", Number(button.dataset.deltaYears) === currentDelta));
  derivationSteps?.querySelectorAll(".discrete-derivation-step").forEach(step => step.classList.toggle("active", Number(step.dataset.deltaYears) === currentDelta));
}

function setDelta(value, options = {}) {
  if (deltaPlaybackController?.playing &&
      options.source !== "playback" &&
      options.source !== "playback-reset") {
    deltaPlaybackController.stop({ commit:false });
  }
  const next = clampDelta(value);
  currentDelta = next;
  deltaNumber.value = String(next);
  instrument.dataset.deltaSource = options.source ?? "control";
  updateDeltaScaleMode();
  renderState();
  if (options.syncQuery !== false) syncQueryState();
}

function updateBaseDate() {
  const next = readBaseDate();
  if (!validateGregorianDate(next)) {
    instrument.dataset.baseDateValid = "false";
    setText("closure-summary", "基準日期無效");
    return;
  }
  currentBase = next;
  instrument.dataset.baseDateValid = "true";
  updateDeltaControlBounds();
  rebuildCandidates();
  setDelta(currentDelta, { source:"base-date" });
  baseEditor?.removeAttribute("open");
  showShiftFeedback("");
}

// Sole commit authority for a date chosen on the ORIGINAL annual strip.
// The strip reports a target date only. This original controller converts it
// to a representable base date while keeping the user's existing Δ unchanged.
function handleOriginalYearStripSelection(event) {
  const reply=(status)=> {
    instrument.dataset.stripSelectionOutcome=status;
    window.dispatchEvent(new CustomEvent("recurrence:strip-date-outcome",{
      detail:{status,source:"original-year-strip"}
    }));
  };
  const requested=event.detail?.date;
  const typed=readBaseDate();
  if (!validateGregorianDate(typed) ||
      [typed.year,typed.month,typed.day].some((part,i)=>
        part!==[currentBase.year,currentBase.month,currentBase.day][i]) ||
      deltaNumber.value.trim()!==String(currentDelta)) {
    reply("stale-original-input");
    return;
  }
  // A physical/explicit target instant MUST NOT silently carry across to a
  // different civil date. The existing target-clock controls own that choice.
  if (instrument.dataset.selectedTargetInstantBound==="true") {
    reply("target-instant-bound");
    return;
  }
  let projection;
  try {
    projection=projectOriginalStripSelection(currentBase,currentDelta,requested);
  } catch {
    reply("invalid-request");
    return;
  }
  if (projection.status!=="applied") {
    reply(projection.status);
    return;
  }
  currentBase=projection.baseDate;
  yearInput.value=String(currentBase.year);
  monthInput.value=String(currentBase.month);
  dayInput.value=String(currentBase.day);
  instrument.dataset.baseDateValid="true";
  updateDeltaControlBounds();
  rebuildCandidates();
  setDelta(currentDelta,{source:"original-year-strip"});
  reply("applied");
}

// This is the primary *selected comparison date* input. The only model still
// consists of the existing baseline and whole-year displacement.
function submitSelectedDate(event) {
  event.preventDefault();
  const raw=selectedDateInput?.value.trim() ?? "";
  const match=raw.match(/^(\d{1,8})[\/-](\d{1,2})[\/-](\d{1,2})$/);
  const requested=match
    ? {year:Number(match[1]),month:Number(match[2]),day:Number(match[3])}
    : null;
  const show=(message)=>{
    if (!selectedDateFeedback)return;
    selectedDateFeedback.hidden=!message;
    selectedDateFeedback.textContent=message??"";
  };
  if (!requested || !validateGregorianDate(requested)) {
    show("請輸入有效日期，例如 2026/09/13");
    return;
  }
  const typed=readBaseDate();
  if (!validateGregorianDate(typed) ||
      [typed.year,typed.month,typed.day].some((part,i)=>
        part!==[currentBase.year,currentBase.month,currentBase.day][i]) ||
      deltaNumber.value.trim()!==String(currentDelta)) {
    show("請先套用尚未確認的基準或位移設定");
    return;
  }
  let existing;
  try {
    existing=recurrenceState(currentBase,currentDelta);
  } catch {
    show("目前基準或位移設定無效");
    return;
  }
  if (instrument.dataset.selectedTargetInstantBound==="true" &&
      (!existing.targetValid ||
       [requested.year,requested.month,requested.day].some((part,i)=>
         part!==[existing.targetDate.year,existing.targetDate.month,existing.targetDate.day][i]))) {
    show("已綁定精確時刻，請先在時刻設定解除綁定");
    return;
  }
  const projection=projectExplicitResearchTargetDate(currentBase,currentDelta,requested);
  if (projection.status!=="applied") {
    const messages={
      "baseline-year-out-of-range":"保留目前位移後，基準年會超出可用範圍",
      "unrepresentable-baseline-date":"保留目前位移後，基準年不存在此日期（例如 2/29）",
      "cannot-preserve-delta":"此日期無法沿用目前的位移年數",
      "invalid-target-date":"日期無效",
      "out-of-range":"日期或位移超出模型範圍"
    };
    show(messages[projection.status]??"無法套用此日期");
    return;
  }
  // Explicit input may cross years. The original annual scrub remains
  // correctly limited to the current year and uses its own projection.
  currentBase=projection.baseDate;
  yearInput.value=String(currentBase.year);
  monthInput.value=String(currentBase.month);
  dayInput.value=String(currentBase.day);
  instrument.dataset.baseDateValid="true";
  selectedDateInput.value=formatDate(projection.targetDate).replaceAll("-", "/");
  show(null);
  updateDeltaControlBounds();
  rebuildCandidates();
  setDelta(currentDelta,{source:"explicit-selected-date"});
}

function syncFanViewport() {
  const mobile = mobileFanMedia.matches;
  svg.setAttribute("viewBox", mobile ? MOBILE_FAN_VIEWBOX : DEFAULT_FAN_VIEWBOX);
  svg.dataset.mobileCrop = String(mobile);
  instrument.dataset.fanViewBox = svg.getAttribute("viewBox");
  scheduleR16LabelReflow();
}

function bindControls() {
  selectedDateForm?.addEventListener("submit",submitSelectedDate);
  deltaPlayButton?.addEventListener("click", () => deltaPlaybackController?.toggle());
  researchEntryLocal?.addEventListener("click", () => {
    const localYears = Number(researchEntryLocal.dataset.deltaYears);
    if (!researchEntryLocal.disabled && Number.isInteger(localYears) && localYears > 0)
      setDelta(localYears, { source:"entry-local" });
  });
  researchEntryGlobal?.addEventListener("click", () =>
    setDelta(GLOBAL_GREGORIAN_YEAR_SEQUENCE_DAY_PERIOD, { source:"entry-global" }));
  jumpInstantForm?.addEventListener("submit",applyJumpInstant);
  [yearInput, monthInput, dayInput].forEach(input => input.addEventListener("change", updateBaseDate));
  deltaNumber.addEventListener("change", () => setDelta(deltaNumber.value, { source:"number" }));
  deltaNumberApply?.addEventListener("click", () => setDelta(deltaNumber.value, { source:"number-apply" }));
  deltaStepMinus?.addEventListener("click", () => shiftBySelectedStep(-1));
  deltaStepPlus?.addEventListener("click", () => shiftBySelectedStep(1));
  deltaSlider.addEventListener("input", () => setDelta(deltaSlider.value, { source:"slider" }));
  window.addEventListener("recurrence:select-strip-date",handleOriginalYearStripSelection);
  window.addEventListener("recurrence:select-delta", event => {
    const deltaYears = Number(event.detail?.deltaYears);
    if (!Number.isFinite(deltaYears)) return;
    setDelta(deltaYears, { source:event.detail?.source ?? "external" });
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) deltaPlaybackController?.stop();
  });
  mobileFanMedia.addEventListener?.("change", syncFanViewport);
  if(r16PolishOptIn){
    // The primary R16 fan is never collapsed. Keep label collision
    // reflow tied to viewport changes without observing disclosures.
    window.addEventListener("resize",scheduleR16LabelReflow);
  }
}

function initialize() {
  deltaPlaybackController = createDeltaPlaybackController({
    playButton:deltaPlayButton,
    playIcon:deltaPlayIcon,
    playLabel:deltaPlayLabel,
    getDelta:() => currentDelta,
    setDelta,
    maxDelta:() => FINE_SLIDER_MAX,
    yearsPerSecond:DELTA_PLAY_YEARS_PER_SECOND,
    onPlayingChange:playing => {
      instrument.dataset.deltaPlayback = playing ? "playing" : "stopped";
    },
    onStop:({ commit }) => {
      if (commit) syncQueryState();
    }
  });
  syncFanViewport();
  renderGuides();
  renderRing("day");
  renderRing("year");
  renderRing("gregorian");
  renderCursor();
  instrument.dataset.phaseGeometry = "signed-shortest-fan";
  instrument.dataset.r16Polish = r16PolishOptIn ? "true" : "baseline";
  instrument.dataset.phaseRadialOrder = "day,year,gregorian";
  instrument.dataset.zeroSeamMode = ZERO_SEAM_ENABLED ? "native" : "legacy";
  const initialDelta = applyQueryPreset();
  bindControls();
  instrument.dataset.baseDateValid = "true";
  updateDeltaControlBounds();
  rebuildCandidates();
  setDelta(initialDelta, { syncQuery:false, source:"initial" });
}

initialize();
