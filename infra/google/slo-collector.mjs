const projectId = requiredEnv("PROJECT_ID");
const expectedCheckerCount = Number(requiredEnv("EXPECTED_CHECKER_COUNT"));
const checks = {
  ui: requiredEnv("UI_UPTIME_CHECK_ID"),
  rest: requiredEnv("REST_UPTIME_CHECK_ID"),
};

const windowMs = 5 * 60 * 1000;
const ingestionDelayMs = 10 * 60 * 1000;
const maxBackfillAgeMs = 24 * 60 * 60 * 1000;
const maxWindowsPerRun = 6;
const goodMetricType = "custom.googleapis.com/martian_slo/window_good";
const completeMetricType = "custom.googleapis.com/martian_slo/window_data_complete";

if (!Number.isSafeInteger(expectedCheckerCount) || expectedCheckerCount < 2) {
  throw new Error("EXPECTED_CHECKER_COUNT must be an integer of at least 2");
}

const token = await getAccessToken();
const now = Date.now();
const targetEnd = Math.floor(now / windowMs) * windowMs - ingestionDelayMs;

for (const [service, checkId] of Object.entries(checks)) {
  const latest = await latestWrittenWindow(service, token, now);
  const ends = [];

  if (latest === null) {
    ends.push(targetEnd);
  } else {
    const firstWritableEnd = Math.ceil((now - maxBackfillAgeMs + windowMs) / windowMs) * windowMs;
    const firstMissingEnd = latest + windowMs;
    if (firstMissingEnd < firstWritableEnd) {
      console.warn(JSON.stringify({
        service,
        event: "unrecoverable_window_gap",
        skippedWindows: Math.floor((firstWritableEnd - firstMissingEnd) / windowMs),
      }));
    }
    for (let end = Math.max(firstMissingEnd, firstWritableEnd);
      end <= targetEnd && ends.length < maxWindowsPerRun;
      end += windowMs) {
      ends.push(end);
    }
  }

  for (const end of ends) {
    const result = await readWindow(checkId, end, token);
    await writeWindow(service, end, result, token);
    console.log(JSON.stringify({
      service,
      windowEnd: new Date(end).toISOString(),
      good: result.good,
      dataComplete: result.complete,
      failedCheckers: result.failed,
      observedCheckers: result.observed,
    }));
  }
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function getAccessToken() {
  const response = await fetch(
    "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
    { headers: { "Metadata-Flavor": "Google" } },
  );
  if (!response.ok) throw new Error(`Metadata token request failed: ${response.status}`);
  const body = await response.json();
  if (typeof body.access_token !== "string") throw new Error("Metadata token response has no access_token");
  return body.access_token;
}

async function listTimeSeries(filter, start, end, token) {
  const url = new URL(`https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`);
  url.searchParams.set("filter", filter);
  url.searchParams.set("interval.startTime", new Date(start).toISOString());
  url.searchParams.set("interval.endTime", new Date(end).toISOString());
  url.searchParams.set("view", "FULL");
  url.searchParams.set("pageSize", "1000");

  const series = [];
  while (true) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) {
      throw new Error(`Cloud Monitoring timeSeries.list failed: ${response.status} ${JSON.stringify(body)}`);
    }
    if (Array.isArray(body.timeSeries)) series.push(...body.timeSeries);
    if (!body.nextPageToken) break;
    url.searchParams.set("pageToken", body.nextPageToken);
  }
  return series;
}

async function latestWrittenWindow(service, token, now) {
  const filter = `metric.type = "${goodMetricType}" AND metric.label.service = "${service}"`;
  const series = await listTimeSeries(filter, now - 31 * 24 * 60 * 60 * 1000, now, token);
  let latest = null;

  for (const timeSeries of series) {
    for (const point of timeSeries.points ?? []) {
      const end = Date.parse(point.interval?.endTime ?? "");
      if (Number.isFinite(end) && (latest === null || end > latest)) latest = end;
    }
  }
  return latest;
}

async function readWindow(checkId, end, token) {
  const start = end - windowMs;
  const filter =
    `metric.type = "monitoring.googleapis.com/uptime_check/check_passed" AND metric.label.check_id = "${checkId}"`;
  const series = await listTimeSeries(filter, start, end, token);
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
    // 缺損・矛盾を成功率の分母から除外しないやう、不完全な窗は不良とする。
    good: complete && failed < 2,
    complete,
    failed,
    observed: latestByLocation.size,
  };
}

async function writeWindow(service, end, result, token) {
  const timestamp = new Date(end).toISOString();
  const timeSeries = [
    {
      metric: { type: goodMetricType, labels: { service } },
      resource: { type: "global", labels: { project_id: projectId } },
      points: [{ interval: { endTime: timestamp }, value: { boolValue: result.good } }],
    },
    {
      metric: { type: completeMetricType, labels: { service } },
      resource: { type: "global", labels: { project_id: projectId } },
      points: [{ interval: { endTime: timestamp }, value: { boolValue: result.complete } }],
    },
  ];
  const response = await fetch(`https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ timeSeries }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Cloud Monitoring timeSeries.create failed: ${response.status} ${JSON.stringify(body)}`);
  }
}
