/**
 * Names pi-mcp-adapter (6.0+) and Pi's built-in MCP give individual MCP tools:
 * `mcp__<server>__<tool>`. The per-server proxy is `mcp__<server>` and the
 * generic gateway is `mcp`; both take `{ tool, args }`.
 *
 * Since adapter 6.0 every proxied call runs as a second, nested tool call under
 * the full name, so `tool_call` and `tool_result` handlers see it twice. The
 * nested event carries the outer call's ID as `parentToolCallId`.
 */
export type QualifiedMcpTool = { server: string; operation: string };

/** Split `mcp__<server>__<tool>`; undefined for proxies and other tools. */
export function parseQualifiedMcpTool(toolName: unknown): QualifiedMcpTool | undefined {
  if (typeof toolName !== "string" || !toolName.startsWith("mcp__")) return undefined;
  const rest = toolName.slice("mcp__".length);
  const split = rest.indexOf("__");
  if (split <= 0 || split + 2 >= rest.length) return undefined;
  return { server: rest.slice(0, split), operation: rest.slice(split + 2) };
}

/** True for the generic gateway and the per-server proxies. */
export function isMcpProxyTool(toolName: unknown): boolean {
  if (toolName === "mcp") return true;
  return typeof toolName === "string" && toolName.startsWith("mcp__") && !parseQualifiedMcpTool(toolName);
}

/** The ID of the call that made this one, or undefined for the model's own calls. */
export function parentCallId(event: unknown): string | undefined {
  const parent = (event as { parentToolCallId?: unknown } | undefined)?.parentToolCallId;
  return typeof parent === "string" && parent ? parent : undefined;
}
