# One on your phone or tablet (Android)

One for Android is a light version that runs inside **Termux** (a terminal app) and opens in your phone's **browser**. You can add it to the home screen like an app.

**What works:** Today, Plan, Review, all your items (tasks, decisions, conversations, notes), search, mood check-ins, and **Ziko chat** (through Claude Code on the phone). Voice input and "read aloud" use the phone browser's own speech. Your data syncs with the laptop.

**What stays on the laptop for now:** the always-on Ziko mascot, wake word, Whisper voice, webcam scanning, Chrome and screen control, scheduled jobs, and background reminders. (On the phone, items are saved and shown; there is no pop-up reminder while One is closed.)

> **Not tested on a real phone yet.** This was built and tested in a desktop Linux browser at phone size, with a stand-in for Claude Code. The Termux and Claude Code steps below follow current community guides and may need small changes. See "If something goes wrong" at the end.

---

## 1. Install the apps (once)

1. Install **F-Droid** from <https://f-droid.org>.
2. In F-Droid, install **Termux** (not the Play Store version, it is outdated).
3. In F-Droid, install **Syncthing-Fork** (this keeps your data in sync with the laptop; step 4).

## 2. Set up Ubuntu inside Termux, with Claude Code

Claude Code does not run directly in Termux, so we run everything inside a small Ubuntu. Open Termux and paste these one at a time:

```sh
pkg update && pkg upgrade -y
pkg install -y proot-distro git
termux-setup-storage            # tap Allow; this lets Termux see the phone's files
proot-distro install ubuntu
proot-distro login ubuntu --bind /storage/emulated/0:/sdcard
```

You are now inside Ubuntu (the prompt changes to `root@localhost`). Paste:

```sh
apt update && apt install -y curl git ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
curl -fsSL https://claude.ai/install.sh | bash
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc && source ~/.bashrc
claude --version
```

Then log in to Claude Code once: type `claude`, follow the on-screen steps. It shows a web link; open it in the phone browser, sign in, and paste the code back. (You need the same Claude account that you use on the laptop.) Type `/exit` when it works.

## 3. Get One and start it

Still inside Ubuntu:

```sh
git clone https://github.com/pandeyamitbiz/one.git
cd one
git checkout claude/project-thread-pw75ne      # the branch with the phone version, until it is merged
node mobile/server.mjs --sync /sdcard/One-sync
```

The terminal prints a link like `http://localhost:8787/?key=...`. Open **that whole link** in Chrome on the phone. Then Chrome menu → **Add to Home screen** (or **Install app**).

Notes:
- Keep Termux running. Android may stop it when the screen is off: in Termux, pull down the notification and tap **Acquire wakelock**, and set Termux's battery use to "Unrestricted".
- To start it again later: open Termux, then `proot-distro login ubuntu --bind /storage/emulated/0:/sdcard` and `cd one && node mobile/server.mjs`.
- To update: `cd one && git pull`.
- On a tablet it is the same. To open it from a second device on your Wi-Fi, add `--lan` and use the extra address it prints.
- The `?key=` part is a private password for this server. Do not share the link.

## 4. Sync with your laptop

How it works: each device writes its own small file `one-sync-<device>.json` into a shared folder and reads the others. Nothing is ever written by two devices, so you never get "conflicted copy" files. If you change the same item on both, the newest change wins. Items and mood check-ins are synced; chats, schedules, settings and attached files are not.

1. **Laptop:** install Syncthing (<https://syncthing.net/downloads/>) and run it. Create a folder, for example `C:\Users\you\One-sync`.
2. **Phone:** open Syncthing-Fork, add the laptop as a device (scan the QR code or paste its ID, and accept on both sides), then share a folder whose path is `/storage/emulated/0/One-sync`. Share the same folder on the laptop with the phone.
3. **Laptop One:** Settings → Backup and sync → "Phone and tablet sync folder" → choose `C:\Users\you\One-sync` → Sync now.
4. **Phone:** the `--sync /sdcard/One-sync` in step 3 already set it. You can check it in One → More → Sync with your laptop → Save and sync now.

After that both sides sync every minute, and when you open the app. Both devices must have run once for data to meet. (OneDrive also works on the laptop side, but the OneDrive Android app cannot put a folder where Termux can read it; Syncthing can.)

No Syncthing? In One → More you can **Download my data** and **Merge a file** from another device by hand.

## If something goes wrong

- **"Claude Code was not found"** (More screen): inside Ubuntu run `which claude`. If it is somewhere unusual, start with `ONE_CLAUDE_PATH=/path/to/claude node mobile/server.mjs`.
- **Claude Code will not install or run:** the project's issue [anthropics/claude-code#50270](https://github.com/anthropics/claude-code/issues/50270) tracks Android; community guides: [claude-code-android](https://github.com/ferrumclaudepilgrim/claude-code-android). Items, Plan and Review work without Claude; only Ziko chat and automatic sorting need it.
- **Node error about `node:sqlite`:** you need Node 22.13 or newer. Check `node -v`.
- **Can't see `/sdcard`:** run `termux-setup-storage` again in Termux (outside Ubuntu) and log in with the `--bind` option shown above.
- **Page says "Open the full link":** use the complete link with `?key=...` that the terminal printed (it is also saved in `~/.one/access-key`).
- **Port in use:** `node mobile/server.mjs --port 8788`.

## For developers

Source is in `src/mobile` (server, browser app) and reuses `src/main` (database, Claude bridge, Ziko's tools) and the Plan/Review logic. `npm run mobile:build` regenerates `mobile/` (committed, so the phone needs no `npm install`). The sync logic and its tests are in `src/main/sync.ts` and `tests/main/sync.test.ts`.
