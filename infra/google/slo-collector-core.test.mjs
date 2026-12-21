import { test } from "node:test";
import assert from "node:assert/strict";
import { listTimeSeries, readAndWriteWindow } from "./slo-collector-core.mjs";

function monitoringSeries(samples) {
  return [...new Set(samples.map((sample) => sample.location))].map((location) => ({
    metric: { labels: { checker_location: location } },
    points: samples.filter((sample) => sample.location === location).map((sample) => ({
      interval: { endTime: new Date(sample.time).toISOString() },
      value: { boolValue: sample.passed },
    })),
  }));
}

test("(start, end] APIの讀み取りで窓境界の點を次の [start, end) 窓に一度だけ含める", async () => {
  const samples = [
    { location: "a", time: 0, passed: true },
    { location: "b", time: 1_000, passed: true },
    { location: "a", time: 300_000, passed: true },
    { location: "b", time: 301_000, passed: true },
  ];
  const requested = [];
  const fetchFn = async (input) => {
    const url = new URL(input);
    const start = Date.parse(url.searchParams.get("interval.startTime"));
    const end = Date.parse(url.searchParams.get("interval.endTime"));
    requested.push({ start, end });
    // Cloud Monitoringと同じく start は含まず、end は含む。
    const visible = samples.filter((sample) => sample.time > start && sample.time <= end);
    return { ok: true, json: async () => ({ timeSeries: monitoringSeries(visible) }) };
  };
  const writeWindowFn = async () => {};
  const options = {
    service: "ui", checkId: "check", token: "token", projectId: "project",
    expectedCheckerCount: 2, fetchFn, writeWindowFn,
  };

  const first = await readAndWriteWindow({ ...options, end: 300_000 });
  const second = await readAndWriteWindow({ ...options, end: 600_000 });

  assert.equal(first.good, true);
  assert.equal(first.observed, 2);
  assert.equal(second.good, true);
  assert.equal(second.observed, 2);
  assert.deepEqual(requested, [
    { start: -1, end: 300_000 },
    { start: 299_999, end: 600_000 },
  ]);
});

test("任意頁の executionErrors / unreachable がある部分應答は失敗する", async () => {
  for (const partial of [
    { executionErrors: [{ code: 13, message: "temporary failure" }] },
    { unreachable: ["zone-a"] },
  ]) {
    let page = 0;
    const fetchFn = async () => {
      page += 1;
      return {
        ok: true,
        json: async () => page === 1
          ? { timeSeries: [{ id: "first" }], nextPageToken: "next" }
          : { timeSeries: [{ id: "second" }], ...partial },
      };
    };

    await assert.rejects(listTimeSeries({
      projectId: "project", filter: "metric.type=\"test\"", start: 0, end: 1, token: "token", fetchFn,
    }), /returned partial data/);
    assert.equal(page, 2);
  }
});

test("部分應答では窓を書かず、完全讀み取りに復舊した次囘に同じ窓を書ける", async () => {
  let attempts = 0;
  const writes = [];
  const samples = [
    { location: "a", time: 1_000, passed: true },
    { location: "b", time: 2_000, passed: true },
  ];
  const fetchFn = async () => {
    attempts += 1;
    return {
      ok: true,
      json: async () => attempts === 1
        ? { timeSeries: monitoringSeries(samples), unreachable: ["zone-a"] }
        : { timeSeries: monitoringSeries(samples) },
    };
  };
  const options = {
    service: "ui", checkId: "check", end: 300_000, token: "token", projectId: "project",
    expectedCheckerCount: 2, fetchFn,
    writeWindowFn: async (...args) => writes.push(args),
  };

  await assert.rejects(readAndWriteWindow(options), /returned partial data/);
  assert.equal(writes.length, 0);
  const result = await readAndWriteWindow(options);
  assert.equal(result.good, true);
  assert.equal(writes.length, 1);
});
