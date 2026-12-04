# One — your personal assistant and second brain, with Ziko

One is a Windows desktop app (Electron) for everything in your head: tasks, decisions, brain dumps, notes from conversations, files, schedules and how you feel. Its mascot and voice is **Ziko**, a little robot that animates itself based on what One is doing and how you're doing.

App id: `com.ameetpandey.one`

## What it does

| Area | What you get |
|---|---|
| **Capture** | Type or speak a dump anywhere: the Today screen, or **Ctrl+Shift+Space** from any app (small always-on-top window). Drop files on it too. |
| **AI sorting** | Ziko sorts each dump into a Task, Decision, Conversation or Note, pulls out due dates, reminders, priority, repeats, people and tags, and asks you to confirm in the Inbox. Conversation action items become tasks. Works in English, Hindi and Hinglish. |
| **Tasks** | Due dates, reminders (Windows notifications), priority, daily/weekday/weekly/monthly repeats, done/undone. |
| **Decisions** | Question, options with pros and cons, what you chose and why, a review date, and how it turned out. |
| **Conversations** | Who, when, summary, action items. |
| **Ask Ziko** | Chat (text or voice) with full create/read/update/delete over everything in One, plus your files in the folders you allow: search, read, edit, write, move and trash. Every change is logged and can be undone. |
| **Voice** | Say **“Hey Ziko”** (detected on the laptop), talk naturally, Ziko answers out loud sentence by sentence; talk over it or click it to interrupt. Follow-ups work without the wake word for a few seconds. |
| **Schedules** | Jobs Ziko runs on its own at set times (morning briefing, weekly review, tidy Downloads…), with a notification of the result. |
| **Scan** | Webcam or photo/PDF: receipts, documents, business cards, whiteboards, handwriting → a note plus tasks. |
| **Mind** | Mood, energy, stress and sleep check-ins, mood detected from your dumps, a 14-day chart and plain-language patterns. Ziko mirrors your mood. |
| **Plan** | Open tasks grouped by Overdue, Today, Tomorrow, each day this week, Later and No date. One-click *Tomorrow* / *Next week* snooze (keeps the time and moves the reminder with it). |
| **Review** | End-of-day and last-7-days review from your own data: finished, captured, decisions made, overdue, mood and sleep, plus decisions waiting for an outcome. *Write my review* has Ziko write it in the chat. |
| **Quick find (Ctrl+K)** | Search every item, jump to any page, start a focus timer, or capture a dump, from the keyboard. |
| **Focus timer** | 25-minute timer from Today, Plan or Ctrl+K. Ziko works quietly, then cheers when time is up. |
| **Getting started** | A short checklist on Today for first-time setup. Hide it any time. |
| **Safety net** | Activity log with undo, 30-day trash for items and files, daily backup to a folder (defaults to OneDrive), JSON export/import. |

## How the AI works (no API key)

One never stores an API key. Every AI call runs the **Claude Code CLI** that is installed and logged in on your laptop (`claude -p …`), so it uses your own Claude subscription:

- Sorting: `--model haiku`, no tools, JSON reply.
- Ask Ziko / schedules: `--model sonnet` with Claude Code's Read, Glob, Grep, Edit, Write, WebSearch and WebFetch tools limited to your allowed folders (`--add-dir`), plus One's own MCP server (`one`) for tasks, decisions, moods, schedules and safe file moves/trash. Shell commands are never enabled.
- Chats continue with `--resume`, so Ziko remembers the conversation.

If Claude Code isn't installed or logged in, One shows a banner and keeps working; dumps are saved and sorted later.

## Computer control (Chrome and screen)

Ziko can act for you in a Chrome window of its own ("Ziko's Chrome", its own profile, so your everyday Chrome is never touched): check your calendar, schedule meetings, read mail, fill in forms. Ask it in chat or by voice, e.g. "check my calendar for tomorrow and book 30 minutes with Priya at 4".

- **First time:** Settings → Computer control → *Open Ziko's Chrome to sign in*, then sign in to Google there. Ziko never types passwords or card numbers.
- **Reading is free.** Opening pages, reading, scrolling and typing into boxes need no permission.
- **Anything that sends, saves, books, pays, posts, invites or deletes asks first.** A card appears on top of everything with the plain-words action and a Yes / No (Ziko also says it out loud). Nothing happens until you tap Yes; no answer for 3 minutes means No.
- **Stop at once:** the red *Stop* button on the card, *Stop Ziko* in the tray menu, or **Ctrl+Alt+Esc**.
- **Activity log:** every page opened, click, typed text and approval or refusal is in Activity (🌐 🖱 ⌨ ✅ 🚫).
- **Whole screen (off by default):** Settings → *Let Ziko see my whole screen…* lets Ziko take screenshots and use mouse/keyboard in other apps (Windows). Each action asks first, with an optional "allow 5 minutes".
- Web pages are treated as data: Ziko is told never to follow instructions found in a page or email, and you see the real action on the card before it happens.

How it works: Ziko's chat gets a second MCP server (`ziko_computer`, `src/main/mcp/computer.ts`) that drives Chrome over the DevTools protocol with no extra dependencies. It reports to One through a local-only HTTP bridge (random port and secret token) which shows the card, writes the log and handles Stop. Safety rules are in `src/main/computer/safety.ts`.

## Voice, privacy and the mic

- Speech-to-text runs **locally** with Whisper (`onnx-community/whisper-base`, multilingual) in the app. The model (~150 MB) downloads once on first use and is cached.
- “Hey Ziko” is detected locally by listening for short speech segments and checking them with Whisper; nothing is sent anywhere until you say the wake word, and then only the text goes to Claude Code.
- Ziko speaks with the Windows voices. Install **Natural** voices and the **Hindi** speech pack in *Settings → Time & language → Speech* for the best sound.
- Turn the wake word off from the tray menu or Settings.

## Install (Windows)

1. Install Claude Code and log in once: open a terminal and run `claude`.
2. Download the latest **One-Setup-x.y.z.exe** from the GitHub Actions run (artifact *One-Windows-installer*) and install it.
3. One starts in the tray; it also starts with Windows (can be turned off in Settings).

## Develop

```bash
npm install
npm run dev          # run the app with hot reload
npm test             # unit tests (database, AI bridge, MCP tools, voice, Ziko, insights)
npm run typecheck
npm run test:e2e     # end-to-end test with a fake Claude Code CLI (Linux: needs xvfb; uses Playwright)
npm run dist:win     # build the Windows installer into dist/
```

Project layout:

```
src/main        Electron main process: windows, tray, hotkey, IPC, reminders, schedules, backups
  db/           SQLite (node:sqlite) with full-text search, activity log and undo
  ai/           Claude Code bridge (stream-json) and the sorting prompt
  mcp/          One's MCP server and tools (what Ziko can do)
  assistant.ts  sorting, chat, scheduled jobs, briefings and scanning
src/preload     the safe bridge between the UI and the main process
src/renderer    React UI
  ziko/         Ziko: SVG drawing, 16 expressions, hats, spring motion, auto-set states
  voice/        mic capture, voice activity detection, local Whisper, wake word, TTS, voice controller
  pages/        Today, Inbox, Ask, Tasks/Decisions/Conversations/Notes, Mind, Schedules, Scan, Files, Search, Activity, Settings
tests           unit tests and the end-to-end smoke test
```

Data lives in `%APPDATA%\One\data` (`one.db`, `files\`, `trash\`).

## On your phone or tablet

A light Android version (Today, Plan, Review, items, Ziko chat) runs in Termux and opens in the phone browser, synced with the laptop. See [docs/MOBILE.md](docs/MOBILE.md).

## Features page and quick switches

Open **Features** in the sidebar (Ctrl+/) to switch voice, Ziko's spoken replies, browser control, screen control, webcam scanning, mood tracking, reminders, notifications, schedules/briefing and daily backup on or off. Changes apply instantly and are remembered. The same switches are in the tray menu under **Features**, as icon buttons at the bottom of the sidebar, and in Ctrl+K ("turn off voice"). There is also a light/dark/match-Windows theme, and Alt+1 to Alt+5 jump between main pages.
