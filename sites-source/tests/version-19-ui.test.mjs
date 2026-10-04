import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const hub = readFileSync(
  new URL("../components/stock/market-hub.tsx", import.meta.url),
  "utf8",
);
const heatmap = readFileSync(
  new URL("../components/stock/market-heatmap.tsx", import.meta.url),
  "utf8",
);
const flow = readFileSync(
  new URL("../components/stock/fund-flow-map.tsx", import.meta.url),
  "utf8",
);
const css = readFileSync(
  new URL("../app/globals.css", import.meta.url),
  "utf8",
);

test("homepage heatmap owns the only visible title and refresh action", () => {
  assert.match(hub, /tab !== "today" &&/);
  assert.match(heatmap, /MARKET HEATMAP/);
  assert.match(heatmap, /heatmap-refresh/);
  assert.match(heatmap, /資料來源/);
});
test("heatmap exposes canonical sector filters without a second classifier", () => {
  for (const label of [
    "全部市場",
    "半導體",
    "AI",
    "PCB",
    "金融",
    "航運",
    "生技醫療",
    "重電／綠能",
  ])
    assert.match(heatmap, new RegExp(label));
  assert.doesNotMatch(heatmap, /includes\(s\.name\)|match\(.*name/);
});
test("fund map exposes period-aware resonance filters and sparse visual signals", () => {
  for (const label of ["土洋合作", "外資主導", "投信主導", "三大棄守"])
    assert.match(flow, new RegExp(label));
  assert.match(flow, /selectedDates = allDates\.slice\(-period\)/);
  assert.match(flow, /resonanceClass/);
  assert.match(css, /prefers-reduced-motion:reduce/);
});
