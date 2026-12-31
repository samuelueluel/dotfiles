# Service Operations & Troubleshooting

**Load this file when** resolving retrieval or audit errors, recovering wedged services, operating with Zotero Desktop closed, or executing SQLite database diagnostics.

## Service Gating & Invariants

- **Embedder (`127.0.0.1:8082`) and reranker (`127.0.0.1:8083`):** Served on demand by Lemonade through `lemonade-embed-proxy.service`, which loads each model on its first request when at least 16 GiB is free and unloads it after 15 minutes idle. Nothing needs starting. The reranker is mandatory for semantic evidence and fail-closed; never substitute unranked results or remote models.
- **Embedding-model guard (since `samuel-v0.11.0.28`):** The model that built the index is recorded in `chroma_db/zotero-mcp-embedding-model.json`. A changed `model_name` or provider raises `EmbeddingModelMismatchError` and leaves the index untouched; restore the previous settings. Never set `ZOTERO_MCP_ALLOW_MODEL_RESET=1`: it discards the index for a days-long re-embed and is Samuel's decision alone.
- **Zotero Desktop (`127.0.0.1:23119`):** Required for metadata writes, CSL exports, and live full-text extraction. Read-only vector search works without Desktop (omitting live title/creator metadata).
- **Live semantic tag filters:** Require readable local SQLite. After Zotero writes or sync, close Desktop and allow WAL checkpointing before relying on changed tags or item types; never retry without the supplied filter.
- **Pipeline Surya OCR (`127.0.0.1:18090`, container `zotero-surya`) and Qwen VLM (`127.0.0.1:18084`, `zotero-vlm-rocm.sh`):** Started and stopped by the processing batch itself, one at a time. Neither should be running outside a processing run; if one is left over after a crash, stop only that container. The shared `serve-vlm` on `:8084` is not part of the pipeline.

## Error Diagnostic Map

| Error Message | Root Cause | Remediation |
|---|---|---|
| `Semantic search error: Connection error.` | Embedder proxy `:8082` down, or Lemonade unreachable | Check `systemctl --user status lemonade-embed-proxy` and Lemonade health; report to Samuel rather than restarting services. |
| `memory guard: … GiB available` (HTTP 503) | Too little free memory to load the embedder or reranker | Tell Samuel memory is low; retry after his heavy job finishes. |
| `EmbeddingModelMismatchError` | Configured embedding model differs from the one that built the index | Restore the previous `model_name`/provider in `config.json`; never reset the index without Samuel. |
| `Error enriching result for item <key>: Connection refused` | Zotero Desktop not running | Ask Samuel to open Zotero Desktop. (If Samuel authorizes offline work, use SQLite fallback; writes and live full text remain unavailable). |
| `HTTP 500` from `localhost:23119` metadata/enrichment | Zotero Desktop local API wedged | Ask Samuel to restart Zotero Desktop, then retry. |
| `Local reranker endpoint failed` / `HTTP reranker error` | Reranker proxy `:8083` down, Lemonade unreachable, or memory guard | Check `systemctl --user status lemonade-embed-proxy`; report to Samuel, then retry. |
| Semantic results omit `Rerank` field | Stale service process or incomplete patch | Treat results as discovery-only; restart/repair service before citing evidence. |
| Audit schema exposes `check_mode`, or audit returns `CHECKER_UNAVAILABLE` / `CHECKER_SKIPPED` | Legacy checker-based audit release is still deployed | Stop the requested audit without spending the repair rerun and report the capability problem. If Samuel authorizes service repair, reinstall the current pinned fork release, restart `zotero-mcp.service`, and confirm the live schema is deterministic-only. |
| Audit returns `QUOTE_NOT_FOUND` | The submitted quote is not an exact normalized substring; common causes are reconstructed column text, omitted parentheticals/layout labels, OCR repair, or changed line-ending hyphenation | Reuse the exact successful query and copy a shorter exact contiguous source substring. Permit one targeted page/sidecar read within the repair budget. Do not infer that the paper lacks the claim. |
| A retained evidence preview omits its quote, or retained positive-Rerank evidence reports conflicting score diagnostics | Stale service, mixed deployment, or response-contract drift | Verify the running package and restart the service before retrying. Preserve returned provenance fields and do not infer fabrication or source-level contradiction. |
| `Live tag-filtered semantic search requires local Zotero mode` | Local SQLite unavailable or not configured | Restore local SQLite access and retry the same filtered call; never silently fall back to unfiltered search. |
| `Connection error in upsert` during indexing | Embedder not responding | Probe it (below) and report to Samuel. Resume the run once it answers. |
| Missing Python module in tool | Outdated package environment | Run `sjust uv` to reinstall the exact fork from `~/.Uvfile`, then restart `zotero-mcp.service`. |

## Embedder Probe

Check whether the embedder answers. The first request can be slow while the model loads:
```bash
time curl -s http://127.0.0.1:8082/v1/embeddings \
  -H 'Content-Type: application/json' \
  -d '{"input":"probe","model":"embed"}' >/dev/null
```
If it does not answer, check `systemctl --user status lemonade-embed-proxy` and report to Samuel. Never restart the proxy or Lemonade yourself.

## Process Safety & Container Isolation

- **Never run `pkill llama-server`, on the host or inside the `lemonade` container.** Containerized engines run as host processes, so a host-wide kill stops the embedder, reranker and VLM together. Inside `lemonade` it stops the embedder, the reranker and any chat model Samuel is using.
- **Stop only a leftover pipeline server:** `podman stop zotero-surya` for Surya, or `zotero-vlm-rocm.sh stop` for Qwen.
- **Sandbox check:** Host tools in `~/.local/bin` require the host shell. Check environment with `command -v ramalama` (empty output indicates sandboxed environment).

## Offline SQLite Operations (Desktop Closed)

When Zotero Desktop is closed, read-only graph/reference rebuilds and verification may proceed when authorized.

**WAL Rule:** SQLite `immutable=1` ignores `zotero.sqlite-wal`. After library writes or syncs, quit Zotero Desktop completely and allow WAL checkpointing before reading, otherwise queries will return stale snapshots.

Query command:
```bash
sqlite3 "file:$HOME/Zotero/zotero.sqlite?immutable=1" "<SQL_QUERY>"
```

### Item Metadata & Creators Query
```sql
SELECT i.key, f.fieldName, idv.value
FROM items i
JOIN itemData id       ON id.itemID = i.itemID
JOIN itemDataValues idv ON idv.valueID = id.valueID
JOIN fields f          ON f.fieldID = id.fieldID
WHERE i.key IN ('KEY1','KEY2') AND f.fieldName IN ('title','date','publicationTitle','DOI');

SELECT i.key, c.lastName, c.firstName, ct.creatorType
FROM items i
JOIN itemCreators ic ON ic.itemID = i.itemID
JOIN creators c      ON c.creatorID = ic.creatorID
JOIN creatorTypes ct ON ct.creatorTypeID = ic.creatorTypeID
WHERE i.key IN ('KEY1','KEY2') ORDER BY i.key, ic.orderIndex;
```

## Post-Ingest Verification SQL

Verify database consistency (excluding trash):
```sql
-- Live standalone attachments (expected: 0)
SELECT COUNT(*) FROM itemAttachments a
LEFT JOIN deletedItems d ON d.itemID = a.itemID
WHERE a.parentItemID IS NULL AND d.itemID IS NULL;

-- Live regular items vs live attachments
SELECT
 (SELECT COUNT(*) FROM items i JOIN itemTypes t ON i.itemTypeID=t.itemTypeID
   LEFT JOIN deletedItems d ON d.itemID=i.itemID
   WHERE d.itemID IS NULL AND t.typeName NOT IN ('attachment','note','annotation')) AS regular_items,
 (SELECT COUNT(*) FROM itemAttachments a
   LEFT JOIN deletedItems d ON d.itemID=a.itemID WHERE d.itemID IS NULL) AS attachments;

-- Duplicate linked attachments
SELECT a.parentItemID, a.path, COUNT(*) c FROM itemAttachments a
WHERE a.linkMode = 2 GROUP BY 1,2 HAVING c > 1;

-- Linked attachments missing contentType
SELECT COUNT(*) FROM itemAttachments
WHERE linkMode = 2 AND COALESCE(contentType,'') = '';
```
*Link modes:* `0` imported_file, `1` imported_url, `2` linked_file, `3` linked_url.

## Live Status Tools

- `zotero_get_semantic_index_status`: Reports indexed document counts, active embedding model, and last update timestamp.
- `zotero_list_libraries`: Displays accessible libraries and item counts.
