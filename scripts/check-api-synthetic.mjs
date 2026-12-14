import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// 舊 Canary と同じ固定入力で、現在時刻やタイムゾーンに依存せず比較する。
const gregorian = "2026-01-01T00:00:00+09:00";
const expected = "1428-17-28T07:04:27+00:00";
const conversion = { gregorianDateTime: gregorian, imperialTimezone: "+00:00" };

function parseMcp(text) {
  const events = text.replaceAll("\r\n", "\n").split(/\n\n+/)
    .map((event) => event.split("\n").filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, "")).join("\n"))
    .filter(Boolean);
  const candidates = events.length ? events : [text];
  const response = candidates.map((candidate) => {
    try {
      return JSON.parse(candidate);
    } catch {
      return undefined;
    }
  }).find((message) => message?.id === 1);
  if (response?.jsonrpc !== "2.0" || response.error || !response.result || response.result.isError) {
    throw new Error("MCP の JSON-RPC 應答が不正です");
  }
  return response.result.structuredContent?.response?.imperialDateTimeFormatted;
}

export async function checkApi(baseUrl, fetcher = fetch) {
  const base = new URL(baseUrl);
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password ||
      base.pathname !== "/" || base.search || base.hash) {
    throw new Error("接續先は path・認證情報のない HTTP(S) origin で指定してください");
  }

  const checks = [
    {
      name: "REST",
      path: "/api/imperial-datetime/from-gregorian",
      body: conversion,
      extract: (text) => JSON.parse(text)?.imperialDateTimeFormatted,
    },
    {
      name: "GraphQL",
      path: "/graphql",
      body: {
        query: 'query Convert($date: GregorianDateTimeString!) { fromGregorian(datetime: $date) { imperial(timezone: "+00:00") { formatted } } }',
        variables: { date: gregorian },
      },
      extract: (text) => {
        const result = JSON.parse(text);
        if (result?.errors?.length) throw new Error("GraphQL errors を受信しました");
        return result?.data?.fromGregorian?.imperial?.formatted;
      },
    },
    {
      name: "MCP",
      path: "/mcp",
      body: { jsonrpc: "2.0", id: 1, method: "tools/call", params: {
        name: "convert_gregorian_to_imperial_datetime", arguments: conversion,
      } },
      extract: parseMcp,
    },
  ];

  return Promise.all(checks.map(async ({ name, path, body, extract }) => {
    try {
      const response = await fetcher(new URL(path, base), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
        redirect: "error",
      });
      if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
      if (extract(await response.text()) !== expected) throw new Error("變換結果が期待値と異なります");
      return { name, ok: true };
    } catch (error) {
      return { name, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error("使ひ方: node scripts/check-api-synthetic.mjs https://example.com");
    process.exitCode = 2;
  } else {
    try {
      const results = await checkApi(process.argv[2]);
      for (const result of results) console.log(`${result.name}: ${result.ok ? "OK" : result.error}`);
      if (results.some((result) => !result.ok)) process.exitCode = 1;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 2;
    }
  }
}
