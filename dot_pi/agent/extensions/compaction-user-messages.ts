import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { removedUserMessages, renderUserMessages } from "../lib/user-messages-logic.js";

/**
 * Adds the user's own messages to the compaction summary the model sees.
 * Works on the outgoing copy only: the session file and blackhole's stored
 * summary stay untouched. The text is fixed between compactions, so the
 * provider's prompt cache still matches.
 */
export default function compactionUserMessagesExtension(pi: ExtensionAPI): void {
	let cached: { compactionId: string; text: string } | undefined;

	pi.on("context", (event: any, ctx: any) => {
		const index = event.messages.findLastIndex((message: any) => message?.role === "compactionSummary");
		if (index < 0) return undefined;
		const removed = removedUserMessages(ctx.sessionManager.getBranch());
		if (!removed) return undefined;
		if (cached?.compactionId !== removed.compactionId) {
			cached = { compactionId: removed.compactionId, text: renderUserMessages(removed.messages) };
		}
		if (!cached.text) return undefined;
		const messages = event.messages.slice();
		messages[index] = { ...messages[index], summary: `${messages[index].summary}\n\n${cached.text}` };
		return { messages };
	});
}
