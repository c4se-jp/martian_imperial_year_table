import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyWindow } from "./uptime-slo-experiment.mjs";

const locations = ["a", "b", "c"];
const point = (location, passed, time = 150, arrivedAt = 310) => ({
	location,
	passed,
	time,
	arrivedAt,
});
const classify = (points, overrides = {}) =>
	classifyWindow({
		start: 100,
		end: 300,
		cutoff: 320,
		locations,
		points,
		...overrides,
	});

test("全成功と 1 地點失敗は good、2 地點失敗は bad", () => {
	assert.equal(
		classify([point("a", true), point("b", true), point("c", true)]).status,
		"good",
	);
	assert.equal(
		classify([point("a", false), point("b", true), point("c", true)]).status,
		"good",
	);
	assert.equal(
		classify([point("a", false), point("b", false), point("c", true)]).status,
		"bad",
	);
});

test("缺損は成功とみなさず、2 地點失敗が確定してゐれば bad", () => {
	assert.deepEqual(classify([]), {
		status: "unknown",
		failed: 0,
		unknown: locations,
	});
	assert.deepEqual(classify([point("a", false), point("b", true)]), {
		status: "unknown",
		failed: 1,
		unknown: ["c"],
	});
	assert.equal(classify([point("a", false), point("b", false)]).status, "bad");
});

test("同一地點の重複は一票、最新の測定時刻を採用する", () => {
	const points = [
		point("a", false, 170),
		point("a", false, 170),
		point("a", true, 160),
		point("b", true),
		point("c", true),
	];
	assert.deepEqual(classify(points), {
		status: "good",
		failed: 1,
		unknown: [],
	});
	assert.deepEqual(classify([...points].reverse()), classify(points));
});

test("同一時刻の矛盾は判定不能で、後の時刻の結果があればそれを採用", () => {
	const points = [
		point("a", true),
		point("a", false),
		point("a", false),
		point("b", true),
		point("c", true),
	];
	assert.equal(classify(points).status, "unknown");
	assert.deepEqual(classify([...points].reverse()), classify(points));
	assert.equal(classify([...points, point("a", true, 160)]).status, "good");
});

test("窗の開始を含み終了を含まない、締切後の到着は含めない", () => {
	const points = [
		point("a", true, 100),
		point("b", true, 299),
		point("c", true, 300),
		point("c", true, 200, 321),
	];
	assert.deepEqual(classify(points), {
		status: "unknown",
		failed: 0,
		unknown: ["c"],
	});
	assert.equal(classify(points, { cutoff: 321 }).status, "good");
});

test("複數點が窗境界を跨ぐ場合、地點ごとに窗內だけで最新點を選ぶ", () => {
	const points = [
		point("a", true, 295),
		point("a", false, 305),
		point("b", true, 290),
		point("b", false, 310),
		point("c", true, 280),
	];
	assert.equal(classify(points).status, "good");
	assert.deepEqual(classify(points, { start: 300, end: 500, cutoff: 520 }), {
		status: "bad",
		failed: 2,
		unknown: ["c"],
	});
});

test("無效な設定や想定外の地點を拒否する", () => {
	assert.throws(() => classify([], { locations: ["a", "a"] }));
	assert.throws(() => classify([], { cutoff: 299 }));
	assert.throws(() => classify([point("other", true)]));
	assert.throws(() => classify([point("a", "true")]));
});
