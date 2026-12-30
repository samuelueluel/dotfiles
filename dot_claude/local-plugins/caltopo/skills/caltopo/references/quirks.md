# caltopo_python Quirks on a Personal Account

**Load this file when** a caltopo_python call crashes, returns `None` or odd data, or a request to CalTopo or Overpass fails.

## Known library bugs (caltopo_python 2.0.0)

| Call | Symptom | Use instead |
|---|---|---|
| `CaltopoSession.getMapList()` | `UnboundLocalError: ... 'gid'` | `ctopo.list_maps()` |
| `CaltopoSession.getFeatures()` | `TypeError: string indices must be integers` | `ctopo.features(s)` (reads `s.mapData['state']['features']`) |
| `moveMarker`, `delFeature` | Return `None` even on success | Read the map back to confirm |

## Map creation

caltopo_python has no create-map method for personal accounts in our setup. `ctopo.new_map` sends `s._sendRequest("POST", "[NEW]", map_json, returnJson="ID")`, which posts to `/api/v1/acct/<accountId>/CollaborativeMap`. The body follows the Team API "Create a Map" schema: `properties` (`title`, `mode: "cal"`, `sharing`, `mapConfig` as a JSON string) and `state` (a GeoJSON FeatureCollection).

## Sessions

- `ctopo.session(MAP_ID)` opens with `sync=False`, so it reads the map once. Open a new session to see changes Samuel made afterwards.
- Library INFO logging is silenced in `ctopo.py`. To debug, run with `logging.getLogger().setLevel(logging.INFO)`.

## Overpass

- Requests without an identifying User-Agent get `406 Not Acceptable`. `snap.fetch_trails` sends one; do not replace it with a browser User-Agent.
- `429` or timeouts mean the public server is busy or the bbox is too large. Wait and retry, or shrink the bbox.

## Credentials

- `HTTP Error 500` from `api/v1/activate?code=...` means the code was not issued by CalTopo's activation page. Get a fresh code through the AUTH steps in `SKILL.md`.
- Signed requests failing after working before usually means the credential was revoked in Your Account → Credentials. Reissue it.
