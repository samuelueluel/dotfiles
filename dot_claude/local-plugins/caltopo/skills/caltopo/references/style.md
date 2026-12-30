# CalTopo Feature Styles

**Load this file when** choosing marker icons, colors, line dash patterns, or property names for `editFeature`.

## Marker properties

| Property | Meaning | Example |
|---|---|---|
| `marker-symbol` | Icon name | `point`, `hut`, `icon-3J161EVG-24-0.5-0.5-tt` |
| `marker-color` | Hex color | `#FF0000` |
| `marker-size` | Scale factor | `1`, `1.5` |
| `marker-rotation` | Degrees, for directional icons | `45` |
| `title`, `description` | Text | |

`addMarker(..., symbol=, color=, size=, rotation=)` sets the same values.

## Built-in symbols

Confirmed working: `point`, `placemark2`, `hut`, `warning`, `info`, `photo`, `fire`, `flag-1`, `automobile`, `circle-p`, `circle-v`.

A badge shape can be added with `$`: `kayaking$circle`.

To match Samuel's usual style, or to find an unfamiliar symbol name, look at the symbols in Samuel's existing maps (`ctopo.py features MAP_ID`). Otherwise test a symbol on the sandbox map and read it back before using it elsewhere.

## Custom icons

Samuel's uploaded icons use the symbol string `icon-<ICON_ID>-24-0.5-0.5-tt`. List them, with titles such as chevron, waterfall, lake, note, and waterdrop, using:

```bash
cd ~/maps && uv run python ctopo.py icons
```

Rotation works on custom icons (useful for the chevron and arrow icons).

## Line properties

| Property | Meaning | Example |
|---|---|---|
| `stroke` | Hex color | `#0000FF` |
| `stroke-width` | Pixels | `3` |
| `stroke-opacity` | 0–1 | `0.8` |
| `pattern` | Dash pattern | `solid` or an SVG pattern string |

`addLine(..., color=, width=, opacity=, pattern=)` sets the same values.

Dash patterns found in Samuel's maps:

| Pattern string | Look |
|---|---|
| `solid` | Solid |
| `M-4 0L4 0,,8,T` | Dashed |
| `M-6 0M6 0M-5 -5 L5 5 M5 -5 L-5 5,7,60,T` | Repeated X marks |
| `M-7 0M7 0M-6 0L-2 -4M-6 0L-2 4M2 0L-2 -4M2 0L-2 4M2 0L6 -4M2 0L6 4,,8,F` | Arrows |
| `M4 4M-4 -4M2 0A2 2 0 1 0 -2 0 A2 2 0 1 0 2 0,,15,F` | Dots |

## Polygon properties

| Property | Meaning |
|---|---|
| `stroke`, `stroke-width`, `stroke-opacity` | Outline |
| `fill`, `fill-opacity` | Fill color and opacity (0–1) |

`addPolygon(..., stroke=, fill=, strokeOpacity=, strokeWidth=, fillOpacity=)` sets the same values.
