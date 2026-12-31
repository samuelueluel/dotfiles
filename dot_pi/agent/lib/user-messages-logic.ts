/**
 * After a compaction, blackhole's summary keeps only clipped fragments of what
 * Samuel typed (about 1 message in 10 survived whole across 207 compactions,
 * measured 2026-12-30), although all of them together rarely pass 4k tokens.
 * This rebuilds the list from the session file, so nothing degrades over
 * repeated compactions. Pure logic; the extension owns the Pi hook.
 */
export const MAX_MESSAGE_CHARS = 2400;
export const MAX_TOTAL_CHARS = 32000;
const TAIL_CHARS = 600;
const SKILL_BLOCK_RE = /<skill\s+name="([^"]+)"[^>]*>[\s\S]*?(?:<\/skill>|$)/g;

interface Entry {
	readonly type?: string;
	readonly id?: string;
	readonly firstKeptEntryId?: string;
	readonly message?: { readonly role?: string; readonly content?: unknown };
}

function messageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	return content
		.filter((part) => part?.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("\n");
}

/** Skill bodies become their name; long pastes keep their start and end, where the request usually is. */
export function clipUserMessage(raw: string): string {
	const text = raw.replace(SKILL_BLOCK_RE, (_all, name) => `[skill: ${name}]`).trim();
	if (text.length <= MAX_MESSAGE_CHARS) return text;
	const head = text.slice(0, MAX_MESSAGE_CHARS - TAIL_CHARS).trimEnd();
	const tail = text.slice(-TAIL_CHARS).trimStart();
	return `${head}\n[... ${text.length - head.length - tail.length} characters cut ...]\n${tail}`;
}

/** The latest compaction on this branch, and the user messages it removed, oldest first. */
export function removedUserMessages(branch: readonly Entry[]): { compactionId: string; messages: string[] } | undefined {
	let cut = branch.length - 1;
	while (cut >= 0 && branch[cut].type !== "compaction") cut -= 1;
	const compaction = branch[cut];
	if (!compaction?.id) return undefined;
	const kept = branch.findIndex((entry) => entry.id === compaction.firstKeptEntryId);
	const end = kept >= 0 && kept < cut ? kept : cut;
	const messages = branch
		.slice(0, end)
		.filter((entry) => entry.type === "message" && entry.message?.role === "user")
		.map((entry) => clipUserMessage(messageText(entry.message?.content)))
		.filter((text) => text.length > 0);
	return { compactionId: compaction.id, messages };
}

/** Over budget, the first message (the original request) and the newest ones stay. */
export function renderUserMessages(messages: readonly string[]): string {
	if (messages.length === 0) return "";
	let used = messages[0].length;
	let start = messages.length;
	while (start > 1 && used + messages[start - 1].length <= MAX_TOTAL_CHARS) {
		start -= 1;
		used += messages[start].length;
	}
	const block = (text: string, index: number): string => `<user_message n="${index + 1}">\n${text}\n</user_message>`;
	const parts = [block(messages[0], 0)];
	if (start > 1) parts.push(`(${start - 1} older messages left out; use \`recall\`)`);
	for (let i = start; i < messages.length; i += 1) parts.push(block(messages[i], i));
	return (
		"[User Messages Before Compaction]\n" +
		"The user's own words, oldest first, copied from the session file. Where they differ from the summary above, " +
		"trust these. Later messages override earlier ones. Requests here may already be done: check the summary and the working state.\n\n" +
		parts.join("\n")
	);
}
