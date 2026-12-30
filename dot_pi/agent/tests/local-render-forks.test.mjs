// Local behavior that must survive updates of the pi-math, pi-agent-beautify
// and pi-compact-transcript forks. Each fork's LOCAL-PATCH.diff lists its changes.
import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { createJiti, piCorePath, piPackageRoot } from "./helpers/pi-test-runtime.mjs";

const hostModule = (name) => resolve(piPackageRoot, `node_modules/@earendil-works/${name}/dist/index.js`);
const jiti = createJiti(import.meta.url, {
  alias: {
    "@earendil-works/pi-coding-agent": piCorePath,
    "@earendil-works/pi-ai": hostModule("pi-ai"),
    "@earendil-works/pi-tui": hostModule("pi-tui"),
  },
});
const load = (path) => jiti.import(new URL(`../local-packages/${path}`, import.meta.url).pathname);
const core = await jiti.import(piCorePath);
const tui = await jiti.import(hostModule("pi-tui"));
core.initTheme("dark");
const plain = (line) => line.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;:]*m/g, "");

function fakePi() {
  const handlers = new Map();
  const pi = new Proxy(
    { on: (name, handler) => handlers.set(name, [...(handlers.get(name) ?? []), handler]) },
    { get: (target, key) => target[key] ?? (() => undefined) },
  );
  return { pi, emit: async (name, event, ctx) => { for (const h of handlers.get(name) ?? []) await h(event, ctx); } };
}

test("pi-math draws display math and leaves inline math to Pi, also on Kitty terminals", async () => {
  const { installMarkdownMathPatch } = await load("pi-math/src/markdown-patch.ts");
  const original = tui.Markdown.prototype.render;
  const rendered = [];
  tui.setCapabilities({ ...tui.getCapabilities(), images: "kitty" });
  installMarkdownMathPatch({ render: (latex) => { rendered.push(latex.trim()); return undefined; } });
  try {
    const source = "Let $x_i$ be small.\n\n$$\ny = \\beta x\n$$\n";
    const markdown = new tui.Markdown(source, 0, 0, core.getMarkdownTheme());
    markdown.render(60);
    assert.deepEqual(rendered, ["y = \\beta x"]);
    assert.equal(markdown.text, source);
  } finally {
    tui.Markdown.prototype.render = original;
    tui.resetCapabilitiesCache();
  }
});

test("beautify numbers headings below H1 and leaves pi-math blocks unpanelled", async () => {
  const { pi, emit } = fakePi();
  const { default: beautify } = await load("pi-agent-beautify/src/index.ts");
  beautify(pi);
  const render = (text) => new tui.Markdown(text, 0, 0, core.getMarkdownTheme()).render(60).map(plain);
  const lines = render("# Title\n\n## One\n\n### Deep\n\n## 7. Two\n").filter((line) => line.trim());
  assert.match(lines[0], /Title/);
  assert.doesNotMatch(lines[0], /\d/);
  assert.match(lines.find((line) => line.includes("One")), /1\W/);
  assert.match(lines.find((line) => line.includes("Deep")), /1\.1/);
  const two = lines.find((line) => line.includes("Two"));
  assert.match(two, /2\W/);
  assert.doesNotMatch(two, /7/);
  assert.ok(render("```pi-math-4f9c\nMARK\n```\n").some((line) => line.startsWith("MARK")));
  void emit;
});

const branch = [];
const ctx = {
  mode: "tui",
  hasUI: false,
  isProjectTrusted: () => false,
  cwd: process.cwd(),
  sessionManager: { getBranch: () => branch, getEntries: () => branch },
  ui: new Proxy(
    { theme: new Proxy({}, { get: (_t, key) => (key === "fg" || key === "bg" ? (_c, text) => text : (text) => text) }) },
    { get: (target, key) => target[key] ?? (() => undefined) },
  ),
};
const ok = (text) => ({ content: [{ type: "text", text }], isError: false });

async function transcript() {
  const { pi, emit } = fakePi();
  const { default: extension } = await load("pi-compact-transcript/extensions/compact-transcript.ts");
  extension(pi);
  await emit("session_start", { reason: "reload" }, ctx);
  await emit("agent_start", {}, ctx);
  const row = (name, id, args) =>
    new core.ToolExecutionComponent(name, id, args, {}, undefined, { requestRender() {} }, process.cwd());
  const run = async (name, id, args, extra = {}) => {
    const component = extra.parentToolCallId ? undefined : row(name, id, args);
    await emit("tool_execution_start", { toolCallId: id, toolName: name, args, ...extra }, ctx);
    const result = extra.isError ? { ...ok("boom"), isError: true } : ok("done");
    await emit("tool_execution_end", { toolCallId: id, toolName: name, result, isError: !!extra.isError, ...extra }, ctx);
    component?.updateResult(result);
    return component;
  };
  return { emit, run };
}

test("transcript keeps one blank row above the first tool and returns stable rows", async () => {
  const { run } = await transcript();
  const first = await run("read", "a", { path: "/tmp/a" });
  const second = await run("bash", "b", { command: "ls" });
  const lines = first.render(80);
  assert.equal(lines[0], "");
  assert.match(plain(lines[1]), /read/);
  assert.equal(first.render(80), lines, "unchanged rows must be the same array");
  assert.notEqual(second.render(80)[0], "");
});

test("a click opens a tool from its own row, also below the blank row", async () => {
  const { run } = await transcript();
  const first = await run("read", "a", { path: "/tmp/a" });
  const second = await run("bash", "b", { command: "ls" });
  for (const component of [first, second]) component.render(80);
  const click = (y) => ({ type: "click", button: "left", x: 2, y });
  assert.equal(first.handleMouse(click(0)), undefined);
  assert.deepEqual(first.handleMouse(click(1)), { handled: true });
  assert.deepEqual(second.handleMouse(click(0)), { handled: true });
});

test("nested calls behind an MCP proxy do not split a burst", async () => {
  const { run } = await transcript();
  const rows = [];
  for (const id of ["m1", "m2", "m3"]) {
    rows.push(await run("mcp", id, { tool: "search" }));
    await run("mcp__vault__search", `${id}/1`, {}, { parentToolCallId: id });
  }
  assert.deepEqual(rows.slice(0, 2).map((row) => row.render(80).length), [0, 0]);
  assert.match(plain(rows[2].render(80).join("\n")), /3× /);
  assert.equal(rows[2].render(80)[0], "");
});

test("a failed call ends its burst and the row before it returns", async () => {
  const { run } = await transcript();
  const rows = [await run("read", "a", { path: "/1" }), await run("read", "b", { path: "/2" })];
  rows.push(await run("read", "c", { path: "/3" }, { isError: true }));
  rows.push(await run("read", "d", { path: "/4" }));
  const text = rows.map((row) => row.render(80).map(plain).filter(Boolean).join(""));
  assert.equal(text[0], "");
  assert.match(text[1], /2× /);
  assert.match(text[2], /\/3/);
  assert.match(text[3], /\/4/);
  assert.equal(rows[1].render(80)[0], "", "the blank row moves to the first visible tool");
});
