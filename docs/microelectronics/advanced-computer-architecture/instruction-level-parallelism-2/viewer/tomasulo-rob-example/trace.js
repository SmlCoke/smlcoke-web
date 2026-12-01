export const flushCycle = 15;
export const lastCycle = 25;
export const target = "0x140";
export const registers = ["X5", "F0", "F6", "F8", "F10", "F12", "F14", "F16"];
export const stations = ["Mul1", "Mul2", "IMul", "Add1", "Add2", "Branch"];
export const loadSlots = ["Load1", "Load2"];
export const robSize = 8;

const initialRF = { X0: 0, X1: 0x200, X5: 0, X6: 2, X7: 3, F0: 2, F2: 3, F4: 4,
  F6: 1, F8: 0, F10: 0, F12: 0, F14: 0, F16: 0 };
const initialMemory = { "0x200": 8, "0x208": 99 };

// EXE bounds are inclusive. A squashed instruction's last EXE cycle is the
// last cycle that actually ran. All other cycles are end-of-cycle snapshots.
export const program = [
  { pc: "0x100", op: "FMUL.D", sources: ["F2", "F4"], dest: "F0", slot: "Mul1",
    tag: 1, issue: 1, exe: [2, 11], write: 12, commit: 13 },
  { pc: "0x104", op: "MUL", sources: ["X6", "X7"], dest: "X5", slot: "IMul",
    tag: 2, issue: 2, exe: [3, 8], write: 9, commit: 14 },
  { pc: "0x108", op: "BNE", sources: ["X5", "X0"], slot: "Branch", target,
    tag: 3, issue: 3, exe: [10, 10], write: 11, commit: 15 },
  { pc: "0x10C", op: "FLD", sources: ["X1"], dest: "F6", offset: 0, slot: "Load1",
    tag: 4, issue: 4, exe: [5, 6], write: 7, wrong: true },
  { pc: "0x110", op: "FADD.D", sources: ["F6", "F2"], dest: "F8", slot: "Add1",
    tag: 5, issue: 5, exe: [8, 9], write: 10, wrong: true },
  { pc: "0x114", op: "FSD", sources: ["X1", "F6"], offset: 8,
    tag: 6, issue: 6, exe: [7, 7], write: 8, wrong: true },
  { pc: "0x118", op: "FMUL.D", sources: ["F0", "F2"], dest: "F10", slot: "Mul2",
    tag: 7, issue: 7, exe: [13, 14], wrong: true },
  { pc: "0x11C", op: "FSUB.D", sources: ["F6", "F4"], dest: "F12", slot: "Add2",
    tag: 8, issue: 8, exe: [10, 11], write: 13, wrong: true },
  { pc: target, op: "FADD.D", sources: ["F0", "F2"], dest: "F10", slot: "Add1",
    tag: 1, issue: 16, exe: [17, 18], write: 19, commit: 20 },
  { pc: "0x144", op: "FSD", sources: ["X1", "F0"], offset: 8,
    tag: 2, issue: 17, exe: [18, 18], write: 19, commit: 21 },
  { pc: "0x148", op: "FLD", sources: ["X1"], dest: "F14", offset: 8, slot: "Load1",
    tag: 3, issue: 18, exe: [19, 20], write: 21, commit: 22 },
  { pc: "0x14C", op: "FADD.D", sources: ["F14", "F2"], dest: "F16", slot: "Add2",
    tag: 4, issue: 19, exe: [22, 23], write: 24, commit: 25 },
];

const queuedWrongPath = [
  { pc: "0x120", op: "FLD", dest: "F14", offset: 16, sources: ["X1"], wrong: true },
  { pc: "0x124", op: "FADD.D", dest: "F16", sources: ["F4", "F2"], wrong: true },
];

export function instructionText(i) {
  const [j, k] = i.sources;
  if (i.op === "FLD") return `${i.op} ${i.dest}, ${i.offset}(${j})`;
  if (i.op === "FSD") return `${i.op} ${k}, ${i.offset}(${j})`;
  return `${i.op} ${i.dest ?? j}, ${i.dest ? j : k}, ${i.dest ? k : i.target}`;
}

export function type(i) {
  if (i.op === "FSD") return "Store";
  if (i.op === "BNE") return "Branch";
  return "Register";
}

export function usesCdb(i) {
  return type(i) === "Register";
}

const finish = i => i.wrong ? flushCycle : i.commit;
const live = (i, cycle) => i.issue <= cycle && cycle < finish(i);
const address = (base, offset) => `0x${(base + offset).toString(16).toUpperCase()}`;
const nextTag = tag => tag % robSize + 1;

// Bind an operand to its latest producer at Issue, before changing Qi.
// The producer identity survives both Commit and eventual reuse of the slot.
for (const i of program) {
  i.operands = i.sources.map(reg => {
    const producer = program.findLast(candidate =>
      candidate.issue < i.issue && candidate.dest === reg &&
      (!candidate.wrong || i.issue <= flushCycle));
    const value = producer ? producer.result : initialRF[reg];
    if (!producer || producer.commit < i.issue) return { value, source: "RF" };
    if (producer.write < i.issue) return { value, producer, source: "ROB" };
    return { value, producer, source: "CDB" };
  });

  const [j, k] = i.operands.map(op => op.value);
  switch (i.op) {
    case "FMUL.D":
    case "MUL":
      i.result = j * k;
      break;
    case "FADD.D":
      i.result = j + k;
      break;
    case "FSUB.D":
      i.result = j - k;
      break;
    case "BNE":
      i.result = j !== k ? "T" : "NT";
      break;
    case "FSD":
      i.address = address(j, i.offset);
      i.result = k;
      break;
    case "FLD": {
      i.address = address(j, i.offset);
      const readCycle = i.exe[1];
      const priorStore = program.findLast(candidate =>
        candidate.issue < i.issue && type(candidate) === "Store" &&
        candidate.address === i.address && (!candidate.wrong || readCycle < flushCycle));
      if (priorStore && priorStore.commit >= readCycle) i.forwardedFrom = priorStore;
      i.result = priorStore?.result ?? initialMemory[i.address];
      break;
    }
  }
}

export function operandAt(operand, cycle) {
  if (operand.source === "CDB" && !(operand.producer.write <= cycle)) {
    return { value: "", tag: `#${operand.producer.tag}` };
  }
  return { value: operand.value, tag: "0" };
}

export function snapshot(cycle) {
  const issued = program.find(i => i.issue === cycle);
  const writing = program.filter(i => i.write === cycle);
  const committed = program.find(i => i.commit === cycle);
  const active = program.filter(i => live(i, cycle));
  const afterRedirect = cycle > flushCycle;
  const retired = program.filter(i => i.commit <= cycle);
  const lastIssued = program.findLast(i => i.issue <= cycle && (!afterRedirect || i.issue > flushCycle));
  const tail = cycle === flushCycle || !lastIssued ? 1 : nextTag(lastIssued.tag);
  const rf = { ...initialRF };
  const memory = { ...initialMemory };
  const qi = Object.fromEntries(registers.map(reg => [reg, "0"]));

  for (const i of retired) {
    if (i.dest) rf[i.dest] = i.result;
    if (type(i) === "Store") memory[i.address] = i.result;
  }
  for (const i of active) {
    if (i.dest) qi[i.dest] = `#${i.tag}`;
  }

  const path = afterRedirect ? program.filter(i => i.issue > flushCycle)
    : [...program.filter(i => i.issue < flushCycle), ...queuedWrongPath];
  const queue = cycle === flushCycle ? [] : path.filter(i => !i.issue || i.issue > cycle).slice(0, 2);

  return {
    cycle, issued, writing, committed, active, rf, memory, qi, queue, tail,
    head: active[0]?.tag ?? tail,
    branch: active.find(i => i.op === "BNE"),
    cdb: writing.find(usesCdb),
    forwarding: active.find(i => i.forwardedFrom && i.exe[1] === cycle),
    flushed: cycle === flushCycle,
  };
}

export function robDestination(i, cycle) {
  if (i.dest) return i.dest;
  if (i.op === "FSD" && cycle >= i.exe[0]) return i.address;
  return "";
}

export function robValue(i, cycle) {
  if (i.op === "FSD") {
    const data = operandAt(i.operands[1], cycle);
    return data.value;
  }
  if (!(i.write <= cycle)) return "";
  return i.result;
}

export function stationPhase(i, cycle) {
  if (cycle < i.exe[0]) return "Wait";
  if (cycle <= i.exe[1]) return "EXE";
  return "WR";
}
