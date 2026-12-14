# upload-progress

Shows a live progress bar above the message box in Claude Code while files upload to a GitHub release. It gives the file name, its place in the set (file 2 of 3), the repo, percent, MB sent, speed and time left. When a file is done it says so, or says the upload stopped, then clears away after about 20 seconds.

It notices any `gh release upload` or `gh release create` running on this Mac, whoever started it, so the release scripts need no changes. It appears in every open Claude Code session.

## How it works

`gh` reports nothing while it sends. Every 1.5 seconds the mod asks macOS how many bytes the `gh` process has sent (`nettop`) and, once per upload, which file it has open (`lsof`). Network overhead is about 3% on top of the file, so the figure is an estimate, held at 99% until `gh` itself finishes. Nothing is sent anywhere and nothing is saved.

macOS only. Elsewhere it shows nothing.
