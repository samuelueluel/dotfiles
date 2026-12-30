import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { SESSION_RUNTIME_OWNED } from "../lib/session-runtime.js";
import { documentRootAccess, routeFor } from "../lib/document-analysis-bridge-logic.ts";
import { DOCUMENT_ANALYSIS_TOOL_NAMES } from "../lib/document-analysis-bridge-policy.ts";
import { isSafeBashCommand } from "../lib/bash-policy.ts";
import { registerPlanModeGate } from "../lib/permission-mode-gate.ts";
import { getPlanIntake } from "../lib/plan-workflow-state.ts";
import { isMcpProxyTool, parentCallId, parseQualifiedMcpTool } from "../lib/mcp-tool-name.ts";

/**
 * Compatibility layer for the old modes.ts extension.
 *
 * pi-permission-system owns tool/path/MCP/skill permissions. This extension
 * keeps the four process-local modes Samuel uses: manual, plan, autoask, and auto.
 * Manual mode also retains the old conservative Bash guard because
 * pi-permission-system's bash rules are wildcard-based and cannot safely
 * express the old structured read-only parser.
 */

export type Mode = "manual" | "plan" | "autoask" | "auto";

export const AUTO_MODE_GUIDANCE = [
  "AUTO mode overrides general or bundled skill instructions that require `ask_user`.",
  "AUTO mode is non-interactive: do not call `ask_user` or ask the user a question in chat.",
  "When a choice is needed, make the safest reversible assumption, state it briefly, and continue.",
  "If no safe continuation exists, stop and report the specific blocker instead of waiting for user input.",
].join("\n");

export const AUTO_MODE_BLOCK_REASON = [
  "AUTO mode is non-interactive.",
  "Do not retry `ask_user` or ask conversationally.",
  "Make the safest reversible assumption and continue.",
  "If no safe continuation exists, stop and report the blocker.",
].join(" ");

export const PLAN_MODE_GUIDANCE = [
  "PLAN mode is read-only: gather context and design the plan, do not carry it out.",
  "File mutation, configuration changes, and every other state-changing operation stay unavailable until Samuel leaves plan mode.",
  "Describe the intended changes, the files and commands involved, and the trade-offs instead of performing them.",
  "Use `ask_user` when the plan depends on a decision that cannot be inferred safely.",
  "To execute the plan, Samuel switches with /manual, /autoask, or /auto. Never switch permission modes yourself.",
].join("\n");

export const PLAN_MODE_BLOCK_REASON = (toolName: string): string =>
  `PLAN mode is read-only: '${toolName}' is blocked. Ask Samuel to switch to /manual, /autoask, or /auto before making changes.`;

const ASK_USER_TOOL_NAME = "ask_user";
const AGENT_TOOL_NAME = "Agent";

export const PERMISSION_MODE_STATE_KEY = Symbol.for("samuel.pi.permission-mode.state");

type ProcessModeState = {
  initialized: boolean;
  mode?: Mode;
};

function getProcessModeState(): ProcessModeState {
  const globalScope = globalThis as typeof globalThis & Record<PropertyKey, unknown>;
  const existing = globalScope[PERMISSION_MODE_STATE_KEY];
  if (existing && typeof existing === "object") return existing as ProcessModeState;

  const state: ProcessModeState = { initialized: false };
  Object.defineProperty(globalScope, PERMISSION_MODE_STATE_KEY, {
    configurable: true,
    enumerable: false,
    value: state,
    writable: true,
  });
  return state;
}

function isAutomaticMode(mode: Mode): boolean {
  // Plan mode is intentionally not automatic: it keeps YOLO off so a read-only
  // gap in the allowlist below can never be auto-approved into a mutation.
  return mode === "autoask" || mode === "auto";
}

type PermissionSystemRuntime = {
  getYoloMode?: () => boolean;
  setYoloMode?: (
    enabled: boolean,
    options?: { persist?: boolean; source?: string },
  ) => { error?: string; yoloMode?: boolean };
};

const CPTR_HEADLESS = process.env.PI_CPTR_HEADLESS === "1";
const SCOPED_FILESYSTEM_PREFIX = "openwebui_filesystem_";
const HEADLESS_ALLOWED_TOOLS = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "working_state_path",
  "web_search",
  "fetch_content",
  "get_search_content",
  "source_check",
  "preview_export",
  "answer",
  "todo",
  "signal_loop_success",
  "advisor",
  // Fixed document-analysis bridge tools. The bridge separately requires a known
  // route; these exact names do not grant arbitrary shell commands or unknown
  // extension tools in CPTR headless mode.
  ...DOCUMENT_ANALYSIS_TOOL_NAMES,
]);

// Namespace proxies expose the underlying MCP name as input.tool, while the
// generic proxy and direct-tool surfaces often use a server-prefixed name.
// Keep both forms so the old read-only MCP allowlist remains useful without
// granting a blanket allow to mcp__<server>.
const READ_ONLY_MCP_OPERATIONS = new Set([
  // TurboVault
  "turbovault:get_vault_context",
  "turbovault:read_note",
  "turbovault:get_backlinks",
  "turbovault:get_forward_links",
  "turbovault:get_related_notes",
  "turbovault:get_hub_notes",
  "turbovault:quick_health_check",
  "turbovault:get_broken_links",
  "turbovault:search",
  "turbovault:advanced_search",
  "turbovault:search_by_frontmatter",
  "turbovault:inspect_frontmatter",
  "turbovault:query_frontmatter_sql",
  "turbovault:list_templates",
  "turbovault:get_notes_info",
  "turbovault:suggest_links",
  "turbovault:semantic_search",
  "turbovault:read_passage",
  "turbovault:embedding_index_status",
  // Zotero
  "zotero:get_annotations",
  "zotero:get_notes",
  "zotero:get_page_layout",
  "zotero:get_item_metadata",
  "zotero:get_item_fulltext",
  "zotero:get_attachment_path",
  "zotero:get_attachment_paths",
  "zotero:get_collections",
  "zotero:list_collections",
  "zotero:get_collection_items",
  "zotero:list_collection_items",
  "zotero:get_item_children",
  "zotero:list_item_children",
  "zotero:get_tags",
  "zotero:list_tags",
  "zotero:list_libraries",
  "zotero:get_recent",
  "zotero:list_recent_items",
  "zotero:get_collection_hubs",
  "zotero:get_paper_lineage",
  "zotero:find_connected_papers",
  "zotero:audit_references",
  "zotero:get_reference_index_status",
  "zotero:search_bibliography_entries",
  "zotero:search_references",
  "zotero:read_pdf_pages",
  "zotero:read_passage",
  "zotero:find_in_item",
  "zotero:search_items",
  "zotero:resolve_exact_source",
  "zotero:search_by_tag",
  "zotero:search_items_by_tag",
  "zotero:search_by_citation_key",
  "zotero:find_item_by_citation_key",
  "zotero:advanced_search",
  "zotero:search_items_advanced",
  "zotero:semantic_search",
  "zotero:get_search_database_status",
  "zotero:compile_annotation_digest",
  "zotero:synthesize_annotations",
  "zotero:export_bibliography",
  "zotero:search_collections",
  "zotero:get_pdf_outline",
  "zotero:detect_pdf_regions",
  "zotero:find_in_pdf",
  "zotero:render_pdf_page",
  "zotero:collect_result_evidence",
  "zotero:audit_claims",
  "zotero:validate_comparison_manifest",
  "zotero:validate_evidence_bundle",
  "zotero:get_semantic_index_status",
  "zotero:get_citation_neighbors",
  "zotero:rank_works_by_inbound_citations",
  "zotero:find_bibliographically_coupled_papers",
]);

const READ_ONLY_MCP_BASELINE_NAMES = new Set([
  "mcp_status",
  "mcp_list",
  "mcp_search",
  "mcp_describe",
  "mcp_connect",
]);

const READ_ONLY_MCP_PREFIXED_NAMES = new Set([
  "turbovault_get_vault_context",
  "turbovault_read_note",
  "turbovault_get_backlinks",
  "turbovault_get_forward_links",
  "turbovault_get_related_notes",
  "turbovault_get_hub_notes",
  "turbovault_quick_health_check",
  "turbovault_get_broken_links",
  "turbovault_search",
  "turbovault_advanced_search",
  "turbovault_search_by_frontmatter",
  "turbovault_inspect_frontmatter",
  "turbovault_query_frontmatter_sql",
  "turbovault_list_templates",
  "turbovault_get_notes_info",
  "turbovault_suggest_links",
  "turbovault_semantic_search",
  "zotero_zotero_get_annotations",
  "zotero_zotero_get_notes",
  "zotero_zotero_get_item_metadata",
  "zotero_zotero_get_item_fulltext",
  "zotero_zotero_get_attachment_path",
  "zotero_zotero_get_attachment_paths",
  "zotero_zotero_list_collections",
  "zotero_zotero_get_collections",
  "zotero_zotero_list_collection_items",
  "zotero_zotero_get_collection_items",
  "zotero_zotero_list_item_children",
  "zotero_zotero_get_item_children",
  "zotero_zotero_list_tags",
  "zotero_zotero_get_tags",
  "zotero_zotero_list_libraries",
  "zotero_zotero_get_recent",
  "zotero_zotero_list_recent_items",
  "zotero_zotero_read_pdf_pages",
  "zotero_zotero_search_items",
  "zotero_zotero_resolve_exact_source",
  "zotero_zotero_search_by_tag",
  "zotero_zotero_search_by_citation_key",
  "zotero_zotero_search_items_advanced",
  "zotero_zotero_advanced_search",
  "zotero_zotero_semantic_search",
  "zotero_zotero_get_search_database_status",
  "zotero_zotero_synthesize_annotations",
  "zotero_zotero_export_bibliography",
  "zotero_zotero_search_collections",
  "zotero_zotero_get_pdf_outline",
  "zotero_read_zotero_collections",
]);

function permissionRuntime(): PermissionSystemRuntime | undefined {
  return (globalThis as typeof globalThis & {
    __piPermissionSystem?: PermissionSystemRuntime;
  }).__piPermissionSystem;
}

function requestedStartupMode(): Mode | undefined {
  const requested = process.env.PI_DEFAULT_MODE?.trim().toLowerCase();
  if (requested === "auto" || requested === "autoask" || requested === "manual" || requested === "plan") return requested;
  if (process.argv.includes("-a") || process.argv.includes("--approve")) return "auto";
  return undefined;
}

function getMcpToolName(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const record = input as Record<string, unknown>;
  for (const key of ["tool", "name", "subcommand", "command"]) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/** The forwarded operation: from the name for individual tools, else from the input. */
function getMcpOperation(toolName: string, input: unknown): string {
  const qualified = parseQualifiedMcpTool(toolName);
  if (qualified) return qualified.operation;
  return isMcpProxyTool(toolName) ? getMcpToolName(input) : toolName;
}

/** Operation without its server prefixes, for comparing a call with its nested copy. */
function bareMcpOperation(operation: string): string {
  return operation.replace(/-/g, "_").replace(/^(?:turbovault_|zotero_)+/, "");
}

function getMcpServerName(toolName: string, input: unknown): string {
  const qualified = parseQualifiedMcpTool(toolName);
  if (qualified) return qualified.server;
  if (toolName === "mcp__turbovault" || toolName.startsWith("turbovault_")) return "turbovault";
  if (toolName === "mcp__zotero" || toolName.startsWith("zotero_")) return "zotero";
  if (input && typeof input === "object") {
    const server = (input as Record<string, unknown>).server;
    if (typeof server === "string" && server.trim()) return server.trim();
  }
  return "";
}

function getMcpArguments(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object") return {};
  const record = input as Record<string, unknown>;
  const nested = record.args ?? record.arguments;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  if (typeof nested === "string") {
    try {
      const parsed: unknown = JSON.parse(nested);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall back to the outer input for malformed/legacy proxy arguments.
    }
  }
  return record;
}

function isReadOnlyMcpOperation(
  operation: string,
  server: string,
  input: unknown,
  args: Record<string, unknown> = getMcpArguments(input),
): boolean {
  const normalized = operation.replace(/-/g, "_");
  if (!normalized) return false;

  if (READ_ONLY_MCP_BASELINE_NAMES.has(normalized) || READ_ONLY_MCP_PREFIXED_NAMES.has(normalized)) return true;

  // Direct tools and older generic-proxy callers may include one or two
  // server prefixes in the operation name. Infer a server only from the two
  // configured read-only MCP namespaces, never from an arbitrary operation.
  const candidateServers = server
    ? [server]
    : normalized.startsWith("turbovault_")
      ? ["turbovault"]
      : normalized.startsWith("zotero_")
        ? ["zotero"]
        : [];
  for (const candidateServer of candidateServers) {
    if (READ_ONLY_MCP_OPERATIONS.has(`${candidateServer}:${normalized}`)) return true;
    if (!normalized.startsWith(`${candidateServer}_`)) continue;

    const withoutPrefix = normalized.slice(candidateServer.length + 1);
    if (READ_ONLY_MCP_OPERATIONS.has(`${candidateServer}:${withoutPrefix}`)) return true;
    if (withoutPrefix.startsWith(`${candidateServer}_`)) {
      const withoutSecondPrefix = withoutPrefix.slice(candidateServer.length + 1);
      if (READ_ONLY_MCP_OPERATIONS.has(`${candidateServer}:${withoutSecondPrefix}`)) return true;
    }
  }

  if (
    (normalized === "turbovault_manage_tags" || normalized === "manage_tags")
    && String(args.operation ?? "").toLowerCase() === "list"
  ) {
    return true;
  }
  if (
    (normalized === "turbovault_generate_index" || normalized === "generate_index" || normalized === "turbovault_edit_note" || normalized === "edit_note")
    && args.dry_run === true
  ) {
    return true;
  }

  return false;
}

function isScopedFilesystemOperation(operation: string): boolean {
  return operation.replace(/-/g, "_").startsWith(SCOPED_FILESYSTEM_PREFIX);
}

function isMcpToolCall(toolName: string): boolean {
  return (
    toolName === "mcp"
    || toolName.startsWith("mcp__")
    || toolName.startsWith("turbovault_")
    || toolName.startsWith("zotero_")
  );
}

function isReadOnlyMcpCall(toolName: string, input: unknown): boolean {
  if (!isMcpToolCall(toolName)) return false;
  const operation = getMcpOperation(toolName, input);
  const server = getMcpServerName(toolName, input);
  if (parseQualifiedMcpTool(toolName)) {
    // Here the input is the arguments themselves, and the bare-name shortcuts
    // below are only for the two vetted servers.
    if (server !== "turbovault" && server !== "zotero") return false;
    const args = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    return isReadOnlyMcpOperation(operation, server, input, args);
  }
  return isReadOnlyMcpOperation(operation, server, input);
}

/**
 * Plan intake may read the saved plan note — the load prompt points the model at
 * turbovault_read_note — but nothing else besides todo until the intake turn
 * settles. Fail closed on routing: only the direct tool, the exact
 * `mcp__turbovault` proxy, or the generic gateway addressed to TurboVault
 * without a competing `action`; and only for the exact note being loaded.
 */
function isPlanIntakeReadCall(toolName: string, input: unknown, planPath: string): boolean {
  if (!input || typeof input !== "object") return false;
  if (typeof planPath !== "string" || !planPath.trim()) return false;
  const record = input as Record<string, unknown>;
  const args = record.args && typeof record.args === "object" ? (record.args as Record<string, unknown>) : undefined;
  const requestedPath = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
  const path = requestedPath(record.path) || (args ? requestedPath(args.path) : "");
  if (!path || path !== planPath.trim()) return false;

  if (toolName === "turbovault_read_note") return true;
  const qualified = parseQualifiedMcpTool(toolName);
  if (qualified) {
    return qualified.server === "turbovault"
      && bareMcpOperation(qualified.operation) === "read_note"
      && requestedPath(record.path) === planPath.trim();
  }
  if (toolName === "mcp__turbovault") return getMcpToolName(input) === "turbovault_read_note";
  if (toolName === "mcp") {
    if (record.action !== undefined) return false;
    if (getMcpToolName(input) !== "turbovault_read_note") return false;
    const server = getMcpServerName(toolName, input);
    return !server || server === "turbovault";
  }
  return false;
}

/**
 * Plan mode is deny-by-default: only tools verified as read-only stay available.
 * Every mutating tool is excluded on purpose, including ones the broad Bash and
 * MCP policy rules would otherwise let through unprompted. Verified exclusions:
 * `preview_export` writes render artifacts to disk and `steer_subagent` can
 * redirect a full-privilege child spawned before plan mode. Kept on purpose:
 * `todo` because its state lives in the session transcript,
 * `signal_loop_success` because blocking it would leave a running loop unable to
 * terminate, and `smart_compact` because compaction is context maintenance and
 * not a change to any of Samuel's own files, config, or repositories.
 */
export const PLAN_ALLOWED_TOOLS = new Set([
  // Read-only inspection, including session identity (no state-file creation).
  "read",
  "grep",
  "find",
  "ls",
  "working_state_path",
  // Web research and retrieval.
  "web_search",
  "fetch_content",
  "get_search_content",
  "source_check",
  "answer",
  // Planning, review, and control signals.
  "todo",
  "advisor",
  "signal_loop_success",
  "smart_recall",
  "recall",
  "smart_compact",
  ASK_USER_TOOL_NAME,
  // Read-only retrieval of child results; steering a child stays blocked.
  "get_subagent_result",
  // Read-only document-analysis bridge tools. attach/ingest/enrich/archive/delete stay blocked.
  "document_analysis_list",
  "document_analysis_status",
  "document_analysis_show",
]);

/** Subagent types whose own tool whitelist is read-only, so delegation stays safe in plan mode. */
export const PLAN_READONLY_SUBAGENT_TYPES = new Set(["explore"]);

function getBashCommand(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const raw = (input as Record<string, unknown>).command;
  return typeof raw === "string" ? raw : "";
}

function getPlanSubagentType(input: unknown): string {
  if (!input || typeof input !== "object") return "";
  const raw = (input as Record<string, unknown>).subagent_type;
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

/** Read-only generic `mcp` proxy verbs. Anything unclassified fails closed. */
export const PLAN_READONLY_MCP_ACTIONS = new Set([
  "status",
  "list",
  "search",
  "describe",
  "connect",
  "instructions",
  "ui-messages",
]);

/** Proxy verbs that install endpoints or mint credentials. */
const PLAN_BLOCKED_MCP_ACTIONS = new Set(["install", "auth-start", "auth-complete"]);

/**
 * A planning session may delegate discovery, but not create durable state or
 * wake a privileged worker. `schedule` queues work that outlives the session and
 * a `worktree` isolation checkout writes to disk, so both are refused. `resume`
 * is refused because the declared `subagent_type` is not authoritative for the
 * agent being resumed, so an `Explore` label could reattach a full-privilege
 * child that was spawned before plan mode.
 */
function isPlanAgentCall(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  const record = input as Record<string, unknown>;
  if (isBlockingStringField(record, "schedule")) return false;
  if (isBlockingStringField(record, "resume")) return false;
  if (typeof record.isolation === "string" && record.isolation.trim().toLowerCase() === "worktree") return false;
  return PLAN_READONLY_SUBAGENT_TYPES.has(getPlanSubagentType(input));
}

/** True when the field is a non-empty string or a non-null non-string value. */
function isBlockingStringField(record: Record<string, unknown>, key: string): boolean {
  const value = record[key];
  if (typeof value === "string") return value.trim() !== "";
  return value !== undefined && value !== null && typeof value !== "string";
}

/**
 * The generic `mcp` proxy carries its own verbs outside the forwarded tool name,
 * so an install or auth action must not pass just because the forwarded
 * operation is empty.
 */
function isPlanMcpProxyCall(input: unknown): boolean {
  if (!input || typeof input !== "object") return false;
  const record = input as Record<string, unknown>;
  const action = typeof record.action === "string" ? record.action.trim().toLowerCase() : "";
  if (action) {
    return !PLAN_BLOCKED_MCP_ACTIONS.has(action) && PLAN_READONLY_MCP_ACTIONS.has(action);
  }

  const selectorKeys = ["describe", "search", "connect", "instructions"] as const;
  if (selectorKeys.some((key) => typeof record[key] === "string")) return true;

  const operation = getMcpToolName(input);
  // A bare proxy call reports status or lists one server's tools.
  if (!operation) return true;
  return isReadOnlyMcpOperation(operation, getMcpServerName("mcp", input), input);
}

/**
 * The interactive Bash "safe to auto-approve" set is not the same as read-only:
 * `time` and `env` execute arbitrary arguments. Plan mode uses the headless
 * strictness, which rejects those wrappers along with interactive pagers.
 */
function isPlanPermittedCall(toolName: string, input: unknown): boolean {
  if (toolName === "bash") return isSafeBashCommand(getBashCommand(input), true);
  if (toolName === "mcp") return isPlanMcpProxyCall(input);
  if (isMcpToolCall(toolName)) return isReadOnlyMcpCall(toolName, input);
  if (toolName === AGENT_TOOL_NAME) return isPlanAgentCall(input);
  return PLAN_ALLOWED_TOOLS.has(toolName);
}

/** Names that may stay in the model-facing tool surface during plan mode. */
function isPlanSurfaceTool(toolName: string): boolean {
  return PLAN_ALLOWED_TOOLS.has(toolName)
    || toolName === "bash"
    || toolName === AGENT_TOOL_NAME
    || isMcpToolCall(toolName);
}

function sameToolList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((name, index) => name === b[index]);
}

function setStatus(ctx: ExtensionContext, mode: Mode): void {
  if (!ctx.hasUI) return;
  const color = mode === "plan" ? "warning" : mode === "manual" ? "muted" : "success";
  ctx.ui.setStatus("modes-ext", ctx.ui.theme.fg(color, `mode: ${mode}`));
}

function notify(ctx: ExtensionContext, message: string, level: "error" | "info" | "success"): void {
  if (ctx.hasUI) ctx.ui.notify(message, level === "success" ? "info" : level);
}

export default function permissionModeExtension(pi: ExtensionAPI): void {
  const processState = getProcessModeState();
  let currentMode: Mode = processState.mode ?? "manual";

  // The process wrapper for pi-permission-system installs this gate before the
  // upstream permission handler. That lets plan mode block stale/forged calls
  // before an upstream `ask` can open a redundant prompt, while still letting
  // verified read-only calls reach the normal hard-deny and path checks.
  registerPlanModeGate((toolName, input) => {
    if (processState.mode !== "plan") return { mode: "other" };
    if (!isPlanPermittedCall(toolName, input)) {
      return { mode: "plan", allowed: false, reason: PLAN_MODE_BLOCK_REASON(toolName) };
    }
    return { mode: "plan", allowed: true };
  });

  // Track only whether ask_user was active before entering auto mode. This
  // restores the prior policy-filtered state without re-enabling a tool that
  // was already hidden by another policy.
  let askUserWasActiveBeforeAuto: boolean | undefined;
  // The permission-filtered tool surface captured before entering plan mode, so
  // leaving plan restores exactly what Samuel had rather than a recomputed set.
  // The baseline must track the upstream surface and never our own filtered
  // output, or a tool discovered while planning gets dropped and a tool that
  // policy later withdrew gets resurrected on exit.
  let toolsBeforePlan: string[] | undefined;
  let lastAppliedPlanSurface: readonly string[] | undefined;

  const synchronizePlanToolSurface = (): void => {
    if (currentMode === "plan") {
      const current = pi.getActiveTools();
      if (lastAppliedPlanSurface === undefined || !sameToolList(current, lastAppliedPlanSurface)) {
        toolsBeforePlan = current;
      }

      const desired = [...new Set(current.filter(isPlanSurfaceTool))];
      lastAppliedPlanSurface = desired;
      if (!sameToolList(current, desired)) pi.setActiveTools(desired);
      return;
    }

    if (toolsBeforePlan !== undefined) {
      const restored = toolsBeforePlan;
      toolsBeforePlan = undefined;
      lastAppliedPlanSurface = undefined;
      pi.setActiveTools(restored);
    }
  };

  const synchronizeAskUserToolVisibility = (): void => {
    const activeTools = pi.getActiveTools();

    if (currentMode === "auto") {
      if (askUserWasActiveBeforeAuto === undefined) {
        askUserWasActiveBeforeAuto = activeTools.includes(ASK_USER_TOOL_NAME);
      }

      if (activeTools.includes(ASK_USER_TOOL_NAME)) {
        pi.setActiveTools(activeTools.filter((toolName) => toolName !== ASK_USER_TOOL_NAME));
      }
      return;
    }

    if (askUserWasActiveBeforeAuto === true && !activeTools.includes(ASK_USER_TOOL_NAME)) {
      pi.setActiveTools([...activeTools, ASK_USER_TOOL_NAME]);
    }
    askUserWasActiveBeforeAuto = undefined;
  };

  const synchronizeModeWithBackend = (ctx: ExtensionContext): void => {
    const runtime = permissionRuntime();
    const desiredMode = processState.mode;

    if (desiredMode) {
      currentMode = desiredMode;
      const enabled = isAutomaticMode(desiredMode);
      if (runtime?.getYoloMode && runtime.getYoloMode() !== enabled) {
        const result = runtime.setYoloMode?.(enabled, {
          // The session-runtime config is process-owned. Persisting the
          // override there keeps package lifecycle refreshes and in-process
          // child sessions from reverting the parent window's mode.
          persist: SESSION_RUNTIME_OWNED,
          source: "permission-mode",
        });
        if (result?.error) {
          currentMode = runtime.getYoloMode() ? "auto" : "manual";
        }
      }
    } else if (runtime?.getYoloMode) {
      currentMode = runtime.getYoloMode() ? "auto" : "manual";
    }

    try {
      setStatus(ctx, currentMode);
    } catch {
      // A reload/session replacement may invalidate the old event context.
    }
  };

  const applyMode = (mode: Mode, ctx: ExtensionContext): boolean => {
    const runtime = permissionRuntime();
    const result = runtime?.setYoloMode?.(isAutomaticMode(mode), {
      // This path is a private per-process config created by session-runtime;
      // it is not the user's shared permission-system defaults.
      persist: SESSION_RUNTIME_OWNED,
      source: "permission-mode",
    });

    if (result?.error) {
      notify(ctx, `Could not switch to ${mode} mode: ${result.error}`, "error");
      return false;
    }

    if (!runtime?.setYoloMode) {
      notify(ctx, "pi-permission-system runtime API is unavailable; mode unchanged.", "error");
      return false;
    }

    processState.mode = mode;
    processState.initialized = true;
    currentMode = mode;
    synchronizePlanToolSurface();
    synchronizeAskUserToolVisibility();
    setStatus(ctx, mode);
    const message = mode === "auto"
      ? "Switched to auto mode (non-interactive)"
      : mode === "autoask"
        ? "Switched to autoask mode (automatic permissions; questions allowed)"
        : mode === "plan"
          ? "Switched to plan mode (read-only; questions allowed)"
          : "Switched to manual mode";
    notify(ctx, message, mode === "manual" ? "info" : "success");
    return true;
  };

  pi.on("session_start", async (_event, ctx) => {
    // Child Agent sessions share this process and therefore must reuse the
    // parent's explicit mode instead of deriving a fresh mode from the
    // backend's disk snapshot. The state is intentionally process-lived and
    // changes only through an explicit mode command or a new OS process.
    if (!processState.initialized) {
      const requested = requestedStartupMode();
      // With no explicit startup mode, automate approvals but keep questions
      // available. Preserve an upstream YOLO default as fully automatic.
      processState.mode = requested
        ?? (permissionRuntime()?.getYoloMode?.() === true ? "auto" : "autoask");
      processState.initialized = true;
    }
    currentMode = processState.mode ?? "manual";
    synchronizeModeWithBackend(ctx);
    synchronizePlanToolSurface();
    synchronizeAskUserToolVisibility();
  });

  // pi-permission-system refreshes its extension config during this lifecycle.
  // Reconcile the process-owned mode after that refresh so the footer/runtime
  // stays coherent across reloads and child Agent sessions.
  pi.on("resources_discover", async (event, ctx) => {
    if (event.reason !== "startup" && event.reason !== "reload") return;

    const requested = requestedStartupMode();
    if (requested && !processState.initialized) {
      processState.mode = requested;
      processState.initialized = true;
    }
    currentMode = processState.mode ?? currentMode;
    synchronizeModeWithBackend(ctx);
    synchronizePlanToolSurface();
    synchronizeAskUserToolVisibility();
    // Let later package handlers refresh first, then reapply an explicit mode.
    setTimeout(() => {
      synchronizeModeWithBackend(ctx);
      synchronizePlanToolSurface();
      synchronizeAskUserToolVisibility();
    }, 0);
  });

  pi.on("before_agent_start", async (event, ctx) => {
    synchronizeModeWithBackend(ctx);
    synchronizePlanToolSurface();
    synchronizeAskUserToolVisibility();
    // pi-permission-system refreshes its config in its own handler. Reapply
    // after that handler so the next tool call sees this window's mode.
    setTimeout(() => {
      synchronizeModeWithBackend(ctx);
      synchronizePlanToolSurface();
      synchronizeAskUserToolVisibility();
    }, 0);

    if (currentMode === "auto") {
      return { systemPrompt: `${event.systemPrompt}\n\n${AUTO_MODE_GUIDANCE}` };
    }
    if (currentMode === "plan") {
      return { systemPrompt: `${event.systemPrompt}\n\n${PLAN_MODE_GUIDANCE}` };
    }
    return {};
  });

  // Operations Samuel approved on a proxy call, keyed by that call's ID. The
  // adapter runs the same operation again as a nested call, which must not ask
  // a second time. Entries live only until the proxy call finishes.
  const approvedProxyCalls = new Map<string, string>();
  pi.on("tool_execution_end", async (event) => {
    approvedProxyCalls.delete(event.toolCallId);
  });

  pi.registerCommand("manual", {
    description: "Switch to manual permission mode",
    handler: async (_args, ctx) => {
      applyMode("manual", ctx);
    },
  });

  pi.registerCommand("plan", {
    description: "Switch to read-only plan mode: research and design, no changes",
    handler: async (_args, ctx) => {
      applyMode("plan", ctx);
    },
  });

  pi.registerCommand("auto", {
    description: "Switch to non-interactive auto mode for this Pi process",
    handler: async (_args, ctx) => {
      applyMode("auto", ctx);
    },
  });

  pi.registerCommand("autoask", {
    description: "Switch to process-local auto permission mode while allowing user questions",
    handler: async (_args, ctx) => {
      applyMode("autoask", ctx);
    },
  });

  pi.registerCommand("mode", {
    description: "Display the active permission mode",
    handler: async (args, ctx) => {
      synchronizeModeWithBackend(ctx);
      const requested = args.trim().toLowerCase();
      if (requested === "manual" || requested === "plan" || requested === "autoask" || requested === "auto") {
        applyMode(requested, ctx);
        return;
      }
      if (ctx.hasUI) ctx.ui.notify(`Active permission mode: ${currentMode}`, "info");
    },
  });

  // The policy file marks Bash and MCP dispatch surfaces as allowed so this
  // shim can preserve the old structured manual/headless safeguards. All
  // other mutating tools remain owned by pi-permission-system.
  pi.on("tool_call", async (event, ctx) => {
    // The permission package refreshes its config during lifecycle events. Keep
    // its in-memory yolo state aligned with this window before its handler runs.
    synchronizeModeWithBackend(ctx);

    // Plan intake is a stricter temporary boundary than plan mode: the worker
    // may only materialize the already-validated execution units into rpiv-todo.
    // This prevents a load request from turning into an execution request even
    // when the surrounding session is manual, autoask, or auto.
    let activeSessionId: string | undefined;
    try {
      activeSessionId = ctx.sessionManager.getSessionId();
    } catch {
      activeSessionId = undefined;
    }
    const planIntake = getPlanIntake(activeSessionId);
    if (planIntake && event.toolName !== "todo" && !isPlanIntakeReadCall(event.toolName, event.input, planIntake.planPath)) {
      return {
        block: true,
        reason: `Plan intake is active for '${planIntake.planPath}': only the plan note read and todo calls are permitted until intake completes.`,
      };
    }

    // Plan mode is the read-only boundary. Active-tool filtering hides
    // mutating tools from the model; this check also stops stale context,
    // forged calls, and calls already queued before /plan.
    if (currentMode === "plan" && !isPlanPermittedCall(event.toolName, event.input)) {
      return { block: true, reason: PLAN_MODE_BLOCK_REASON(event.toolName) };
    }

    // Tool visibility is the primary guard. This second check handles stale
    // model context, forged calls, and calls already queued before /auto.
    if (currentMode === "auto" && event.toolName === ASK_USER_TOOL_NAME) {
      return { block: true, reason: AUTO_MODE_BLOCK_REASON };
    }

    // Cloud/unknown routes must not bypass the private-document bridge through
    // built-in reads, Bash, or the broad folder-scoped filesystem MCP. The
    // OS/container boundary remains separate; this is a Pi policy guard.
    const nonLocalHeadless = CPTR_HEADLESS && routeFor(ctx).classification !== "local";
    if (nonLocalHeadless && event.toolName === "bash") {
      return {
        block: true,
        reason: "Open WebUI Pi policy blocks all Bash commands on non-local or unknown routes; use an explicitly local route.",
      };
    }
    if (nonLocalHeadless && documentRootAccess(event.toolName, event.input, ctx.cwd)) {
      return {
        block: true,
        reason: "Open WebUI Pi policy blocks direct document-analysis paths on cloud or unknown routes; use the exact document-analysis bridge tools.",
      };
    }

    // Open WebUI's filesystem MCP uses direct, server-prefixed tools when
    // directTools is enabled. The MCP server enforces its exposed-directory
    // boundary; CPTR only needs to let those names reach the server.
    if (CPTR_HEADLESS && isScopedFilesystemOperation(event.toolName)) {
      return {};
    }

    if (isMcpToolCall(event.toolName)) {
      // The generic mcp tool's status/list/search/describe/connect forms are
      // non-mutating; all server operations are checked against explicit
      // allowlists above. Unknown operations remain gated below.
      const operation = getMcpOperation(event.toolName, event.input);
      if (event.toolName === "mcp" && !operation) {
        return {};
      }
      if (event.toolName === "mcp" && event.input && typeof event.input === "object") {
        const record = event.input as Record<string, unknown>;
        if (["connect", "describe", "search"].some((key) => typeof record[key] === "string")) {
          return {};
        }
        // Open WebUI's folder-scoped filesystem MCP is the one intentional
        // exception to the CPTR headless MCP block, matching modes.ts.
        if (isScopedFilesystemOperation(operation)) {
          return {};
        }
      }
      if (isReadOnlyMcpCall(event.toolName, event.input)) return {};

      // Explore subagents are strictly read-only: hard-block mutating MCP operations
      // regardless of active permission mode (manual, plan, autoask, or auto).
      const isExplore = ctx.getSystemPrompt?.()?.includes("STRICT READ-ONLY SEARCH SPECIALIST");
      if (isExplore) {
        return {
          block: true,
          reason: `Explore subagents are strictly read-only: mutating MCP operation '${operation || event.toolName}' is blocked.`,
        };
      }

      if (CPTR_HEADLESS) {
        return {
          block: true,
          reason: "Open WebUI Pi policy blocks non-read-only MCP operations.",
        };
      }
      if (isAutomaticMode(currentMode)) return {};
      const parent = parentCallId(event);
      if (
        parent !== undefined
        && parseQualifiedMcpTool(event.toolName)
        && approvedProxyCalls.get(parent) === bareMcpOperation(operation)
      ) {
        return {};
      }
      if (!ctx.hasUI) {
        return {
          block: true,
          reason: "Manual MCP approval requires an interactive UI.",
        };
      }

      const operationLabel = operation || event.toolName;
      const approved = await ctx.ui.confirm(
        "Execute MCP operation?",
        `Manual mode requires approval for ${event.toolName}: ${operationLabel}`,
      );
      if (!approved) {
        return { block: true, reason: "MCP operation rejected in manual mode." };
      }
      if (operation && isMcpProxyTool(event.toolName)) {
        approvedProxyCalls.set(event.toolCallId, bareMcpOperation(operation));
      }
      return {};
    }

    if (event.toolName !== "bash") {
      // CPTR must remain read-only even if a headless process inherited a
      // yolo/auto setting. The permission-system policy handles normal manual
      // approvals; this compatibility guard is the final headless boundary
      // for writes, execution helpers, and unknown extension tools.
      if (CPTR_HEADLESS && !HEADLESS_ALLOWED_TOOLS.has(event.toolName)) {
        return {
          block: true,
          reason: `Open WebUI Pi policy blocks tool '${event.toolName}' in headless mode.`,
        };
      }
      return;
    }

    const command = typeof event.input?.command === "string" ? event.input.command : "";
    if (CPTR_HEADLESS) {
      if (isSafeBashCommand(command, true)) return {};
      return {
        block: true,
        reason: "Open WebUI Pi policy allows only conservative read-only Bash commands.",
      };
    }

    if (isAutomaticMode(currentMode) || isSafeBashCommand(command)) return {};

    if (!ctx.hasUI) {
      return {
        block: true,
        reason: "Manual Bash approval requires an interactive UI.",
      };
    }

    const approved = await ctx.ui.confirm(
      "Execute Bash command?",
      `Manual mode requires approval for:\n\n$ ${command}`,
    );
    if (!approved) {
      return { block: true, reason: "Bash command rejected in manual mode." };
    }

    return {};
  });
}
