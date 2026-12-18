# Daily Bible Reading

An installable, offline web app for following the daily wall-calendar reading plan with the King James Bible.
Each day has four readings: Old Testament, Psalms, Proverbs and New Testament.

## What it does

- **Today:** the day's four readings. Tap the circle to check one off, or tap the card to read it.
- **Reader:** full KJV text, with A−/A+ text size buttons. "Mark as read" moves on to the next reading.
- **Bible:** read anywhere. Pick a book, then a chapter, and move chapter to chapter. It remembers where you left off.
- **Search:** find words or phrases across the whole Bible (or just the Old or New Testament), or jump straight to a verse like `John 3:16`, `ps 23` or `1 jn 4:8`.
- **Quick search:** the magnifying glass at the top right of **Today** opens search directly. Back returns to where you came from.
- **Bookmarks:** tap any verse while reading, then **Bookmark**. Saved verses get a gold marker and are listed under **Bible → Bookmarks**. They're included in backups.
- **Calendar:** each month at a glance. Green means all read, amber means partly read, red means not read yet.
- **Catch Up:** every missed day since the start date, with what's left to read.
- **Settings:** text size, Light/Sepia/Dark colors, a daily reminder (added to the phone's calendar), start date, and backup/restore of progress.

The readings follow the calendar date, not the weekday, so the same plan works every year. February 29 is a catch-up day.
Progress is stored on the phone. The **Save backup** button in Settings writes a file you can restore later.

## Project layout

```
plan.txt              The 365-day plan, transcribed from the wall calendar
tools/build_data.py   Builds docs/data from plan.txt + the KJV source, and checks coverage
docs/                 The web app (this folder is what gets hosted; GitHub Pages serves /docs)
  index.html, styles.css, app.js
  bible.js            Free reading (books, chapters) and search
  sw.js               Offline support: saves the app and the whole Bible on the phone
  manifest.webmanifest, icons/
  data/plan.json, data/books.json, data/kjv/NN.json
```

## Changing the plan

Edit `plan.txt`, then rebuild the data. The KJV source is https://github.com/aruljohn/Bible-kjv (public domain); download and unzip it first.

```powershell
python tools/build_data.py path\to\Bible-kjv-master
```

The script reports how many times each book is covered. In the current plan the Old Testament is read once, Psalms and the New Testament twice, and Proverbs every month, with no gaps.

## Running it locally

```powershell
python -m http.server 5173 --directory docs
```

Then open http://localhost:5173.

## Installing on an Android phone

1. Host the `docs` folder on any HTTPS static host. On GitHub: **Settings → Pages → Deploy from a branch → main → /docs**.
   The app's address is then `https://<username>.github.io/<repo-name>/`.
2. On the phone, open the address in **Chrome**.
3. Tap **⋮ → Install app** (or **Add to Home screen**). The icon appears like any other app and works offline.
4. In the app, open **Settings → Daily reminder → Add to Google Calendar** to get a daily notification.

When you upload a new version, the phone picks it up the next time the app is opened with an internet connection.
