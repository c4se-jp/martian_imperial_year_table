export const windowMs = 5 * 60 * 1000;

export async function listTimeSeries({ projectId, filter, start, end, token, fetchFn = fetch }) {
  const url = new URL(`https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`);
  url.searchParams.set("filter", filter);
  url.searchParams.set("interval.startTime", new Date(start).toISOString());
  url.searchParams.set("interval.endTime", new Date(end).toISOString());
  url.searchParams.set("view", "FULL");
  url.searchParams.set("pageSize", "1000");

  const series = [];
  while (true) {
    const response = await fetchFn(url, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(`Cloud Monitoring timeSeries.list failed: ${response.status} ${JSON.stringify(body)}`);
    }
    if ((Array.isArray(body.executionErrors) && body.executionErrors.length > 0) ||
        (Array.isArray(body.unreachable) && body.unreachable.length > 0)) {
      throw new Error(`Cloud Monitoring timeSeries.list returned partial data: ${JSON.stringify({
        executionErrors: body.executionErrors,
        unreachable: body.unreachable,
      })}`);
    }
    if (Array.isArray(body.timeSeries)) series.push(...body.timeSeries);
    if (!body.nextPageToken) break;
    url.searchParams.set("pageToken", body.nextPageToken);
  }
  return series;
}

export async function readWindow({
  checkId,
  end,
  token,
  projectId,
  expectedCheckerCount,
  fetchFn = fetch,
}) {
  const start = end - windowMs;
  const filter =
    `metric.type = "monitoring.googleapis.com/uptime_check/check_passed" AND metric.label.check_id = "${checkId}"`;
  // Monitoring の読み取り範囲は (startTime, endTime]。境界時刻 start の点を受け取るため1msだけ広げる。
  const series = await listTimeSeries({ projectId, filter, start: start - 1, end, token, fetchFn });
  const latestByLocation = new Map();

  for (const timeSeries of series) {
    const location = timeSeries.metric?.labels?.checker_location;
    if (typeof location !== "string" || !location) continue;

    for (const point of timeSeries.points ?? []) {
      const time = Date.parse(point.interval?.endTime ?? "");
      const passed = point.value?.boolValue;
      if (!Number.isFinite(time) || time < start || time >= end || typeof passed !== "boolean") continue;

      const previous = latestByLocation.get(location);
      if (!previous || time > previous.time) {
        latestByLocation.set(location, { time, passed, conflict: false });
      } else if (time === previous.time && passed !== previous.passed) {
        previous.conflict = true;
      }
    }
  }

  const failed = [...latestByLocation.values()].filter((point) => point.passed === false).length;
  const complete = latestByLocation.size === expectedCheckerCount &&
    [...latestByLocation.values()].every((point) => !point.conflict);

  return {
    // 缺損・矛盾を成功率の分母から除外しないやう、不完全な窓は不良とする。
    good: complete && failed < 2,
    complete,
    failed,
    observed: latestByLocation.size,
  };
}

export async function readAndWriteWindow({
  service,
  checkId,
  end,
  token,
  projectId,
  expectedCheckerCount,
  fetchFn = fetch,
  writeWindowFn,
}) {
  const result = await readWindow({ checkId, end, token, projectId, expectedCheckerCount, fetchFn });
  await writeWindowFn(service, end, result, token);
  return result;
}
