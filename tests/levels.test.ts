import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { beatHz, focusNames, preset } from "../skills/audio/engine.js";
import { recommendSession } from "../skills/orchestrator/orchestrator.js";
import { scripts } from "../src/client/narration-scripts.js";
import { readBlob } from "../api/_lib/blob.js";
import { allow, clientIp } from "../api/_lib/guard.js";
import type { ApiRequest, ApiResponse } from "../api/_lib/types.js";

test("all 35 focus presets have a name and descending beat range", () => {
  assert.equal(focusNames.length, 35);
  for (let level = 1; level <= 35; level++) {
    const value = preset(level);
    assert.equal(value.displayName, focusNames[level - 1]);
    assert.equal(value.beatStartHz, beatHz(level));
    assert.ok(value.beatStartHz > value.beatEndHz);
    assert.ok(value.carrierHz > 0);
  }
  assert.equal(beatHz(0), beatHz(1));
  assert.equal(beatHz(100), beatHz(35));
});

test("recommendations stay within supported levels and durations", () => {
  for (const goal of [
    "calm",
    "focus",
    "sleep",
    "recovery",
    "deep_relaxation",
    "insight",
  ]) {
    for (const timeAvailableMin of [10, 14, 20, 30]) {
      const result = recommendSession({
        goal,
        timeAvailableMin,
        stress: 0.9,
        fatigue: 0.7,
      });
      assert.ok(result.level >= 1 && result.level <= 35);
      assert.ok(result.durationMin >= 10 && result.durationMin <= 30);
    }
  }
  assert.equal(recommendSession({ goal: "insight", stress: 0.9 }).level, 12);
});

test("the narration library contains nine scripts per level", () => {
  assert.equal(scripts.length, 35 * 9);
  for (let level = 1; level <= 35; level++) {
    assert.ok(scripts[(level - 1) * 9].startsWith(`Focus level ${level}.`));
  }
});

test("private storage streams are read in order", async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2]));
      controller.enqueue(new Uint8Array([3]));
      controller.close();
    },
  });
  assert.deepEqual(await readBlob(stream), Buffer.from([1, 2, 3]));
});

test("request throttling rejects excess requests", () => {
  const request = {
    headers: { "x-vercel-forwarded-for": "192.0.2.10, 192.0.2.20" },
  } as unknown as ApiRequest;
  let code = 0;
  const response = {
    setHeader() {},
    status(value: number) {
      code = value;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as ApiResponse;
  assert.equal(clientIp(request), "192.0.2.10");
  assert.equal(allow(request, response, "unit-test", 1), true);
  assert.equal(allow(request, response, "unit-test", 1), false);
  assert.equal(code, 429);
});

test("static pages and offline dependencies reference built assets", () => {
  for (const page of ["index.html", "narration-studio.html"]) {
    const html = readFileSync(`public/${page}`, "utf8");
    const script = html.match(/<script type="module" src="\.\/(.*?)"/)?.[1];
    assert.ok(script, `Missing module in ${page}`);
    assert.ok(existsSync(`public/${script}`), `Missing ${script}`);
  }
  for (const file of [
    "sw.js",
    "build/src/client/dom.js",
    "build/skills/audio/engine.js",
    "build/src/client/narration-scripts.js",
  ])
    assert.ok(existsSync(`public/${file}`), `Missing ${file}`);
});
