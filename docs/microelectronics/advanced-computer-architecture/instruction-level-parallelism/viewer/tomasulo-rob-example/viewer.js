import {
  flushCycle, lastCycle, target, registers, stations, loadSlots, robSize, program,
  instructionText, type, usesCdb, operandAt, snapshot, robDestination, robValue, stationPhase,
} from "./trace.js";

const viewer = document.querySelector(".viewer");
const stage = viewer.querySelector(".stage");
const previous = viewer.querySelector(".previous");
const next = viewer.querySelector(".next");
const controls = viewer.querySelector(".cycle-controls");
const select = controls.querySelector("#cycle");
const zoom = controls.querySelector(".zoom");
const status = viewer.querySelector(".cycle-status");
const svgNamespace = "http://www.w3.org/2000/svg";
const states = Array.from({ length: lastCycle + 1 }, (_, cycle) => snapshot(cycle));

let board;
try {
  const response = await fetch(new URL("./layout.svg", import.meta.url));
  if (!response.ok) throw new Error(`SVG: HTTP ${response.status}`);
  const xml = new DOMParser().parseFromString(await response.text(), "image/svg+xml");
  if (xml.documentElement.namespaceURI !== svgNamespace) throw new Error("Invalid SVG");
  board = document.importNode(xml.documentElement, true);
} catch (error) {
  stage.textContent = "无法加载周期图，请刷新页面重试。";
  stage.removeAttribute("aria-busy");
  throw error;
}
board.classList.add("snapshot");
stage.append(board);
stage.removeAttribute("aria-busy");

const tables = Object.fromEntries(Array.from(board.querySelectorAll("[data-table]"), group => [
  group.dataset.table,
  {
    group,
    cols: group.dataset.columns.split(" ").map(Number),
    top: Number(group.dataset.top),
    height: Number(group.dataset.rowHeight),
    left: new Set(group.dataset.left ? group.dataset.left.split(" ").map(Number) : []),
  },
]));

const marked = (value, fill = "", tone = "") => ({ value, fill, tone });
const tag = value => marked(value, "", "tag");
const tagNumber = i => `#${i.tag}`;

function svgElement(name, attributes, text) {
  const node = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
}

function row(table, index, cells) {
  const { group, cols, top, height, left } = tables[table];
  const y = top + index * height;
  const nodes = [];
  cells.forEach((entry, column) => {
    const { value, fill, tone } = typeof entry === "object" ? entry : marked(entry);
    if (value === "") return;
    const x = cols[column];
    const width = cols[column + 1] - x;
    if (fill) {
      nodes.push(svgElement("rect", {
        x: x + 1, y: y + 1, width: width - 2, height: height - 2, class: `fill-${fill}`,
      }));
    }
    nodes.push(svgElement("text", {
      x: left.has(column) ? x + 12 : x + width / 2,
      y: y + height / 2,
      "text-anchor": left.has(column) ? "start" : "middle",
      class: `cell ${tone}`,
    }, value));
  });
  group.append(svgElement("g", { "data-row": index }));
  group.lastElementChild.append(...nodes);
}

function setText(selector, value) {
  board.querySelector(selector).textContent = value;
}

function rangeText(i, cycle) {
  const [start, end] = i.exe;
  if (cycle < start) return "";
  if (cycle < end || (!i.write && cycle < flushCycle)) return `${start}…`;
  return start === end ? start : `${start}–${end}`;
}

function drawInstructions(state) {
  const { cycle, flushed } = state;
  program.forEach((i, index) => {
    const issued = cycle >= i.issue;
    const squashed = i.wrong && cycle >= flushCycle;
    const finishing = i.commit === cycle;
    const tone = i.wrong ? "flush" : "";
    const commit = squashed || (i.op === "BNE" && i.commit <= cycle) ? "Flush"
      : i.commit <= cycle ? i.commit : "";
    row("instructions", index, [
      marked(i.pc, "", tone),
      instructionText(i),
      marked(issued ? i.issue : "", i.issue === cycle ? "active" : ""),
      marked(rangeText(i, cycle), i.exe[0] <= cycle && cycle <= i.exe[1] ? "active" : ""),
      marked(i.write <= cycle ? i.write : "", i.write === cycle ? "cdb" : ""),
      marked(commit, flushed && commit === "Flush" ? "flush" : finishing ? "commit" : "",
        commit === "Flush" ? "flush" : ""),
    ]);
  });
}

function drawRob(state, prior) {
  const { active, cycle, flushed, head, tail } = state;
  setText("#rob-pointers", `Head #${head}   Tail #${tail}   ${active.length}/${robSize}`);
  for (let slot = 1; slot <= robSize; slot += 1) {
    const i = active.find(item => item.tag === slot);
    const old = prior.active.find(item => item.tag === slot);
    if (!i) {
      const fill = old ? (flushed ? "flush" : "commit") : "";
      row("rob", slot - 1, [marked(`#${slot}`, fill, "muted"), "", marked("No", fill, "muted")]);
      continue;
    }
    const storeData = i.op === "FSD" ? operandAt(i.operands[1], cycle) : null;
    const value = robValue(i, cycle);
    const dest = robDestination(i, cycle);
    const ready = i.write <= cycle;
    row("rob", slot - 1, [
      marked(tagNumber(i), slot === head ? "cdb" : "", "tag"),
      marked(i.pc, i.issue === cycle ? "active" : "", i.wrong ? "flush" : ""),
      "Yes", type(i),
      marked(dest, i.issue === cycle || (i.op === "FSD" && i.exe[0] === cycle) ? "active" : ""),
      marked(value, (!old || robValue(old, cycle - 1) !== value) ? "cdb" : ""),
      marked(storeData?.tag ?? "", storeData && i.operands[1].producer?.write === cycle ? "cdb" : "",
        storeData && storeData.tag !== "0" ? "tag" : ""),
      marked(ready ? "Yes" : "No", i.write === cycle ? "cdb" : "", ready ? "commit" : "muted"),
    ]);
  }
}

function activeStation(state, name) {
  return state.active.find(i => i.slot === name && !(i.write <= state.cycle));
}

function drawStations(state, prior) {
  stations.forEach((name, index) => {
    const i = activeStation(state, name);
    if (!i) {
      const old = activeStation(prior, name);
      const fill = old ? state.flushed ? "flush" : "cdb" : "";
      row("stations", index, [name, "", "", "", "", "", "", marked("—", fill, "muted")]);
      return;
    }
    const [j, k] = i.operands.map(operand => operandAt(operand, state.cycle));
    const [jCapture, kCapture] = i.operands.map(operand =>
      operand.source === "CDB" && operand.producer.write === state.cycle ? "cdb" : "");
    const phase = stationPhase(i, state.cycle);
    row("stations", index, [
      name, tag(tagNumber(i)), i.op,
      marked(j.value, jCapture), marked(k.value, kCapture),
      marked(j.tag, jCapture, j.tag !== "0" ? "tag" : ""),
      marked(k.tag, kCapture, k.tag !== "0" ? "tag" : ""),
      marked(phase, phase === "EXE" ? "active" : "", phase === "Wait" ? "muted" : ""),
    ]);
  });
}

function drawLoads(state, prior) {
  loadSlots.forEach((name, index) => {
    const i = activeStation(state, name);
    if (!i) {
      const old = activeStation(prior, name);
      row("loads", index, [name, "", "",
        marked("—", old ? state.flushed ? "flush" : "cdb" : "", "muted")]);
      return;
    }
    const { cycle } = state;
    let phase = "Wait";
    if (cycle === i.exe[0]) phase = "Address";
    if (cycle === i.exe[1]) phase = i.forwardedFrom ? `← Store ${tagNumber(i.forwardedFrom)}` : "Memory read";
    row("loads", index, [
      name, tag(tagNumber(i)),
      marked(cycle >= i.exe[0] ? i.address : "", cycle === i.exe[0] ? "active" : ""),
      marked(phase, i === state.forwarding ? "cdb" : "", phase === "Wait" ? "muted" : ""),
    ]);
  });
}

function drawArchitecturalState(state, prior) {
  row("registers", 0, ["Qi", ...registers.map(reg =>
    marked(state.qi[reg], state.qi[reg] !== prior.qi[reg] ? state.flushed ? "flush"
      : state.committed?.dest === reg ? "commit" : "active" : "", state.qi[reg] !== "0" ? "tag" : ""))]);
  row("registers", 1, ["RF", ...registers.map(reg =>
    marked(state.rf[reg], state.committed?.dest === reg ? "commit" : ""))]);
  row("memory", 0, ["Value", ...["0x200", "0x208"].map(addr =>
    marked(state.memory[addr], state.committed?.address === addr && state.committed.op === "FSD"
      ? "commit" : ""))]);
}

function drawFrontend(state, prior) {
  setText("#queue-pc", state.flushed ? `PC ← ${target}` : "");
  if (state.flushed) {
    prior.queue.forEach((_, index) => row("queue", index, ["", "", marked("—", "flush", "muted")]));
  } else {
    state.queue.forEach((i, index) => row("queue", index,
      [marked(i.pc, "", i.wrong ? "flush" : ""), instructionText(i), i.wrong ? "Speculative" : ""]));
  }
  const i = state.branch;
  if (i) {
    const resolved = state.cycle >= i.exe[1];
    row("branch", 0, [
      i.pc, "NT", resolved ? i.result : "", resolved ? target : "",
      marked(resolved ? "Miss" : "Pending", state.cycle === i.exe[1] ? "flush" : "",
        resolved ? "flush" : "muted"),
    ]);
  } else if (state.flushed) {
    row("branch", 0, ["", "", "", target, marked("Redirect", "flush", "flush")]);
  }
}

function issueSignal(state) {
  const i = state.issued;
  if (state.flushed) return "Instruction Queue cleared";
  if (!i) {
    if (state.cycle >= 11 && state.cycle < flushCycle) return "Issue hold · Branch miss";
    return state.active.length === robSize ? "ROB full" : "—";
  }
  const hit = i.operands.findIndex(operand => operand.source === "ROB");
  if (hit >= 0) {
    const operand = i.operands[hit];
    return `ROB ${tagNumber(operand.producer)} = ${operand.value} → ${i.slot}.V${hit === 0 ? "j" : "k"}`;
  }
  const waiting = i.operands.find(operand => operand.source === "CDB");
  return waiting ? `Issue ${tagNumber(i)} · Wait ${tagNumber(waiting.producer)}` : `Issue ${tagNumber(i)} · RF`;
}

function executeSignal(state) {
  if (state.flushed) return "ROB · RS · Load Buffers cleared";
  if (state.forwarding) {
    const store = state.forwarding.forwardedFrom;
    return `Store ${tagNumber(store)} → Load1 = ${store.result}`;
  }
  const i = state.cdb;
  if (i) {
    const listeners = state.active.filter(item => item.operands.some(
      operand => operand.source === "CDB" && operand.producer === i));
    const sinks = listeners.map(item => item.slot ?? `Store ${tagNumber(item)}`);
    return `CDB ${tagNumber(i)} = ${i.result} → ${["ROB", ...sinks].join(" · ")}`;
  }
  return state.writing.map(item => `${type(item)} ${tagNumber(item)} Ready`).join(" · ") || "—";
}

function commitSignal(state) {
  const i = state.committed;
  if (state.flushed) return `Flush · PC ← ${target}`;
  if (i?.op === "FSD") return `Mem[${i.address}] ← ${i.result} · ${tagNumber(i)}`;
  if (i) return `${i.dest} ← ${i.result} · ${tagNumber(i)}`;
  return state.active.length ? `Head #${state.head} · ${state.active[0].write <= state.cycle ? "Ready" : "Wait"}` : "—";
}

function showCycle() {
  const cycle = Number(select.value);
  const state = states[cycle];
  const prior = states[Math.max(0, cycle - 1)];
  for (const { group } of Object.values(tables)) group.replaceChildren();
  setText("#cycle-number", cycle);
  setText("#event-issue .event-value", issueSignal(state));
  setText("#event-execute .event-value", executeSignal(state));
  setText("#event-commit .event-value", commitSignal(state));
  drawInstructions(state);
  drawRob(state, prior);
  drawStations(state, prior);
  drawLoads(state, prior);
  drawArchitecturalState(state, prior);
  drawFrontend(state, prior);
  status.textContent = `Cycle ${cycle}${state.flushed ? `，Flush，PC 重定向到 ${target}` : ""}`;
  previous.setAttribute("aria-disabled", String(cycle === 0));
  next.setAttribute("aria-disabled", String(cycle === lastCycle));
}

function step(direction) {
  const cycle = Number(select.value) + direction;
  if (cycle < 0 || cycle > lastCycle) return false;
  select.value = cycle;
  showCycle();
  return true;
}

select.append(...states.map(({ cycle }) => new Option(cycle, cycle)));
select.disabled = false;
select.addEventListener("change", showCycle);
previous.addEventListener("click", () => step(-1));
next.addEventListener("click", () => step(1));

viewer.addEventListener("keydown", event => {
  if (event.defaultPrevented || event.target === select || event.target === stage ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    step(event.key === "ArrowLeft" ? -1 : 1);
  }
});

const wheelIdleMs = 180;
let lastWheelTime = -Infinity;
let lastWheelDirection = 0;
let handledWheel = false;
controls.addEventListener("wheel", event => {
  if (event.ctrlKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
  const direction = Math.sign(event.deltaY);
  if (direction !== lastWheelDirection || event.timeStamp - lastWheelTime >= wheelIdleMs) {
    handledWheel = step(direction);
  }
  lastWheelDirection = direction;
  lastWheelTime = event.timeStamp;
  if (handledWheel) event.preventDefault();
}, { passive: false });

const embed = window.frameElement;
if (embed) {
  document.documentElement.dataset.embedded = "";
  const updateHeight = () => {
    embed.style.height = `${Math.ceil(viewer.getBoundingClientRect().height)}px`;
  };
  new ResizeObserver(updateHeight).observe(viewer);
  updateHeight();
} else {
  zoom.hidden = false;
  zoom.addEventListener("click", () => {
    const fullSize = stage.classList.toggle("full-size");
    zoom.setAttribute("aria-pressed", String(fullSize));
  });
}

showCycle();
