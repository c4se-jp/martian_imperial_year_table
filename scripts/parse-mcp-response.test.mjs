import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";

function check(kind, body) {
  return spawnSync(process.execPath, ["scripts/parse-mcp-response.mjs", kind], { input: body }).status;
}

test("JSON と CRLF の SSE を讀む", () => {
  const json = '{"id":1,"result":{"tools":[{"name":"test"}]}}';
  assert.equal(check("tools", json), 0);
  assert.equal(check("tools", `event: message\r\ndata: ${json}\r\n\r\n`), 0);
  assert.equal(check("tools", `data: {"jsonrpc":"2.0","method":"notifications/test"}\n\ndata: ${json}\n\n`), 0);
  assert.equal(check("initialize", '{"id":1,"result":{"protocolVersion":"2025-03-26"}}'), 0);
  assert.notEqual(check("tools", '{"id":1,"result":{"tools":[]}}'), 0);
  assert.notEqual(check("tools", '{"id":1,"error":{"message":"tools"}}'), 0);
});
