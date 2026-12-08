import { readFileSync } from "node:fs";

const input = readFileSync(0, "utf8").replaceAll("\r\n", "\n");
const data = input.split("\n").filter((line) => line.startsWith("data:"))
  .map((line) => line.slice(5).replace(/^ /, ""));
const response = JSON.parse(data.length ? data.join("\n") : input);
if (response.id !== 1 || response.error) throw new Error("MCP の應答が不正です");
if (process.argv[2] === "initialize") {
  if (typeof response.result?.protocolVersion !== "string") throw new Error("MCP initialize が失敗しました");
} else if (process.argv[2] === "tools") {
  if (!Array.isArray(response.result?.tools) || response.result.tools.length === 0) {
    throw new Error("MCP tools/list が失敗しました");
  }
} else {
  throw new Error("檢査種別が不正です");
}
