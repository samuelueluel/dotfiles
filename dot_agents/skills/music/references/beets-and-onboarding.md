# Beets & Album Onboarding Pipeline

**Load this file when** onboarding new downloads, moving albums into the library, inspecting Beets metadata, or managing ReplayGain.

## Interactive Onboarding: `music-onboard`

```bash
music-onboard "/path/to/Downloads/Album Folder"
```

`music-onboard` is an interactive, mutating script with **no dry-run mode**; the core skill's explicit-request invariant governs live use.

### Pipeline Execution Steps:
1. **Audio Conversion:** Converts M4A/WAV/FLAC to V0 MP3 and deletes source files upon success.
2. **Metadata Extraction:** Reads artist, album, and date from the first file; prompts for user confirmation/edits.
3. **Track Editing:** Optionally prompts to adjust track titles and track numbers.
4. **Library Placement:** Fuzzy-matches existing artist directories in `MUSIC_DIR` or `USB_Library`; prompts for placement/merge.
5. **Cover Art:** Renames, extracts, or downloads `cover.jpg`.
6. **Tagging:** Prompts for canonical **RateYourMusic Primary & Secondary Genres** (e.g. `Slowcore`, `Dream Pop`, `Post-Rock`) and grouping tags, then invokes `music-set-tags`.
7. **Indexing:** Executes `beet import`, `beet replaygain -a`, `music-write-replaygain`, and `mpc update`.


## ReplayGain Playback

MPD applies ReplayGain from file tags (`replaygain "auto"` in `~/.config/mpd/mpd.conf`; check with `mpc replaygain`). Beets values reach the files only through `music-write-replaygain`, never `beet write`.

## Beets Configuration & Behavior

Inspect active configuration: `beet config`.

### Configured Invariants (`~/.config/beets/config.yaml`):
```yaml
import:
  autotag: no
  write: no
  copy: no
  move: no
  timid: yes
replaygain:
  backend: ffmpeg
  albumgain: yes
  targetlevel: 89
```

### Operational Rules:
- **`beet import`:** Interactive; does not autotag against MusicBrainz, write file tags, copy, or move files by default.
- **`beet replaygain`:** Without `-a`, computes track gain only; use `-a` for album gain. With `write: no`, values stay in the Beets database; `--write` writes them to files but skips albums already analyzed.
- **`beet update`:** Reads file tags into the Beets database.
- **`beet write`:** Writes every stored Beets field to the files. Beets keeps only the first value of multi-value `grouping`/`genre`, so this truncates them (e.g. `[Priority] / Unrated / FL` -> `[Priority]`). `beet write -p` does not show this truncation; after any `beet write`, restore grouping and genres with `music-set-tags`.

## Beets Queries & Maintenance

```bash
# Library statistics & listings
beet stats
beet ls -f '$artist — $album — $title' 'artist:Artist Name'
beet ls -a -f '$albumartist — $album' 'artist:Artist Name'
beet ls -f '$artist — $album' 'added:-1w..'

# Metadata inspection
beet info 'artist:Artist Name'       # Physical audio tags
beet info -l 'artist:Artist Name'    # Beets database fields

# Non-mutating simulation checks
beet update --pretend 'artist:Artist Name'
beet replaygain --nowrite 'artist:Artist Name'

# Write beets gain into files (only replaygain_* frames; grouping/genres untouched)
beet replaygain -a "/path/to/album"
music-write-replaygain "/path/to/album" --dry-run
music-write-replaygain "/path/to/album"
mpc -w update
```
