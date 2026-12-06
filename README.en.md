<p align="center">
  <img src="docs/screenshots/banner-en.png" alt="ListDungeon — Todos are quests. Flashcards are skills." />
</p>

<h3 align="center">Todos are quests. Flashcards are skills.</h3>

<p align="center">
  A local-first todo and spaced-repetition app · uni-app / Vue 3 / TypeScript
  <br />
  English · <a href="README.md">简体中文</a>
</p>

## Screenshots

| Quests | Four quadrants | Task calendar |
| :---: | :---: | :---: |
| <img src="docs/screenshots/en/quest-home.png" width="240" alt="Quests" /> | <img src="docs/screenshots/en/quadrant.png" width="240" alt="Four quadrants" /> | <img src="docs/screenshots/en/calendar.png" width="240" alt="Task calendar" /> |
| **Skill library** | **Review** | **Growth** |
| <img src="docs/screenshots/en/skill-library.png" width="240" alt="Skill library" /> | <img src="docs/screenshots/en/review-answer.png" width="240" alt="Review" /> | <img src="docs/screenshots/en/growth.png" width="240" alt="Growth" /> |
| **Focus** | **Settings** | **Task editor** |
| <img src="docs/screenshots/en/focus.png" width="240" alt="Focus" /> | <img src="docs/screenshots/en/settings.png" width="240" alt="Settings" /> | <img src="docs/screenshots/en/task-editor.png" width="240" alt="Task editor" /> |

> Screenshots are from the H5 preview (390×844). 中文界面见 [中文 README](README.md)。

## Features

**Tasks**
Every task is a quest. Three difficulty tiers worth 10 / 20 / 40 XP, start and due dates, reminders, repeat rules, subtasks, tags (with their own colors), notes, and drag-to-reorder. Repeating tasks that have not started sit in Upcoming; completed rows move down automatically. Long titles, URLs, and emoji are handled.

**Four quadrants**
Sort tasks with the Eisenhower matrix: urgent and important, important but not urgent, urgent but not important, and low priority. Drag between cells, add tasks directly, or move unclassified tasks in. Quadrants are an organization layer only; they do not affect XP, stats, or review scheduling.

**Task calendar**
A month view of every task by due date, with completed tasks filed by completion date. Filter by all / to do / done, tap a day to see its tasks, and find unscheduled tasks at the bottom. Rows still support complete, undo, edit, and delete.

**Flashcards**
Decks, chapters, favorites, and a study pool. Review with swipe gestures (right = good, left = forgot, up = hard, down = skip) or button ratings. FSRS or MVP interval scheduling; daily new/review limits are calculated automatically, and new cards are picked by hand.

**Growth**
Tasks, reviews, and focus sessions share one XP and level system. The growth page shows XP sources, an activity heatmap, study-volume bars with a 7-day forecast, a personal forgetting curve, and focus statistics.

**Focus**
25 / 35 / 45 minutes or a custom countdown, plus a stopwatch mode. Passing the planned time enters flow overtime; breaks are sized from actual focus time. Switch tasks mid-round and each task is recorded separately. Ambient music, a persistent notification, and task completion are included.

**Local-first**
`plus.sqlite` on App, `sql.js + localStorage` for the H5 preview. Writes use event sourcing, deletes use tombstones, and undo uses compensating events. JSON file export and merge import are built in.

**Bilingual and themed**
Switch between Chinese and English instantly without touching task or card content. Two themes (Pixel / Modern) and two copy modes (Adventure / Plain). Plain mode hides XP and levels while still recording data.

**Reminders and built-in decks**
Local reminders use a UTS native plugin (Android AlarmManager / iOS UNUserNotificationCenter) with exact cancellation, boot re-scheduling, and deep links into the task editor. The built-in library includes 23 decks and 1,657 cards from 小林coding, addable by chapter.

## Quick start

Requires Node 24+.

```bash
cd app
npm install
npm run dev:h5      # browser preview (sql.js)
npm test            # domain rules + SQLite data layer
npm run typecheck
npm run build:h5
```

Run on a device:

```bash
npm run build:app
```

Import `app/dist/build/app` into HBuilderX and use a custom base. Before the first run:

- enable `app-plus.modules.SQLite` in `manifest.json`
- replace the placeholder with a real DCloud AppID
- keep `@dcloudio/*` at `3.0.0-5020620260917001` (compiler 5.26)

## Cloud sync (WebDAV)

Settings → Data → Cloud sync accepts a WebDAV URL (Jianguoyun: `https://dav.jianguoyun.com/dav`), account and app password. Press **Sync now** to merge with the desktop app.

- Remote layout: `listdungeon-devices.json` plus one `listdungeon-<device id>.manifest.json` / `.snapshot.json` / `.changes-<seq>.json` per device
- Incremental: only unsynced local changes are uploaded; every 50 changes or 2 MB is compacted into a snapshot
- Compatibility: the first sync imports the legacy `ListDungeon/listdungeon-sync.json`
- Sync from desktop once first, or create the `ListDungeon` folder in the cloud drive beforehand
- Optional passphrase uses the same format as desktop (PBKDF2 + AES-GCM)
- Encryption depends on runtime WebCrypto; if the app reports it is unavailable, leave the passphrase empty on both sides and sync in plain text
- Tasks, skills, reviews, focus records and notes are synced; theme preferences stay per device

## Tech stack

| Layer | Choice |
| --- | --- |
| Client | uni-app (Vue 3 + TypeScript + Vite + Pinia) |
| Local data | SQLite (`plus.sqlite` / `sql.js`), event sourcing, ULID |
| Scheduling | FSRS-6 with an MVP interval fallback |
| i18n | vue-i18n, instant Chinese / English switching |
| Reminders | UTS native plugin, Android / iOS |
| Sync | WebDAV (Jianguoyun) single-file merge with optional encryption; Spring Boot + PostgreSQL plan kept |

## Layout

```text
app/src/domain      pure TypeScript business rules
app/src/data        SQLite, repositories, commands, services, transfer
app/src/platform    platform adapters (plus.sqlite, sql.js, notifications, backup)
app/src/pages       quests, calendar, skills, review, growth, settings
app/src/i18n        Chinese and English messages
app/tests           Vitest suites
docs/               PRD, architecture, motion, i18n, verification, screenshots
```

## Docs

- [Document index](docs/README.md)
- [Product requirements (PRD, Chinese)](docs/PRD.md)
- [Technical architecture](docs/tech-architecture.md)
- [Motion guidelines](docs/motion.md)
- [Internationalization](docs/i18n.md)
- [Device verification checklist](docs/m0-device-verification.md)

## License

Code is released under the [MIT](LICENSE) license. Built-in deck content, scenery, and fonts keep their own licenses; details live under `docs/`.

---

<p align="center">
  <sub>ListDungeon · Local-first todos and spaced repetition</sub>
</p>
