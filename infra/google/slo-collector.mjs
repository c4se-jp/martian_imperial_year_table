import { listTimeSeries, readAndWriteWindow, windowMs } from "./slo-collector-core.mjs";

const projectId = requiredEnv("PROJECT_ID");
const expectedCheckerCount = Number(requiredEnv("EXPECTED_CHECKER_COUNT"));
const checks = {
  ui: requiredEnv("UI_UPTIME_CHECK_ID"),
  rest: requiredEnv("REST_UPTIME_CHECK_ID"),
};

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

const failedServices = [];
for (const [service, checkId] of Object.entries(checks)) {
  try {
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
      const result = await readAndWriteWindow({
        service,
        checkId,
        end,
        token,
        projectId,
        expectedCheckerCount,
        writeWindowFn: writeWindow,
      });
      console.log(JSON.stringify({
        service,
        windowEnd: new Date(end).toISOString(),
        good: result.good,
        dataComplete: result.complete,
        failedCheckers: result.failed,
        observedCheckers: result.observed,
      }));
    }
  } catch (error) {
    failedServices.push(service);
    console.error(JSON.stringify({
      service,
      event: "service_collection_failed",
      error: error instanceof Error ? error.message : String(error),
    }));
  }
}

if (failedServices.length > 0) {
  throw new Error(`SLO collection failed for: ${failedServices.join(", ")}`);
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

async function latestWrittenWindow(service, token, now) {
  const filter = `metric.type = "${goodMetricType}" AND metric.label.service = "${service}"`;
  const series = await listTimeSeries({
    projectId,
    filter,
    start: now - 31 * 24 * 60 * 60 * 1000,
    end: now,
    token,
  });
  let latest = null;

  for (const timeSeries of series) {
    for (const point of timeSeries.points ?? []) {
      const end = Date.parse(point.interval?.endTime ?? "");
      if (Number.isFinite(end) && (latest === null || end > latest)) latest = end;
    }
  }
  return latest;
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
