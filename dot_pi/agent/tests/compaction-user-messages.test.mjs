import assert from "node:assert/strict";
import * as fs from "node:fs";
import test from "node:test";
import { createJiti } from "./helpers/pi-test-runtime.mjs";

const agent = `${process.env.HOME}/.pi/agent`;
const jiti = createJiti(`${agent}/npm`);
const logic = await jiti.import(`${agent}/lib/user-messages-logic.ts`);
const extension = await jiti.import(`${agent}/extensions/compaction-user-messages.ts`);

const user = (id, text) => ({ type: "message", id, message: { role: "user", content: [{ type: "text", text }] } });
const assistant = (id) => ({ type: "message", id, message: { role: "assistant", content: [{ type: "text", text: "reply" }] } });
const compaction = (id, firstKeptEntryId) => ({ type: "compaction", id, firstKeptEntryId, summary: "S" });

function run(branch, messages) {
	let handler;
	extension.default({ on: (name, fn) => { if (name === "context") handler = fn; } });
	return handler({ messages }, { sessionManager: { getBranch: () => branch } });
}
const summaryMessage = { role: "compactionSummary", summary: "S", tokensBefore: 1, timestamp: 1 };

test("messages before the cut are added whole; kept ones are not repeated", () => {
	const branch = [user("a", "never touch\ndata/raw"), assistant("b"), user("c", "yes"), user("d", "kept"), compaction("k", "d"), user("e", "after")];
	const input = [summaryMessage, { role: "user", content: "kept" }];
	const { messages } = run(branch, input);
	assert.match(messages[0].summary, /^S\n\n\[User Messages Before Compaction\]/);
	assert.match(messages[0].summary, /<user_message n="1">\nnever touch\ndata\/raw\n<\/user_message>\n<user_message n="2">\nyes\n/);
	assert.doesNotMatch(messages[0].summary, /kept|after/);
	assert.equal(messages[1], input[1]);
	assert.equal(summaryMessage.summary, "S", "input is not modified");
});

test("a second compaction still lists messages from before the first", () => {
	const branch = [user("a", "first rule"), assistant("b"), compaction("k1", "b"), user("c", "second rule"), assistant("d"), compaction("k2", "d")];
	const { compactionId, messages } = logic.removedUserMessages(branch);
	assert.equal(compactionId, "k2");
	assert.deepEqual(messages, ["first rule", "second rule"]);
});

test("nothing happens without a compaction or without removed user messages", () => {
	assert.equal(run([user("a", "hi")], [{ role: "user", content: "hi" }]), undefined);
	assert.equal(run([assistant("b"), compaction("k", "b")], [summaryMessage]), undefined);
});

test("a cut that keeps nothing (own id) removes every earlier message", () => {
	assert.deepEqual(logic.removedUserMessages([user("a", "x"), compaction("k", "k")]).messages, ["x"]);
});

test("skill bodies collapse and long pastes keep both ends", () => {
	assert.equal(logic.clipUserMessage('<skill name="obsidian" location="x">\nlong body\n</skill>\n\nfix the note'), "[skill: obsidian]\n\nfix the note");
	const clipped = logic.clipUserMessage(`START ${"x".repeat(100000)} please summarize END`);
	assert.ok(clipped.length < logic.MAX_MESSAGE_CHARS + 60);
	assert.match(clipped, /^START/);
	assert.match(clipped, /characters cut[\s\S]*please summarize END$/);
});

test("over budget, the first and the newest messages stay", () => {
	const text = logic.renderUserMessages(["original request", ...Array.from({ length: 50 }, (_v, i) => `m${i} ${"y".repeat(2000)}`)]);
	assert.ok(text.length < logic.MAX_TOTAL_CHARS + 4000);
	assert.match(text, /original request/);
	assert.match(text, /older messages left out/);
	assert.match(text, /m49 /);
	assert.doesNotMatch(text, /m0 /);
});

test("the extension is loaded by settings.json", () => {
	const settings = JSON.parse(fs.readFileSync(`${agent}/settings.json`, "utf8"));
	assert.ok(settings.extensions.includes("extensions/compaction-user-messages.ts"));
});
