import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { checkApi } from "./check-api-synthetic.mjs";

const expected = "1428-17-28T07:04:27+00:00";
const rest = { imperialDateTimeFormatted: expected };
const graphql = { data: { fromGregorian: { imperial: { formatted: expected } } } };
const mcp = { jsonrpc: "2.0", id: 1, result: {
  structuredContent: { response: { imperialDateTimeFormatted: expected } },
} };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
const requests = (overrides = {}) => async (url, options) => {
  assert.equal(options.method, "POST");
  assert.ok(options.signal);
  assert.equal(options.redirect, "error");
  const path = url.pathname;
  const body = JSON.parse(options.body);
  if (path === "/api/imperial-datetime/from-gregorian") {
    assert.deepEqual(body, { gregorianDateTime: "2026-01-01T00:00:00+09:00", imperialTimezone: "+00:00" });
  }
  if (path === "/graphql") assert.equal(body.variables.date, "2026-01-01T00:00:00+09:00");
  if (path === "/mcp") assert.equal(body.params.name, "convert_gregorian_to_imperial_datetime");
  if (overrides[path]) return overrides[path]();
  if (path === "/api/imperial-datetime/from-gregorian") return json(rest);
  if (path === "/graphql") return json(graphql);
  if (path === "/mcp") return new Response(`event: message\r\ndata: ${JSON.stringify(mcp)}\r\n\r\n`);
  throw new Error(`不明な path: ${path}`);
};

test("REST・GraphQL・MCP の既知の變換を檢證する", async () => {
  assert.deepEqual(await checkApi("https://example.com", requests()), [
    { name: "REST", ok: true }, { name: "GraphQL", ok: true }, { name: "MCP", ok: true },
  ]);
});

test("各 protocol の失敗を獨立に報告する", async () => {
  const result = await checkApi("https://example.com", requests({
    "/api/imperial-datetime/from-gregorian": () => json(rest, 503),
    "/graphql": () => json({ ...graphql, errors: [{ message: "error" }] }),
    "/mcp": () => json({ ...mcp, result: { isError: true } }),
  }));
  assert.deepEqual(result.map(({ name, ok }) => ({ name, ok })), [
    { name: "REST", ok: false }, { name: "GraphQL", ok: false }, { name: "MCP", ok: false },
  ]);
});

test("200 でも誤った値、無效な JSON や通信失敗を拒否する", async () => {
  const result = await checkApi("https://example.com", requests({
    "/api/imperial-datetime/from-gregorian": () => json({ imperialDateTimeFormatted: "wrong" }),
    "/graphql": () => new Response("not json"),
    "/mcp": () => { throw new Error("timeout"); },
  }));
  assert.ok(result.every((item) => !item.ok));
});

test("MCP の JSON 應答も受け付け、id が違ふ應答は拒否する", async () => {
  const valid = await checkApi("http://127.0.0.1:8080", requests({ "/mcp": () => json(mcp) }));
  assert.equal(valid[2].ok, true);
  const invalid = await checkApi("http://127.0.0.1:8080", requests({ "/mcp": () => json({ ...mcp, id: 2 }) }));
  assert.equal(invalid[2].ok, false);
});

test("origin 以外の URL を拒否する", async () => {
  for (const url of ["file:///tmp/test", "https://user:pass@example.com/", "https://example.com/foo", "https://example.com/?q=1"]) {
    await assert.rejects(checkApi(url, requests()));
  }
});

test("CLI は引數なしと不正な origin で終了狀態 2 を返す", () => {
  for (const args of [[], ["https://example.com/path"]]) {
    const result = spawnSync(process.execPath, ["scripts/check-api-synthetic.mjs", ...args]);
    assert.equal(result.status, 2);
  }
});
