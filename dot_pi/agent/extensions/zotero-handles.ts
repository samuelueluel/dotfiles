// zotero-handles.ts — append a compact retrieval-handle footer to Zotero semantic
// search results so evidence_ids survive the agent's own output trimming.
//
// Covers zotero_semantic_search calls made through the MCP proxies
// (mcp__zotero, mcp) or directly as mcp__zotero__zotero_semantic_search after
// tool_search loads it. Nested calls are skipped: the adapter repeats each
// proxied call as a nested one, and codemode scripts would swallow the footer.

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { parentCallId } from "../lib/mcp-tool-name.ts";
import { parseMcpCall } from "../lib/workflow-invariants-logic.ts";

const TARGET = "semantic_search";

interface Hit {
  item: string;
  chunk: string;
  evidence: string;
}

function extractText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === "string") parts.push(block);
    else if (block && typeof block === "object" && typeof (block as any).text === "string") {
      parts.push((block as any).text);
    }
  }
  return parts.join("\n");
}

function parseHits(text: string): Hit[] {
  const chunks = [...text.matchAll(/\*\*Chunk ID:\*\*\s*([A-Z0-9]+#\d+)/g)].map(m => m[1]);
  const evidences = [...text.matchAll(/\*\*Evidence ID:\*\*\s*(\S+)/g)].map(m => m[1]);
  if (chunks.length === 0 || chunks.length !== evidences.length) return [];
  return chunks.map((chunk, i) => ({
    item: chunk.split("#")[0],
    chunk,
    evidence: evidences[i],
  }));
}

export default function (pi: ExtensionAPI) {
  pi.on("tool_result", async event => {
    if (event.isError) return;
    if (parentCallId(event) !== undefined) return;

    const { server, operation } = parseMcpCall(event.toolName, event.input);
    if (server !== "zotero" || operation !== TARGET) return;

    const text = extractText(event.content);
    if (!text.includes("Evidence ID:")) return;

    const hits = parseHits(text);
    if (hits.length === 0) return;

    const lines = hits.map(h => `- ${h.item} | ${h.chunk} | ${h.evidence}`);
    lines.push(
      "",
      "Expand any hit with zotero_read_passage(evidence_id=...). Never re-search to see the same passage; if a handle is lost from notes, recover it with one scoped exact-item search."
    );

    const footer = {
      type: "text" as const,
      text: "\n### Retrieval handles\n" + lines.join("\n"),
    };

    const base = Array.isArray(event.content) ? event.content : [];
    return { content: [...base, footer] };
  });
}
