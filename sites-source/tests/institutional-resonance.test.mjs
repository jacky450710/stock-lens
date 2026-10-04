import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { transform } from "esbuild";

const source = readFileSync(
  new URL("../lib/institutional-resonance.ts", import.meta.url),
  "utf8",
);
const compiled = await transform(source, { loader: "ts", format: "esm" });
const api = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.code).toString("base64")}`
);
const five = (v) => Array.from({ length: 5 }, () => v);

test("Level 3 土洋合作優先於單一法人主導", () => {
  const r = api.assessInstitutionalResonance(
    { foreign: 0.28, trust: 0.14, dealer: 0.01 },
    100,
    five({ foreign: 0.1, trust: 0.05, dealer: 0 }),
  );
  assert.equal(r.kind, "collaboration");
  assert.equal(r.level, 3);
  assert.equal(r.syncDays, 5);
});
test("小額正數不會誤判土洋合作", () =>
  assert.equal(
    api.assessInstitutionalResonance(
      { foreign: 0.001, trust: 0.001, dealer: 0 },
      100,
      five({ foreign: 0.001, trust: 0.001, dealer: 0 }),
    ).kind,
    "none",
  ));
test("實質同步賣超判定三大棄守", () =>
  assert.equal(
    api.assessInstitutionalResonance(
      { foreign: -0.12, trust: -0.05, dealer: -0.04 },
      100,
      [{ foreign: -1, trust: -1, dealer: -1 }],
    ).kind,
    "abandon",
  ));
test("外資達門檻且占比明顯才判定主導", () =>
  assert.equal(
    api.assessInstitutionalResonance(
      { foreign: 0.18, trust: 0.02, dealer: 0.01 },
      100,
      [],
    ).kind,
    "foreign",
  ));
test("缺少成交值時不產生訊號", () =>
  assert.equal(
    api.assessInstitutionalResonance(
      { foreign: 10, trust: 10, dealer: 10 },
      0,
      [],
    ).kind,
    "none",
  ));
