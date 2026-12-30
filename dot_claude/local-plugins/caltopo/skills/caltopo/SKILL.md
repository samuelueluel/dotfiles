---
name: caltopo
description: Reads and writes Samuel's CalTopo maps (personal Pro account, no Team API) through caltopo_python and the helpers in ~/maps; lists maps, reads features, creates maps, adds or restyles markers, lines, polygons, and folders, and snaps lines to OpenStreetMap trails. Use when Samuel mentions CalTopo, "my map", a CalTopo map ID or caltopo.com/m/ link, markers, icons, waypoints, routes, snapping to trails, or putting analysis results onto a map.
---

# CalTopo

## Request-Routing Playbook

```text
REQUEST
├─ "what maps do I have", read a map, read my sketch ──→ READ: ctopo.py maps / features MAP_ID
├─ make a new map or put results on a new map ─────────→ CREATE: ctopo.new_map(...)
├─ add, edit, restyle, move, delete on a map ──────────→ WRITE: session(MAP_ID) + add*/editFeature
├─ snap a line to trails, route between points ────────→ SNAP: snap.fetch_trails + snap.snap_route → WRITE
└─ credentials fail or need reissuing ─────────────────→ AUTH: activate.py (Samuel does the browser step)
```

## Non-Negotiable Rules

- Write only to maps you created this session, the sandbox map, or a map Samuel names for that change. Reading any map is fine.
- Before editing or deleting an existing feature, read the map and confirm the exact feature by ID. Never delete by title alone.
- Never filter, rank, or exclude trails by difficulty (sac_scale, trail_visibility, or similar) unless Samuel asks. Snap to every trail in the data.
- Never print, echo, or copy the credential in `~/maps/.secrets/cts.ini`. Never send it anywhere except caltopo.com through caltopo_python.
- After every write, read the map back and report what actually changed. A `None` or `True` return value is not proof.
- New maps are `PRIVATE` unless Samuel asks for another sharing level.
- Maps with sharing other than `PRIVATE` sync live to anyone with access. Check the sharing column in `ctopo.py maps`, and say so before writing to such a map.

## Environment

- Project: `~/maps` (uv project; `caltopo_python`, `networkx`). Always run code as `cd ~/maps && uv run python ...` so the helper modules import.
- Helpers: `ctopo.py` (session, maps, features, icons, new_map), `snap.py` (fetch_trails, snap_route), `activate.py` (credentials).
- Credential: `~/maps/.secrets/cts.ini`, section `[default]`. It is the CalTopo Desktop-style activation credential named "claude-code"; Samuel can revoke it under Your Account → Credentials. This route is unofficial for personal accounts and may break if CalTopo changes it.
- Sandbox map for tests: find it with `ctopo.py maps` (title "Claude sandbox").
- Downloaded data goes in `~/maps/data/`.

## 1. READ

```bash
cd ~/maps && uv run python ctopo.py maps              # id | updated | title | account folder | sharing
cd ~/maps && uv run python ctopo.py features MAP_ID   # class | id | title | folder | style | coords
cd ~/maps && uv run python ctopo.py icons             # Samuel's custom icons and their symbol strings
```

- Map IDs are the 7-character code in `caltopo.com/m/<ID>`.
- In Python: `s = ctopo.session(MAP_ID)` then `ctopo.features(s)` returns GeoJSON features. Coordinates are `[lon, lat]`.
- Feature classes: `Marker` (Point), `Shape` (LineString or Polygon), `Folder`. Saved tracks and custom layers live in account data (`UserTrack`, `UserLayer`), not on maps.
- To act on Samuel's sketch, read the map and pick the features he drew by title or recency (`updated`).

## 2. CREATE

```python
import ctopo
mid = ctopo.new_map("Title", sharing="PRIVATE", layer="mbt", features=[...geojson...])
```

- `layer`: `mbt` (MapBuilder Topo), `mbh` (MapBuilder Hybrid), `imagery`.
- `features` may seed Point, LineString, and Polygon GeoJSON features with style properties.
- Give Samuel the link `https://caltopo.com/m/<mid>`.

## 3. WRITE

```python
s = ctopo.session(MAP_ID)
fid = s.addFolder("Folder name")
s.addMarker(lat, lon, "Title", description="", color="#FF0000", symbol="point", size=1, rotation=None, folderId=fid)
s.addLine([[lon, lat], ...], "Title", description="", color="#FF0000", width=2, opacity=1, pattern="solid", folderId=fid)
s.addPolygon([[lon, lat], ...], "Title", stroke="#FF0000", fill="#FF0000", strokeOpacity=1, fillOpacity=0.1, strokeWidth=2, folderId=fid)
s.editFeature(id=FEATURE_ID, properties={...}, geometry={...})   # restyle, rename, reshape
s.moveMarker([lon, lat], MARKER_ID)
s.delFeature(FEATURE_ID, "Shape")                                # or "Marker", "Folder"
```

- `addMarker` takes `lat, lon`; every other call takes `[lon, lat]`. Check the order before writing.
- Group related output in a folder so Samuel can toggle or delete it at once.
- Write useful facts (length, source, date of data) into `description`.
- Property names for `editFeature`, symbol names, and dash patterns are in the style reference below.

## 4. SNAP

```python
import snap
snap.fetch_trails(south, west, north, east, "data/<area>_trails.json")   # Overpass, ~1–2 MB per few km²
coords, info = snap.snap_route([[lon, lat], ...], "data/<area>_trails.json")
# info: length_m, snap_offsets_m (waypoint → nearest trail node), trails (names in order)
```

- Waypoints are visited in order; each snaps to the nearest OSM trail node, and the route is the shortest path along trails.
- Pad the bbox well beyond the waypoints so connecting trails are included.
- Report snap offsets. If one is over about 150 m, the waypoint is probably off-network; tell Samuel rather than trusting the route.
- `networkx.NetworkXNoPath` means the trails do not connect in the downloaded data. Widen the bbox first; if it still fails, report the gap.
- OSM trail data can be missing or wrong, especially in remote areas. Say so when results look odd.
- For whole-province work, Overpass may time out; suggest a Geofabrik extract instead.

## 5. AUTH

If requests fail with authentication errors, credentials need reissuing. Samuel must do the browser step:

1. In his browser, logged in to CalTopo, open `https://caltopo.com/app/activate/offline?redirect=localhost` with devtools Network open.
2. Enter a device name, tick the box, click Sync Account (an error page is expected).
3. Copy the 8-character `code=` from the `finish-activate` request and paste only that code.

Then run `cd ~/maps && uv run python activate.py CODE`. Self-made codes do not work (HTTP 500). Never ask Samuel to open `api/v1/activate` himself, because that page shows the key.

## Progressive Disclosure & Reference Routing

- Before choosing marker icons, line dash patterns, or `editFeature` property names, load [style reference](references/style.md).
- If a caltopo_python call crashes or returns `None` or odd data, or a request to CalTopo or Overpass fails (including during SNAP or AUTH), load [library quirks](references/quirks.md).
