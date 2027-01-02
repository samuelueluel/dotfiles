# CLI Snippets

- Music: Onboard new album | music-onboard
- Music: Update MPD database | mpc update
- Music: Toggle MPD play/pause | mpc toggle
- Music: Clear MPD queue | mpc clear
- Music: Search MPD | mpc search artist "Name"
- Music: Full rescan music library | rmpc rescan
- Music: Restart mpd service | systemctl --user restart mpd
- Music: Update beets DB for artist | beet update "Artist Name"
- Music: Search added last week | beet ls added:-1w..
- Music: View library stats | beet stats
- Music: Find missing replaygain | beet ls replaygain_album:0
- Music: Set tags (overwrite grouping/genre) | music-set-tags "/path/to/album" --grouping "R: 4.5" "FL" --genres "Art Rock"
- Music: Add tag (append grouping/genre) | music-add-tag "/path/to/album" --grouping "[Priority]" --genres "Experimental"
- Music: Set info (song or album dir) | music-set-info "/path/to/target" --title "Title" --artist "Artist" --album "Album" --track "01" --date "YYYY"
- Music: Rename tag (library-wide) | music-rename-tag --grouping "Old Tag" "New Tag"
- Music: Delete tag (library-wide) | music-delete-tag --grouping "<500 ratings" --genres "Pop"
- Music: Normalize grouping order | music-normalize-order
- Music: Convert M4A to FLAC | music-m4a-to-flac
- Music: Fix cover art filenames | music-fix-cover-names "/path/to/album"
- Music: Extract embedded cover art | music-extract-covers "/path/to/album"

- System: Lock screen | noctalia msg session lock
- System: Suspend & lock | noctalia msg session lock-and-suspend
- System: Reboot | systemctl reboot
- System: Power off | systemctl poweroff
- System: Clean unused flatpaks | flatpak uninstall --unused
- System: TuneD - Set GPU/LLM sustained profile | sudo tuned-adm profile gpu-sustained
- System: TuneD - Set CPU/Stata sustained profile | sudo tuned-adm profile cpu-sustained
- System: TuneD - Set throughput performance profile | sudo tuned-adm profile throughput-performance
- System: TuneD - Set balanced profile | sudo tuned-adm profile balanced
- System: TuneD - Check active profile | tuned-adm active
- System: Chezmoi | chezmoi
- System: Tealdeer (tldr) | tldr

- TUI: Process monitor (btm) | btm
- TUI: Network (wlctl) | wlctl
- TUI: Bluetooth | bluetuith

- Writing: Ghostty writing terminal (Monaspace Xenon) | ghostty-write

- Website: Publish Canadian citizenship snapshot | ~/canadian-citizenship-site/update.sh
- Website: Preview Canadian citizenship snapshot (no upload) | ~/canadian-citizenship-site/update.sh --check

- Niri: Toggle debug tint | niri msg action toggle-debug-tint
- Niri: IPC msg | niri msg

- bootc: Check image status | sudo bootc status
- bootc: Rollback system image | sudo bootc rollback

- Logs: Errors current boot | journalctl -p 3 -xb
- Logs: Greetd (login) follow | journalctl -f -u greetd
- Logs: User units | journalctl --user -n 100
- Logs: Boot performance blame | systemd-analyze blame
- AI: Claude Code + Zotero (ask the library) | claude-zotero
- AI: Claude Code + Zotero + Stata (research) | claude-beta
- AI: Claude Code + Family Vault | claude-fam
- AI: Claude Code + CalTopo maps | claude-map
- AI: Rebuild Pi container image | pi-rebuild
- AI: Piwork dashboard (browse workspaces) | piwork
- AI: Piwork stash recent chat into workspace | piwork stash
- AI: Piwork batch-triage unfiled chats | piwork organize
- AI: Piwork list workspace folders & counts | piwork list
- AI: Piwork start new chat in workspace | piwork new
- AI: Piwork resume latest chat in workspace | piwork resume
- AI: Piwork rename workspace folder | piwork rename
- AI: Open Pi Workspaces in Television | tv "Workspaces (Pi)"

- AI: Local model status (Lemonade + Gufo) | lem-status
- AI: Unload all local models (Lemonade + Gufo) | lem-unload
- AI: Lemonade logs (downloads / activity) | podman logs --tail 20 lemonade
- AI: Restart Lemonade (reload recipe/registry) | podman restart lemonade
- AI: Gufo status | gufo status
- AI: Gufo load NemoChonk Nano (smartest) | gufo ensure nemo
- AI: Gufo load Qwen4-35B Q4 (small, fast) | gufo ensure qwen4
- AI: Gufo load Qwen4-35B Q8 (closer to original, slower) | gufo ensure qwen4-q8
- AI: Gufo load Flash-Next | gufo ensure flash
- AI: Gufo stop (free memory) | gufo stop
- AI: Gufo logs | gufo logs
- AI: Gufo check GPU access | gufo diagnose
- AI: Gufo list models | gufo model list
- AI: Gufo update server image | sjust gufo-server

- AI: Embedder/reranker status (load on demand) | systemctl --user status lemonade-embed-proxy.service
- AI: Unload embedder | stop-embedder
- AI: Unload reranker | stop-reranker

- Stata: Open Stata GUI (detached) | xstata-mp 2>/dev/null & disown
- Stata: Start Stata in tmux session | stata-start
- Stata: Kill stata tmux session | stata-kill
- Stata: List all tmux sessions | tmux list-sessions
- Stata: Check for running Stata processes | pgrep -la stata

