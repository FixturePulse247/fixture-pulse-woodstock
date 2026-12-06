# Fixture Pulse — Woodstock Pitch Booking

A static website for booking pitches at Woodstock (Sittingbourne Youth FC).
It shows every home fixture from the Sittingbourne Youth workbook, lets you
book free slots, warns on pitch clashes, and produces a month-end pitch hire
fee summary (PDF) to send to Woodstock.

- **Booking board** — six pitches (Main Pitch 11v11, Pitch 2 9v9, Pitch 3
  11v11, Pitch 4 7v7, Pitch 5 5v5, Pitch 6 3v3), 09:30–16:00 in 30-minute
  slots. Tap a free slot to book it; a clash is refused with a "Pitch clash"
  pop-up.
- **This weekend at Woodstock** — the coming Saturday and Sunday, with
  kick-off, team, pitch, format and manager.
- **Month-end — for Woodstock** — pick any month and download a PDF fee
  summary (prices net + 20% VAT, same layout as the December 2026 mock-up).

## Rules baked in

- Red fill in the workbook = home game (included). Yellow = away (ignored).
  Anything not red is ignored.
- **U16 Red is always excluded** — it never appears in any list, and it
  cannot be booked, even typed in as a custom team.
- Pitch prices (net, +20% VAT) from Oakgold invoice 848: Pitch 1 £100,
  Pitch 2 £50, Pitch 3 £55, Pitch 4 £45, Pitch 5 £40, Pitch 6 £20.
- Fixtures with no kick-off yet show as TBC; they do not block a pitch and
  are not priced in the month-end summary.
- Manual bookings are stored in the browser's localStorage, so they live on
  the device/browser they were made in.

## Site structure (fixturepulse.co.uk, from 6 Dec 2026)

One Render static site serves the whole domain:

- `index.html` (repo root) — the Fixture Pulse landing page at
  `www.fixturepulse.co.uk`, linking to the sections below. No login gate.
- `woodstockpitchbookings/` — this booking site, at
  `www.fixturepulse.co.uk/woodstockpitchbookings`.
- `sittingbourneyouth/index.html` — the Sittingbourne Youth Fixtures page, at
  `www.fixturepulse.co.uk/sittingbourneyouth`. It is a self-contained export
  of the Muse space `u18-red-fixtures`; re-export and replace that file when
  the fixtures page changes.
- `sittingbournefcsec/index.html` — the Sittingbourne Senior Fixtures page
  (Sittingbourne FC first team), at `www.fixturepulse.co.uk/sittingbournefcsec`.
  It is a self-contained export of the Muse space `sittingbourne-fc-fixtures`
  with the shared password gate added (its own password, different from the
  youth and bookings ones); re-export and replace that file when the fixtures
  page changes, keeping the gate block, styles and script intact.

## Files

- `woodstockpitchbookings/index.html`, `woodstockpitchbookings/css/styles.css`,
  `woodstockpitchbookings/js/app.js` — the booking site.
- `assets/logo.png` — Fixture Pulse logo (also inside
  `woodstockpitchbookings/assets/`).
- `woodstockpitchbookings/data/fixtures.json` — all Woodstock home fixtures,
  generated from the workbook by `scripts/build_data.py`.
- `woodstockpitchbookings/js/jspdf.umd.min.js`,
  `woodstockpitchbookings/js/jspdf.plugin.autotable.min.js` — vendored
  jsPDF (PDF generation works offline, no CDN needed).
- `scripts/build_data.py` — rebuilds `woodstockpitchbookings/data/fixtures.json`
  from the workbook.
- `render.yaml` — Render Static Site blueprint.

## Regenerating the data when the spreadsheet changes

Ask Muse to do it, or run it yourself from this folder:

```bash
python3 scripts/build_data.py
```

That downloads the latest copy of the workbook from Google Drive (file
`1UjTmWS2-asjsEij-xBM4Ql7b5alr4RLI`) and rebuilds `data/fixtures.json`.
To use a local copy instead:

```bash
python3 scripts/build_data.py --workbook /path/to/workbook.xlsx
```

The script prints sanity checks. December 2026 must come out at 22 bookings,
net £1,085, VAT £217, total £1,302. If it does not, do not deploy — the
workbook has changed in a way the script does not understand (the script
handles the workbook's day/month-swapped date cells; see the comments in
`scripts/build_data.py`).

Note: the month-end summary reflects the workbook as it stands. It can
differ from an Oakgold invoice for the same month if fixtures were moved or
removed after the invoice was issued (for example, November 2026: the
workbook now shows 42 priced bookings, net £2,020, while Oakgold invoice 848
shows 41 lines, net £1,960 — the invoice lists U12 White on 29 Nov twice
and does not include some fixtures that were added/moved afterwards).

## Pushing to GitHub

```bash
cd fixture-pulse-woodstock-site
git remote add origin https://github.com/<your-username>/<your-repo>.git
git branch -M main
git push -u origin main
```

(If the remote already exists, skip the `git remote add` line.)

## Deploying on Render

1. Sign in to [Render](https://dashboard.render.com) and click **New +** →
   **Static Site**.
2. Connect the GitHub repo you just pushed (authorise Render on GitHub if
   asked, and pick the repo).
3. Render reads `render.yaml` from the repo: name `fixture-pulse-woodstock`,
   publish directory `.`, no build command.
4. Click **Create Static Site**. Render gives the site a
   `https://fixture-pulse-woodstock.onrender.com` address.

To update the live site later: regenerate `data/fixtures.json`, commit and
push — Render redeploys automatically.

## Running it locally

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000 — open the file directly (`file://`) will not
load `data/fixtures.json`.
