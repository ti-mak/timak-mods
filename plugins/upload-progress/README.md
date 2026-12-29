# upload-progress

Shows a live progress bar above the message box in Claude Code while a command Claude runs uploads or downloads something: the file, percent, MB, speed and time left. When it is done it says so, or says it stopped, then clears away after about 20 seconds.

Install: `claude plugin install upload-progress@timak-mods --scope user` (see the repo's README)

## Several at once

Two or more transfers share one line, so they don't pile up over the chat: how many there are, their combined speed down (↓) and up (↑), and how many are paused, finished or stopped.

- **Show all** opens every transfer with its own bar and buttons. **Show less** goes back to the one line.
- **Hide** clears the bars away. Only a small button stays, such as **Show 4 transfers**. Press it to bring them back.
- **`/transfers`** does the same from the keyboard: it hides the bars, a single one too, or brings them back.

This only changes what you see: the transfers carry on. Once everything running has ended, the next transfer shows as usual, so you can't lose the bars for good.

## The buttons

- **Pause** freezes the transfer and **Resume** lets it carry on from the same point. After a long pause (several minutes) the site at the other end may drop the connection, and a command with a time limit still runs out of time.
- **Cancel** ends that one transfer. A command with more to do goes on to the next file, or tries again if it was written to.
- **Stop all** ends the whole command Claude is running, with everything it still had to do. It is there only for commands Claude started.

Cancel and Stop all ask once more first. Claude is told that you did it on purpose, so it does not start the transfer again.

## What it covers

- Anything a command run by Claude sends or receives: `curl`, `wget`, `git clone`/`pull`/`push`, `npm`, `pip` and `brew` installs, `gh` downloads, `rsync`, `scp`, and scripts of your own.
- Every `gh release upload` on this Mac, whoever started it, with its place in the set (file 2 of 3).

It shows a percentage when the full size can be known: release uploads, files sent with `curl`, `gh release download` with `-R`, and plain `curl` or `wget` downloads. Installs, `git` and scripts don't say how much is coming, so those show a moving bar with the MB so far.

It does not see files moved by the Claude app itself (attachments, connectors such as Google Drive) or by a browser. Very small transfers, under about 0.5 MB (3 MB for programs it doesn't know), are left out.

## How it works

Every 1.5 seconds the mod asks macOS how many bytes each command has moved (`nettop`) and which file it has open (`lsof`). Network overhead is about 3% on top of the file, so some figures are estimates, held at 99% until the command itself finishes.

To learn the full size of a download it asks the same site once, or GitHub through `gh`. It does not ask when the command carries a sign-in, a header or anything else private. The buttons use the signals every program obeys (STOP, CONT, TERM), after checking that the process is still the same one. Nothing else is sent anywhere, nothing is saved, and only a file name, site, repo or program name is ever shown, never the rest of a command.

macOS only. Elsewhere it shows nothing.
