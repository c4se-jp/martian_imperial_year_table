// 本番監視には接續しない、5 分窗の集約規則を比較するための試作品。
// 時刻は UTC の Unix ミリ秒。窗は [start, end)、cutoff は取込完了時刻。
export function classifyWindow({ start, end, cutoff, locations, points }) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end ||
      !Number.isFinite(cutoff) || cutoff < end ||
      !Array.isArray(locations) || locations.length < 2 ||
      locations.some((location) => typeof location !== 'string' || !location) ||
      new Set(locations).size !== locations.length || !Array.isArray(points)) {
    throw new Error('窗・締切・測定地點の指定が不正です');
  }

  const expected = new Set(locations);
  const latest = new Map();
  for (const point of points) {
    if (!expected.has(point.location) || !Number.isFinite(point.time) ||
        !Number.isFinite(point.arrivedAt) || typeof point.passed !== 'boolean') {
      throw new Error('測定値の指定が不正です');
    }
    if (point.time < start || point.time >= end || point.arrivedAt > cutoff) continue;

    const previous = latest.get(point.location);
    if (!previous || point.time > previous.time) {
      latest.set(point.location, { time: point.time, passed: point.passed });
    } else if (point.time === previous.time && point.passed !== previous.passed) {
      // 同一時刻に矛盾する結果は入力順に依存せず判定不能とする。
      previous.passed = null;
    }
  }

  const failed = [...latest.values()].filter((point) => point.passed === false).length;
  const unknown = locations.filter((location) => !latest.has(location) || latest.get(location).passed === null);
  return {
    status: failed >= 2 ? 'bad' : unknown.length > 0 ? 'unknown' : 'good',
    failed,
    unknown,
  };
}
