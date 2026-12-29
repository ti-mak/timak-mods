# Timak Mods

Small add-ons ("mods") for Claude Code that fix things that kept interrupting my work.

| Mod | What it does | Works on |
| --- | --- | --- |
| [auto-resume](plugins/auto-resume) | When a chat stops at the usage limit, it carries on by itself once the limit resets | Claude Code chats |
| [upload-progress](plugins/upload-progress) | Shows a live progress bar while a command Claude runs uploads or downloads something, with Pause, Cancel and Stop all. Several at once share one line you can open or hide | macOS only |

## Install

Type this in a Claude Code chat:

```
/plugin marketplace add ti-mak/timak-mods
```

Then install the ones you want:

```
/plugin install auto-resume@timak-mods
```

```
/plugin install upload-progress@timak-mods
```

Or, if you have the `claude` command in your terminal:

```bash
claude plugin marketplace add ti-mak/timak-mods
```

```bash
claude plugin install auto-resume@timak-mods --scope user
```

```bash
claude plugin install upload-progress@timak-mods --scope user
```

Start a new chat afterwards.

## Good to know

**auto-resume**
- Waits until two minutes after the limit resets, then sends a short "carry on" message. The status line shows the time it will resume.
- If the reset time is unknown, it tries every 30 minutes, up to 12 times.
- Sending a message yourself cancels the wait.
- The Claude app must stay open and the computer awake.
- **It continues without asking you**, so it will use your new allowance on the unfinished task.

**upload-progress**
- Covers `curl`, `wget`, `git`, `npm`, `pip`, `brew`, `gh`, `rsync`, `scp` and your own scripts.
- Shows a percentage when the full size can be known, and a moving bar with the MB so far when it can't.
- Two or more at once become one line with **Show all** and **Hide**. Hiding leaves a small button that brings them back; `/transfers` does the same.
- Saves nothing. To find a download's size it may ask the same site once, or GitHub through `gh`. It skips that when the command carries a sign-in or a header.

Each mod's own README has the full details.

## Remove

```
/plugin uninstall auto-resume@timak-mods
```

```
/plugin uninstall upload-progress@timak-mods
```

## For developers

From a copy of this repo:

```bash
claude plugin validate plugins/auto-resume
```

```bash
claude plugin test plugins/auto-resume
```

## Licence

[MIT](LICENSE). Made by [Timak](https://github.com/ti-mak).
