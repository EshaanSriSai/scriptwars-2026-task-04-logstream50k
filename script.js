const INITIAL_LOGS = 50000;
const ROW_HEIGHT = 28;
const MAX_DOM_POOL = 60; // Hard cap: .log-row length will NEVER exceed 60
const OVERSCAN = 5;
const SPARKLINE_BUCKETS = 32;

// State
const allLogs = window.LogGenerator.generateInitial(INITIAL_LOGS);
let filteredIndices = []; // Indices into allLogs matching current level + search
let matchIndices = []; // Positions inside filteredIndices matching current search
let activeMatchCursor = -1;

let activeLevel = "ALL";
let searchQuery = "";
let useRegex = false;
let compiledRegex = null;

let isPaused = false;
let isAutoScroll = true;
let isProgrammaticScroll = false;
let streamTimer = null;
let rafPending = false;

// Error-rate sparkline ring buffer
const errorBuckets = new Array(SPARKLINE_BUCKETS).fill(0);
let currentSecondErrors = 0;

// DOM references
const viewportEl = document.getElementById("viewport");
const spacerEl = document.getElementById("spacer");
const rowsLayerEl = document.getElementById("rows-layer");

const statTotalEl = document.getElementById("stat-total");
const statFilteredEl = document.getElementById("stat-filtered");
const statDomEl = document.getElementById("stat-dom");
const streamStatusEl = document.getElementById("stream-status");
const pauseBtn = document.getElementById("pause-btn");
const jumpLatestBtn = document.getElementById("jump-latest-btn");
const autoScrollIndicatorEl = document.getElementById("autoscroll-indicator");

const searchInput = document.getElementById("search-input");
const regexToggle = document.getElementById("regex-toggle");
const matchCountEl = document.getElementById("match-count");
const searchErrorEl = document.getElementById("search-error");
const prevMatchBtn = document.getElementById("prev-match-btn");
const nextMatchBtn = document.getElementById("next-match-btn");
const filterBtns = document.querySelectorAll(".filter-btn");

const sparklineCanvas = document.getElementById("sparkline");
const sparkCtx = sparklineCanvas.getContext("2d");

// Pre-allocate a FIXED pool of 60 .log-row DOM nodes
const rowPool = [];
function initRowPool() {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < MAX_DOM_POOL; i += 1) {
    const row = document.createElement("div");
    row.className = "log-row";
    row.style.display = "none";

    const idSpan = document.createElement("span");
    idSpan.className = "log-id";

    const timeSpan = document.createElement("span");
    timeSpan.className = "log-time";

    const levelSpan = document.createElement("span");
    levelSpan.className = "log-level";

    const serviceSpan = document.createElement("span");
    serviceSpan.className = "log-service";

    const msgSpan = document.createElement("span");
    msgSpan.className = "log-msg";

    row.append(idSpan, timeSpan, levelSpan, serviceSpan, msgSpan);
    fragment.appendChild(row);
    rowPool.push({ row, idSpan, timeSpan, levelSpan, serviceSpan, msgSpan });
  }
  rowsLayerEl.appendChild(fragment);
}

// Compute visible slice capped strictly at MAX_DOM_POOL (60)
function getVisibleRange(scrollTop, viewportHeight, totalCount) {
  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const rawVisibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
  const cappedCount = Math.min(rawVisibleCount, MAX_DOM_POOL);
  const end = Math.min(totalCount, start + cappedCount);
  return { start, end, offsetY: start * ROW_HEIGHT };
}

function logMatchesSearch(log) {
  if (!searchQuery) return true;
  if (useRegex) {
    return compiledRegex ? compiledRegex.test(log.searchText) : false;
  }
  return log.searchText.includes(searchQuery);
}

function rebuildFilterAndMatches() {
  filteredIndices = [];
  matchIndices = [];
  searchErrorEl.hidden = true;
  searchErrorEl.textContent = "";

  if (useRegex && searchQuery) {
    try {
      compiledRegex = new RegExp(searchQuery, "i");
    } catch (err) {
      compiledRegex = null;
      searchErrorEl.textContent = `Invalid Regex: ${err.message}`;
      searchErrorEl.hidden = false;
    }
  } else {
    compiledRegex = null;
  }

  for (let i = 0; i < allLogs.length; i += 1) {
    const log = allLogs[i];
    if (activeLevel !== "ALL" && log.level !== activeLevel) continue;

    const filteredPos = filteredIndices.length;
    filteredIndices.push(i);

    if (searchQuery && logMatchesSearch(log)) {
      matchIndices.push(filteredPos);
    }
  }

  activeMatchCursor = matchIndices.length > 0 ? 0 : -1;
  updateSpacerAndStats();
  scheduleRender();
}

function updateSpacerAndStats() {
  const totalFiltered = filteredIndices.length;
  spacerEl.style.height = `${totalFiltered * ROW_HEIGHT}px`;

  statTotalEl.textContent = allLogs.length.toLocaleString();
  statFilteredEl.textContent = totalFiltered.toLocaleString();
  statDomEl.textContent = `${rowPool.length} / ${MAX_DOM_POOL}`;

  if (!searchQuery) {
    matchCountEl.textContent = "0 matches";
  } else if (matchIndices.length === 0) {
    matchCountEl.textContent = "0 matches";
  } else {
    matchCountEl.textContent = `${activeMatchCursor + 1} / ${matchIndices.length}`;
  }
}

// Render ONLY the visible slice by reusing the fixed pool of 60 DOM nodes
function renderVisibleRows() {
  rafPending = false;
  const totalFiltered = filteredIndices.length;
  const { start, end, offsetY } = getVisibleRange(
    viewportEl.scrollTop,
    viewportEl.clientHeight,
    totalFiltered
  );

  rowsLayerEl.style.transform = `translateY(${offsetY}px)`;

  const activeFilteredTarget =
    activeMatchCursor >= 0 ? matchIndices[activeMatchCursor] : -1;

  const count = end - start;
  for (let i = 0; i < MAX_DOM_POOL; i += 1) {
    const poolItem = rowPool[i];
    if (i >= count) {
      poolItem.row.style.display = "none";
      continue;
    }

    const filteredPos = start + i;
    const log = allLogs[filteredIndices[filteredPos]];

    poolItem.row.style.display = "flex";
    poolItem.idSpan.textContent = `#${log.id}`;
    poolItem.timeSpan.textContent = log.time;
    poolItem.levelSpan.textContent = log.level;
    poolItem.levelSpan.className = `log-level ${log.level}`;
    poolItem.serviceSpan.textContent = log.service;
    poolItem.msgSpan.textContent = log.message;

    const isMatch = searchQuery && logMatchesSearch(log);
    poolItem.row.classList.toggle("is-match", isMatch);
    poolItem.row.classList.toggle("is-active-match", filteredPos === activeFilteredTarget);
  }
}

function scheduleRender() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(renderVisibleRows);
}

function scrollToBottomProgrammatically() {
  isProgrammaticScroll = true;
  viewportEl.scrollTop = viewportEl.scrollHeight;
  requestAnimationFrame(() => {
    isProgrammaticScroll = false;
  });
}

function setAutoScroll(enabled) {
  isAutoScroll = enabled;
  jumpLatestBtn.hidden = enabled;
  autoScrollIndicatorEl.textContent = `AUTO-SCROLL: ${enabled ? "ON" : "PAUSED"}`;
}

// Jump virtual viewport directly to a filtered index
function jumpToFilteredIndex(filteredPos) {
  setAutoScroll(false);
  const targetTop =
    filteredPos * ROW_HEIGHT - viewportEl.clientHeight / 2 + ROW_HEIGHT / 2;
  isProgrammaticScroll = true;
  viewportEl.scrollTop = Math.max(0, targetTop);
  requestAnimationFrame(() => {
    isProgrammaticScroll = false;
    scheduleRender();
  });
}

// Live sparkline drawing
function drawSparkline() {
  const w = sparklineCanvas.width;
  const h = sparklineCanvas.height;
  sparkCtx.clearRect(0, 0, w, h);

  const maxVal = Math.max(...errorBuckets, 1);
  const stepX = w / (SPARKLINE_BUCKETS - 1);

  sparkCtx.strokeStyle = "#ef4444";
  sparkCtx.lineWidth = 2;
  sparkCtx.beginPath();
  errorBuckets.forEach((val, i) => {
    const x = i * stepX;
    const y = h - 3 - (val / maxVal) * (h - 6);
    if (i === 0) sparkCtx.moveTo(x, y);
    else sparkCtx.lineTo(x, y);
  });
  sparkCtx.stroke();
}

// Scroll listener distinguishing user upward scroll vs. programmatic auto-scroll
viewportEl.addEventListener("scroll", () => {
  if (!isProgrammaticScroll) {
    const distFromBottom =
      viewportEl.scrollHeight - viewportEl.scrollTop - viewportEl.clientHeight;
    if (distFromBottom > ROW_HEIGHT * 2) {
      setAutoScroll(false);
    } else {
      setAutoScroll(true);
    }
  }
  scheduleRender();
});

// Controls
filterBtns.forEach((btn) => {
  btn.addEventListener("click", () => {
    filterBtns.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeLevel = btn.dataset.level;
    rebuildFilterAndMatches();
  });
});

let searchDebounce = null;
searchInput.addEventListener("input", () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => {
    searchQuery = useRegex ? searchInput.value : searchInput.value.toLowerCase();
    rebuildFilterAndMatches();
  }, 80);
});

regexToggle.addEventListener("change", () => {
  useRegex = regexToggle.checked;
  searchQuery = useRegex ? searchInput.value : searchInput.value.toLowerCase();
  rebuildFilterAndMatches();
});

nextMatchBtn.addEventListener("click", () => {
  if (matchIndices.length === 0) return;
  activeMatchCursor = (activeMatchCursor + 1) % matchIndices.length;
  updateSpacerAndStats();
  jumpToFilteredIndex(matchIndices[activeMatchCursor]);
});

prevMatchBtn.addEventListener("click", () => {
  if (matchIndices.length === 0) return;
  activeMatchCursor =
    (activeMatchCursor - 1 + matchIndices.length) % matchIndices.length;
  updateSpacerAndStats();
  jumpToFilteredIndex(matchIndices[activeMatchCursor]);
});

jumpLatestBtn.addEventListener("click", () => {
  setAutoScroll(true);
  scrollToBottomProgrammatically();
  scheduleRender();
});

pauseBtn.addEventListener("click", () => {
  isPaused = !isPaused;
  pauseBtn.textContent = isPaused ? "Resume Stream" : "Pause Stream";
  streamStatusEl.textContent = isPaused ? "PAUSED" : "LIVE · 25/s";
  streamStatusEl.className = `status-pill ${isPaused ? "paused" : "live"}`;
});

window.addEventListener("resize", scheduleRender);

// Live stream handler (25 logs/sec)
function handleIncomingLogs(batch) {
  if (isPaused) return;
  for (let i = 0; i < batch.length; i += 1) {
    const log = batch[i];
    const logIdx = allLogs.length;
    allLogs.push(log);

    if (log.level === "ERROR") currentSecondErrors += 1;

    if (activeLevel === "ALL" || log.level === activeLevel) {
      const filteredPos = filteredIndices.length;
      filteredIndices.push(logIdx);
      if (searchQuery && logMatchesSearch(log)) {
        matchIndices.push(filteredPos);
      }
    }
  }

  updateSpacerAndStats();
  if (isAutoScroll) {
    scrollToBottomProgrammatically();
  }
  scheduleRender();
}

// Sparkline tick (1Hz)
const sparkTimer = setInterval(() => {
  errorBuckets.shift();
  errorBuckets.push(currentSecondErrors);
  currentSecondErrors = 0;
  drawSparkline();
}, 1000);

// Clean teardown
window.addEventListener("beforeunload", () => {
  if (streamTimer) clearInterval(streamTimer);
  clearInterval(sparkTimer);
});

// Boot
initRowPool();
rebuildFilterAndMatches();
scrollToBottomProgrammatically();
drawSparkline();
streamTimer = window.LogGenerator.startStream(handleIncomingLogs, 25);
