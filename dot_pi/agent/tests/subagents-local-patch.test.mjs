import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createJiti, piCorePath, piPackageRoot } from "./helpers/pi-test-runtime.mjs";

// The local changes listed in local-packages/pi-subagents/LOCAL-PATCH.diff.
const hostModule = (name) => join(piPackageRoot, "node_modules/@earendil-works", name, "dist/index.js");
const jiti = createJiti(`${process.env.HOME}/.pi/agent/npm`, {
  alias: {
    "@earendil-works/pi-coding-agent": piCorePath,
    "@earendil-works/pi-ai": hostModule("pi-ai"),
    "@earendil-works/pi-tui": hostModule("pi-tui"),
  },
});
const load = (path) =>
  jiti.import(resolve(new URL(`../local-packages/pi-subagents/src/${path}`, import.meta.url).pathname));
const { loadSettings } = await load("settings.ts");
const { resolveExpandedAgentId } = await load("index.ts");

test("PI_SUBAGENTS_MAX_CONCURRENT bounds background and blocking agents", () => {
  const previous = process.env.PI_SUBAGENTS_MAX_CONCURRENT;
  const cwd = mkdtempSync(join(tmpdir(), "pi-subagents-"));
  try {
    process.env.PI_SUBAGENTS_MAX_CONCURRENT = "4";
    assert.equal(loadSettings(cwd).maxConcurrent, 4);
    assert.equal(loadSettings(cwd).maxConcurrentForeground, 4);
    for (const invalid of ["", "0", "-1", "x"]) {
      process.env.PI_SUBAGENTS_MAX_CONCURRENT = invalid;
      assert.equal(loadSettings(cwd).maxConcurrentForeground, undefined, invalid);
    }
  } finally {
    if (previous === undefined) delete process.env.PI_SUBAGENTS_MAX_CONCURRENT;
    else process.env.PI_SUBAGENTS_MAX_CONCURRENT = previous;
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("an agent ID expanded into a full UUID still finds its one agent", () => {
  const uuid = "0b9d2f64-3a1c-4e55-9f00-112233445566";
  const record = { id: uuid.slice(0, 17) };
  const other = { id: "11111111-2222-333" };
  assert.equal(resolveExpandedAgentId(uuid, [other, record]), record);
  assert.equal(resolveExpandedAgentId(uuid, [record, { ...record }]), undefined);
  assert.equal(resolveExpandedAgentId(record.id, [record]), undefined);
  assert.equal(resolveExpandedAgentId("0b9d2f64", [record]), undefined);
});
