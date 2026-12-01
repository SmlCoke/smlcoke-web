const viewer = document.querySelector(".viewer");
const stage = viewer.querySelector(".stage");
const snapshot = viewer.querySelector(".snapshot");
const previous = viewer.querySelector(".previous");
const next = viewer.querySelector(".next");
const controls = viewer.querySelector(".cycle-controls");
const cycleSelect = controls.querySelector("#cycle");
const zoom = controls.querySelector(".zoom");
const cycleStatus = viewer.querySelector(".cycle-status");

function showCycle() {
  const cycle = cycleSelect.value;
  const frame = `./frames/cycle-${cycle.padStart(2, "0")}.webp`;
  snapshot.src = frame;
  snapshot.alt = `Cycle ${cycle} 的指令、保留站与寄存器状态`;
  cycleStatus.textContent = `Cycle ${cycle}`;
  previous.setAttribute("aria-disabled", String(cycleSelect.selectedIndex === 0));
  next.setAttribute("aria-disabled", String(cycleSelect.selectedIndex === cycleSelect.length - 1));
}

function step(direction) {
  const index = cycleSelect.selectedIndex + direction;
  if (index < 0 || index >= cycleSelect.length) {
    return false;
  }

  cycleSelect.selectedIndex = index;
  showCycle();
  return true;
}

previous.addEventListener("click", () => step(-1));
next.addEventListener("click", () => step(1));
cycleSelect.addEventListener("change", showCycle);

viewer.addEventListener("keydown", (event) => {
  if (event.defaultPrevented || event.target === cycleSelect || event.target === stage ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return;
  }

  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    step(event.key === "ArrowLeft" ? -1 : 1);
  }
});

const wheelIdleMs = 180;
let lastWheelTime = -Infinity;
let lastWheelDirection = 0;
let handledWheel = false;

controls.addEventListener("wheel", (event) => {
  if (event.ctrlKey || event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
    return;
  }

  const direction = Math.sign(event.deltaY);
  if (direction !== lastWheelDirection || event.timeStamp - lastWheelTime >= wheelIdleMs) {
    handledWheel = step(direction);
  }
  lastWheelTime = event.timeStamp;
  lastWheelDirection = direction;

  if (handledWheel) {
    event.preventDefault();
  }
}, { passive: false });

// Size the same-origin embed to the responsive content as it changes width.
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
