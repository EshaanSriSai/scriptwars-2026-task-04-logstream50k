# LogStream 50K (Lite) — Zero-Jank Virtualized Terminal

A pure Vanilla HTML, CSS, and JavaScript virtualized log viewer built for **Script Wars 2026 (Task #04)** that renders **50,000 initial logs + 25 live logs/sec** while strictly maintaining **≤ 60 `.log-row` DOM nodes**.

## Features
- **Fixed DOM Pool Virtualization:** Pre-allocates exactly **60 `.log-row` elements** and recycles them on scroll via `translateY(offsetY)`.
- **Sticky Auto-Scroll:** Stays pinned to the bottom for live logs, immediately pauses when the user scrolls upward, and shows a **Jump to Latest** button.
- **Level Filtering:** Instant filtering by `ALL`, `INFO`, `WARN`, `ERROR`, and `DEBUG` across both historical and incoming logs.
- **Search & Jump-to-Match:** Keyword and **Regex** search (with invalid-regex error handling), match counter, and **Next / Prev Match** navigation.
- **Live Error-Rate Sparkline:** Real-time HTML5 `<canvas>` sparkline tracking errors per second.

## README Questions

### Question 01
> *Show me how you update `.log-row` elements on scroll. Are you reusing a fixed pool of nodes or re-rendering the visible slice, and how do you guarantee it never goes above 60 nodes even if I zoom out?*

`initRowPool()` pre-allocates a **fixed pool of 60 `.log-row` nodes** once at startup and stores them in `rowPool`. On every scroll frame, `renderVisibleRows()` calls `getVisibleRange(scrollTop, viewportHeight, totalCount)` which strictly clamps the slice size:
```js
const rawVisibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + OVERSCAN * 2;
const cappedCount = Math.min(rawVisibleCount, MAX_DOM_POOL); // MAX_DOM_POOL = 60
