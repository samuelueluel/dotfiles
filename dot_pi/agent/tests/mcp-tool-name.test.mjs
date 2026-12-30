import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { createJiti } from "./helpers/pi-test-runtime.mjs";

const jiti = createJiti(`${process.env.HOME}/.pi/agent/npm`, {
  virtualModules: { "@earendil-works/pi-coding-agent": { getAgentDir: () => `${process.env.HOME}/.pi/agent` } },
});
const load = (path) => jiti.import(resolve(new URL(path, import.meta.url).pathname));
const names = await load("../lib/mcp-tool-name.ts");
const logic = await load("../lib/workflow-invariants-logic.ts");
const invariants = await load("../extensions/workflow-invariants.ts");
const handles = await load("../extensions/zotero-handles.ts");

function handlersOf(extension) {
  const handlers = new Map();
  extension.default({ on: (event, handler) => handlers.set(event, handler), registerCommand() {} });
  return handlers;
}

test("splits full MCP tool names and leaves proxies alone", () => {
  assert.deepEqual(names.parseQualifiedMcpTool("mcp__zotero__attach_file"), { server: "zotero", operation: "attach_file" });
  assert.deepEqual(names.parseQualifiedMcpTool("mcp__a__b__c"), { server: "a", operation: "b__c" });
  for (const name of ["mcp", "mcp__zotero", "mcp__zotero__", "mcp____x", "read", undefined]) {
    assert.equal(names.parseQualifiedMcpTool(name), undefined, String(name));
  }
  assert.equal(names.isMcpProxyTool("mcp"), true);
  assert.equal(names.isMcpProxyTool("mcp__zotero"), true);
  assert.equal(names.isMcpProxyTool("mcp__zotero__attach_file"), false);
});

test("parseMcpCall reads the operation from full names, never from the input", () => {
  assert.deepEqual(
    logic.parseMcpCall("mcp__zotero__zotero_add_item", { source: "/a.pdf", tool: "get_item", args: { source: "x" } }),
    { server: "zotero", operation: "add_item", args: { source: "/a.pdf", tool: "get_item", args: { source: "x" } } },
  );
});

test("the Zotero upload guard covers full MCP tool names", () => {
  const blocked = (name, input) => logic.checkZoteroCloudUpload(name, input).blocked;
  assert.equal(blocked("mcp__zotero__attach_file", { item_key: "ABCD2345", file_path: "/tmp/x.pdf" }), true);
  assert.equal(blocked("mcp__zotero__add_item", { source: "/tmp/x.pdf", source_type: "file" }), true);
  assert.equal(blocked("mcp__zotero__add_item", { source: "/tmp/x.pdf" }), true);
  assert.equal(blocked("mcp__zotero__add_item", { source: "10.1145/3708319" }), false);
});

test("a proxied audit counts once; codemode audits count each time", async () => {
  const handlers = handlersOf(invariants);
  handlers.get("session_start")({}, {});
  const claims = [{ claim_id: "c1", text: "Housing supply rose.", evidence: [{ route: "semantic", item_key: "ABCD2345", quote: "Supply rose." }] }];
  assert.deepEqual(logic.checkAuditClaimsPayload(claims), { ok: true });
  const call = async (event) => (await handlers.get("tool_call")(event, {}))?.block === true;
  const proxied = async (id) => [
    await call({ toolName: "mcp__zotero", toolCallId: id, input: { tool: "zotero_audit_claims", args: { claims } } }),
    await call({ toolName: "mcp__zotero__audit_claims", toolCallId: `${id}n`, parentToolCallId: id, input: { claims } }),
  ];
  assert.deepEqual(await proxied("o1"), [false, false]);
  assert.deepEqual(await proxied("o2"), [false, false]);
  assert.equal(await call({ toolName: "mcp__zotero__audit_claims", toolCallId: "s1", parentToolCallId: "script", input: { claims } }), true);
});

test("the Zotero handle footer appears on the model's own call only", async () => {
  const handler = handlersOf(handles).get("tool_result");
  const text = "**Chunk ID:** ABCD2345#12\n**Evidence ID:** ev_1";
  const run = async (event) => {
    const content = [{ type: "text", text }];
    const result = await handler({ isError: false, content, ...event });
    return JSON.stringify([content, result ?? null]).includes("ABCD2345 | ABCD2345#12 | ev_1");
  };
  assert.equal(await run({ toolName: "mcp__zotero", input: { tool: "zotero_semantic_search" } }), true);
  assert.equal(await run({ toolName: "mcp__zotero", input: { tool: "semantic_search" } }), true);
  assert.equal(await run({ toolName: "mcp__zotero__semantic_search", input: { query: "x" } }), true);
  assert.equal(await run({ toolName: "mcp__zotero__semantic_search", input: { query: "x" }, parentToolCallId: "o" }), false);
  assert.equal(await run({ toolName: "mcp__turbovault", input: { tool: "turbovault_semantic_search" } }), false);
});
