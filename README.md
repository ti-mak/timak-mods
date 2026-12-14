# timak-mods

Timak's own Claude Code mods, kept as a local plugin marketplace.

| Mod | What it does |
| --- | --- |
| [auto-resume](plugins/auto-resume) | When a Claude Code chat stops at the usage limit, it carries on by itself once the limit resets. |
| [upload-progress](plugins/upload-progress) | Shows a live progress bar above the message box while a command Claude runs uploads or downloads something. |

## Install on this Mac

```bash
claude plugin marketplace add ~/.claude/marketplaces/timak-mods
claude plugin install auto-resume@timak-mods --scope user
claude plugin install upload-progress@timak-mods --scope user
```

## Test

```bash
claude plugin validate plugins/auto-resume
claude plugin test plugins/auto-resume
```
