import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../components/stock/market-hub.tsx", import.meta.url),
  "utf8",
);

test("forced refresh updates official market flow before rebuilding heatmap", () => {
  const flow = source.indexOf("const sourceUpdated = await load(true)");
  const heatmap = source.indexOf("if (sourceUpdated) await loadHeatmap(true)");
  assert.ok(flow >= 0);
  assert.ok(heatmap > flow);
  assert.doesNotMatch(
    source.slice(source.indexOf("refreshFn.current"), source.indexOf("useEffect", source.indexOf("refreshFn.current"))),
    /Promise\.all/,
  );
});

test("automatic foreground polling reads D1 snapshots without upstream refresh", () => {
  assert.doesNotMatch(source, /background=1/);
  assert.match(source, /mode=history&cached=1/);
  assert.match(source, /api\/market-status/);
  assert.match(source, /setInterval\(check, 60_000\)/);
});
