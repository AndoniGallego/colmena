English · [Español](README.es.md)

# Colmena

**The self-hosted workstation for coding agents.** More than remote control: many sessions, delegation, schedules and a shared library, on your own Linux box.

Colmena runs on your own Linux machine and gives you one place, on your desktop or your phone, to launch Claude Code sessions, give them work, watch what they do and answer what they ask. Nothing is exposed to the internet: you reach it through Tailscale and a PIN.

**Live demo (sample data): https://andonigallego.github.io/colmena/**

![Dashboard](docs/capturas/tablero.png)

![Dashboard on a phone](docs/capturas/celu.png)

> **Note:** The interface comes in English and Spanish (Rioplatense). It follows your browser's language; you can change it in Settings → Appearance → Language. Some server messages and the Windows app are still in Spanish.

## At a glance

- **Many sessions at once:** every Claude Code session in one dashboard, each with its state (working, waiting for you, done) and how much context it has used.
- **Permissions and questions from your phone:** approve or reject a permission, or answer a session's question, with one tap and without opening a terminal.
- **Delegate to Cursor:** a session can hand a mechanical change to a Cursor bee in a separate copy of the repo; you approve each request.
- **Library:** what your sessions produce (HTML pages, files, diagrams, meeting notes) in one place.
- **Meeting copilot:** listens to a video call through Windows Live Captions, spots the questions and answers them from your own repos, read-only.
- **Windows app:** a notch at the top of the screen with your sessions' status, where notifications and questions land.

## Why

When you run several Claude Code sessions at once, each one eventually stops to ask a question or request a permission. If you are away from your computer, everything stalls until you get back to a terminal.

Colmena puts all your sessions in one dashboard that works on desktop and phone. You see the state of each one, answer questions, approve or reject permissions and give new work to agents without opening a terminal.

## Why not just Claude Code remote control?

Claude Code's remote control lets you pick up a session from your phone or the web, and if that is all you need, it is simpler: there is nothing to install or host. Colmena starts where that ends. It is built for running many sessions at the same time and keeping them all moving: one dashboard with the state of each, their questions and permissions in one place, sessions that hand work to each other or to Cursor, tasks that start on a schedule, a shared Library for what they produce, and new sessions started from a ticket in their own copy of the repo. It runs on your machine, under your control, and you reach it only through your own private network.

## Requirements

- Linux with **user systemd** (the installer sets up services with `systemctl --user`).
- **Python 3.10 or newer** and **[uv](https://docs.astral.sh/uv/)** in the `PATH`.
- **Node 20 or newer** and **npm** (the frontend is Vue 3 with Vite).
- **[Claude Code](https://docs.anthropic.com/en/docs/claude-code)** (`claude` in the `PATH`), on the same machine.
- Optional: [Tailscale](#access-from-your-phone-tailscale) to reach it from your phone or another computer, **linger** (`loginctl enable-linger`) so the services keep running after you log out, and **[glab](https://gitlab.com/gitlab-org/cli)** to see your GitLab merge requests.

To see what you have and what is missing before installing anything:

```bash
./instalar.sh --chequear
```

It prints a table with each requirement: the version you have, or whether it is required or optional, what Colmena uses it for and how to get it. It only looks; it does not install anything. On anything other than Linux with user systemd it says so and stops.

## Install in 3 steps

1. From the Colmena folder:

   ```bash
   ./instalar.sh
   ```

   It starts with the same requirements check. If uv is missing it offers to install it with its official installer, showing the exact command first and running it only if you say yes. Anything that needs sudo or touches the system (Tailscale, system packages, linger) is only shown, never run. If a required item is still missing, it stops before touching anything.

   Then it asks for your name, a PIN (8 characters or more), which folders you work in and whether you will use it from your phone. It builds the app, saves the configuration in `data/config.toml`, installs the Claude notifications (if you say yes) and starts the `colmena-guardian` and `orquestador` services.

2. So the services keep running after you log out (once per user):

   ```bash
   loginctl enable-linger "$USER"
   ```

3. Open in your browser the address the installer shows at the end.

Options:

- `./instalar.sh --chequear` (or `uv run orquestador instalar --chequear`) only shows the requirements table.
- `./instalar.sh --ensayo` shows what it would do, without touching anything.
- `./instalar.sh --sin-servicios` leaves the units in `data/units/` and explains how to enable them by hand.
- The installer asks whether to install the andokit (the Claude rules, skills and hooks the author uses, in `kit/`); Enter skips it. `--con-kit` or `--sin-kit` decide without asking.
- You can run it again to update: Enter keeps what was already set (the PIN is not touched unless you ask to change it).
- To publish your own changes from `main` (installs hooks, builds the front end and restarts the services), run `uv run --project backend orquestador publicar --guardian`: it also restarts `colmena-guardian` and wakes up the sessions that were working. Add `--ensayo` to see the steps without running them.
- To measure a change to the Colmena harness (`kit/reglas/colmena` and the hooks read through `ANDOKIT_KIT_DIR`; **not** `kit/reglas/trabajo`, which Claude loads from `~/.claude/rules` and is the same in every condition, `preparar` and `correr` warn when it differs) against fixed tasks: `orquestador evals preparar --ref <git-ref> --nombre A` (and `B`) extracts each `kit/` as a condition, `orquestador evals correr --condiciones A,B --reps 3 [--ensayo]` runs 7 isolated `claude -p` tasks on a small fixture (`evals/fixture/`), and `orquestador evals comparar <marca>` prints the table and the pre-registered keep-or-drop verdict. Each run works in a temporary copy outside the repo with its own `git init`; only the records stay in `data/evals/`. Limitation: the run transcripts remain in `~/.claude/projects`. It spends real model budget: use `--ensayo` first.

To reach it from your phone, continue with the next section: the installer prints the `tailscale serve` commands but does not run them.

## Access from your phone (Tailscale)

Colmena always listens on `127.0.0.1` and never opens a port to the network. [Tailscale](https://tailscale.com) is a private network between your devices: only they can reach it. Colmena never runs `tailscale` on its own; you run the commands.

1. **Install Tailscale** on the machine running Colmena and on your phone (or other computer), with the **same account**. On Linux: `curl -fsSL https://tailscale.com/install.sh | sh` and then `sudo tailscale up`. On the phone, the Tailscale app from the store.
2. **Enable HTTPS on your tailnet** (once, before `tailscale serve`): in the [admin panel](https://login.tailscale.com/admin/dns), DNS section, turn on *MagicDNS* and *Enable HTTPS certificates*. Without that there are no `https://<your-machine>.<your-net>.ts.net` addresses, and they are needed for the secure cookie, the installable app and notifications.
3. **Publish Colmena inside your network** (only your devices see it):

   ```bash
   tailscale serve --bg --https=8444 http://127.0.0.1:8770
   tailscale serve --bg --https=8445 http://127.0.0.1:8771   # Library viewer
   tailscale serve status                                     # shows the two https addresses
   ```

4. **Configure Colmena:**
   - In `~/.config/orquestador/orquestador.env` set `ORQ_APP_ORIGIN` and `ORQ_VIEWER_ORIGIN` to the addresses shown by `tailscale serve status` (ports 8444 and 8445).
   - In `data/config.toml` set `tailscale_user` to your Tailscale login (the email you signed in with): this way only you get in, even if there are more people on the network.
   - `[entrada]` can be left unset (the default is `["tailscale"]`) or `modos = ["tailscale", "solo-local"]` if you want both.
5. **Restart Colmena** (`systemctl --user restart orquestador`) and open `https://<your-machine>.<your-net>.ts.net:8444` on your phone. Install it as an app (iPhone: Share, "Add to Home Screen"; Android: menu, "Install app") and accept notifications if you want them.

Important:

- **Never use `tailscale funnel`**: that does publish Colmena to the internet.
- **Set `tailscale_user`.** With it, the server requires the `Tailscale-User-Login` header and only that account gets in. If you leave it empty, the check is not applied.
- **Leave `cabecera_ip` empty until you verify** which header `tailscale serve` sends with the client's real IP (for example by looking at what arrives in a test request). If you set a wrong header, a client can spoof its IP.
- **PIN lockout.** While `cabecera_ip` is not set, all requests appear to come from the machine itself: failed PIN attempts are counted together, and several errors from one device lock out everyone for a while. Once you verify the header, set it to get per-device lockout.
- A direct `curl` to `127.0.0.1:8770` returns 403 on purpose: it lacks the identity header that only `tailscale serve` adds. To use Colmena on the same machine without Tailscale, use the `solo-local` mode (see the reference).
- If you change the machine name or the Tailscale network name, the addresses change: update `ORQ_APP_ORIGIN` and `ORQ_VIEWER_ORIGIN` and log in to the app again.
- Always enter through the `ORQ_APP_ORIGIN` address: the session cookie and the Library viewer only work with that origin.

From Windows you can do the same with Edge or Chrome (install it as an app), or use the Windows app from the next section.

## Features

### Agents

- **Claude Code sessions:** launch, resume and follow them from the dashboard, each with its state and the percentage of context used.
- **Several AIs:** Claude, Codex, Gemini and Cursor, each with its status (ready, not signed in, not installed). In Settings > AIs you see your AIs, pick the main one and a helper, and choose which AI does each job: background bee, independent reviewer, meeting summaries (Buzz), MR text and memory cleanup. You can also set a model per AI and when each one warns and compacts its context.
- **Background bees (Claude, Cursor and Codex):** a session can delegate a task to a Claude bee (in the background), a Cursor bee (`cursor-agent` for mechanical changes) or a Codex bee, in a separate copy of the repo. You approve every request and there are limits (2 at a time, 6 per hour, 45 minutes each for Cursor).
- **Wake-ups:** a session can schedule a message to itself for later, or to wake up when another session or an MR pipeline finishes. You see them on the card, change them and cancel them with one tap.
- **Requests between sessions:** a session can ask to open another tab or card, close a terminal or message another session; you approve with one tap. To pass context, the `orquestador` skill writes a brief and sends it with a tab request.

### Giving them work

- **New task from a ticket:** give a Jira key (for example `ABC-123`) and Colmena creates a worktree of the repo on its own branch and opens a session asking it to start that ticket.
- **Attach videos and files:** besides images, PDF and text, the chat takes videos (mp4, mov, webm; they are prepared on the phone before sending).
- **`@file` and `!command`:** type `@` in the chat to search the session's files; a message that starts with `!` runs as a command in the session's terminal (it asks for the write PIN).
- **Comment on the diff:** mark lines in a session's changes, write what to fix and send them to that session in a single message.
- **Changes, stage and commit:** the Changes view shows the session's diff. Stage or unstage whole files or part by part, discard a part (with confirmation), commit, undo the last commit, and recover discarded work from the Trash.
- **MRs to the session:** send a failed job or a comment thread from a GitLab MR to an open session.

### Supervise and approve

- **Session dashboard:** all live sessions. Arrange cards and tabs as you like; the order is saved and looks the same on desktop and phone.
- **Questions and permissions:** answer questions and approve or reject permissions without opening the terminal. You can also switch a session to automatic mode (it stops asking for permission to run commands or edit files); it always asks for your PIN and lasts for that session.
- **Notifications and notch:** alerts on your phone, in the bell (which keeps a history) and in the Windows app's notch when a session asks something, waits for approval or finishes.
- **Claude plan usage:** the bar shows how much of the 5-hour and 7-day limits you have used.
- **Live terminals:** see the terminals of each tab, close the ones you no longer use and, if you enable it, type into them with confirmation.

### Context and memory

- **Library:** what sessions generate (HTML pages, files, diagrams) in one place.
- **Memory:** a local index of your sessions from the last 30 days, searchable from Settings > Memory (plus Engram, if you have it).
- **Organize memories:** in Settings > Memory, review your Engram memories: pin the ones worth having at hand, mark which ones are still valid and merge old summaries into one (with a backup).
- **Resume old sessions:** the clock button finds a session from the last 30 days and reopens it in the card you choose or a new one.
- **Cleanup of old sessions:** proposes closing idle ones; it never closes anything without your confirmation.

### Tools

- **Boards, timelines and charts in the chat:** a session can answer with a kanban board, a timeline or a chart (bars, lines, pie), not just text.
- **Shared browser:** Colmena's own browser on the PC has its own view, and a service or page from a terminal can be opened in it with one button.
- **Voice dictation:** speak and the text lands in the chat, transcribed on your own machine.
- **GitLab MRs (optional):** your GitLab merge requests, only if you configure it.
- **Claude kit (optional):** rules, skills and hooks for the sessions, with a Kit view that shows whether it is up to date and fixes it with a button.
- **Windows app (optional):** a notch at the top of the screen showing session status, where you answer notifications and questions, plus an Environments window to open the notebook's Docker stores through an SSH tunnel.
- **Meeting copilot (Windows app):** listens to a video call through Windows Live Captions, spots the questions and requests, and answers them from your own repos, read-only, in a window that hides when you share your screen. Each line can be investigated, dismissed or turned into a note; the meeting is saved in the Library with a summary.
- **Export to share:** builds a clean copy of the project, without your data.

## Windows app (optional)

`windows/colmena-app/` contains a Windows app built with Tauri. You do not need it to use Colmena: it is an extra.

- **Notch:** a pill at the top center of the screen. Each cell of the honeycomb is a session, colored by its state. Click to expand: you see the sessions, answer questions (with options or free text), approve permissions and the tab request with Open or No. Notifications come out of the notch instead of the browser notification.
- **Environments:** a window that lists the Docker environments running on the notebook and opens them with a button. The app builds an SSH tunnel with their ports and opens the page in the PC's browser. It only works from the Windows app; in the browser the view is read-only.
- **Meeting copilot:** press Listen in the notch and Colmena opens Windows Live Captions and reads them. A separate, always-on-top "Meeting" window lists the questions and requests it detects; tap one to have a read-only Claude session answer it from the repos you chose. Ending closes the captions (only if Colmena opened them) and saves the meeting in the Library with the conversation and a summary. The notch and the window are hidden while you share your screen.
- It is controlled from the tray (show or hide, open Colmena, Environments, notch monitor, notebook address, start with Windows).

The first time it asks for Colmena's HTTPS address (the one in `ORQ_APP_ORIGIN`). How to build the installer, step by step: [`windows/colmena-app/COMPILAR.md`](windows/colmena-app/COMPILAR.md) (in Spanish).

## Reference

The detailed reference (manual install, entry modes, guardian, Library, voice dictation, terminals, Cursor workers, memory and more) is written in Spanish and lives in [README.es.md](README.es.md). Topics:

- [Manual install](README.es.md#instalación-a-mano)
- [Entry and modes](README.es.md#entrada-y-modos)
- [Guardian](README.es.md#guardián)
- [Library](README.es.md#biblioteca)
- [Live dashboard (SSE)](README.es.md#tablero-en-vivo-sse)
- [Voice (local dictation)](README.es.md#voz-dictado-local)
- [Terminals](README.es.md#terminales)
- [Reordering the dashboard](README.es.md#ordenar-el-tablero)
- [Resuming old sessions](README.es.md#retomar-sesiones-viejas)
- [Per-session context](README.es.md#contexto-de-cada-sesión)
- [Session cleanup](README.es.md#limpieza-de-sesiones)
- [Memory](README.es.md#memoria)
- [Notification history](README.es.md#historial-de-avisos)
- [Sharing Colmena](README.es.md#compartir-colmena)
- [Cursor worker](README.es.md#trabajador-cursor)
- [New task and tickets](README.es.md#nueva-tarea-y-tickets)
- [Diff comments](README.es.md#comentarios-del-diff)
- [MRs to the session](README.es.md#mrs-a-la-sesión)
- [Claude plan usage](README.es.md#uso-del-plan-de-claude)

## Development

```bash
uv run pytest                                   # backend
cd frontend && npx vitest run                   # frontend
cd frontend && npm run dev                      # http://127.0.0.1:5173 (proxy /api to :8770)
# http://127.0.0.1:5173/?mock=1 -> fake data, no backend
```

## Contributing

Issues and pull requests are welcome. Please run the backend and frontend tests above before sending a change.

## License

[MIT](LICENSE) © 2026 Andoni Gallego
