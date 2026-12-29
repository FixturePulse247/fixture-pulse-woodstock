#!/usr/bin/env python3
"""Build woodstockpitchbookings/data/fixtures.json for the Fixture Pulse Woodstock pitch booking site
from the Sittingbourne Youth workbook.

Source: Google Drive file 1UjTmWS2-asjsEij-xBM4Ql7b5alr4RLI
("Sittingbourne Youth 26-27 - WORING VERSION.xlsx").

Rules (as agreed with Ben):
- Only the Woodstock - Saturday / Woodstock - Sunday tabs (Woodstock venue).
- Red fill (FFFF0000) = home game, include it. Yellow = away, ignore.
  Anything not red is ignored.
- U16 Red is ALWAYS excluded, everywhere.
- Rows with no opposition, or postponed (PP), are not bookings.
  'FIXTURE' placeholder rows and 'TOURNAMENT HOME' rows ARE bookings
  (they use a pitch and Oakgold charges for them).
- Pitch comes from each team block's "Pitch" row; price from the Oakgold
  invoice 848 rates (net, +20% VAT). No pitch assigned -> "To confirm",
  unpriced.
- Date-swap quirk: some date cells are stored day/month swapped
  (e.g. stored 2026-05-12 = Sat 5 Dec 2026, stored 2026-06-12 = Sun
  6 Dec 2026, stored 2027-09-01 = Sat 9 Jan 2027). A stored datetime is
  resolved to the candidate (literal or day/month-swapped) that falls on
  the tab's weekday (Sat/Sun) inside the season window; if both do, the
  sequence/season decides. Text dates are dd/mm/yy, except Jan-2027 dates
  mistyped with year 26 (e.g. '16/01/26' = 16 Jan 2027).

Usage:
    python3 scripts/build_data.py [--workbook path.xlsx] [--out woodstockpitchbookings/data/fixtures.json]
    (default workbook: scripts/workbook-latest.xlsx if present, else it
    downloads the latest copy with the Drive CLI)
"""
import argparse
import datetime as dt
import json
import os
import subprocess
import sys
from collections import defaultdict

import openpyxl

DRIVE_FILE_ID = "1UjTmWS2-asjsEij-xBM4Ql7b5alr4RLI"
RED = "FFFF0000"
YELLOW = "FFFFFF00"
SEASON_START = dt.date(2026, 8, 1)
SEASON_END = dt.date(2027, 6, 30)
EXCLUDED_TEAMS = {"U16 Red"}

RATES_NET = {1: 100, 2: 50, 3: 55, 4: 45, 5: 40, 6: 20}
VAT_RATE = 0.20

PITCH_SIZE = {1: "11v11", 2: "9v9", 3: "11v11", 4: "7v7", 5: "5v5", 6: "3v3"}

# Fixtures that are NOT in the Youth workbook but still block a Woodstock
# pitch and must show on the booking board.
# Each carries a "club" so the month-end invoice can be generated per club:
# "youth" (Sittingbourne Youth), "ladies" (Sittingbourne FC Senior Ladies)
# and "valley" (Sittingbourne Valley FC, Sunday team). Non-youth fixtures
# are priced at the standard Oakgold pitch rates, but their totals stay in
# their own club's invoice, never in the Youth totals.
# Sources: FA Full-Time team pages, checked 4 Dec 2026.
# - Valley (Medway Area Sunday Football League): home games on Pitch 3,
#   10:30 kick-off. Sun 10 Jan 2027 vs Park Regis NEO (league). The
#   Sun 17 Jan 2027 cup game vs Caspian Tigers First that Full-Time
#   listed on 4 Dec has since been removed there - Valley are away at
#   Wigmore that day (checked 29 Dec 2026); add more here as Full-Time
#   confirms them.
# - Ladies (South East Counties Women's Football League): home games on the
#   Main Pitch, 14:00 kick-off on Sundays, at Woodstock Park.
EXTRA_FIXTURES = [
    {
        "id": "2027-01-10-Sittingbourne Valley-10:30",
        "date": "2027-01-10",
        "day": "Sun",
        "team": "Sittingbourne Valley",
        "manager": "Paul Hewish",
        "league": "Medway Area Sunday Football League",
        "size": "11v11",
        "pitch": 3,
        "ko": "10:30",
        "opposition": "Park Regis NEO",
        "venue": "W",
        "priceNet": 55,
        "club": "valley",
    },
    {
        "id": "2026-12-13-Sittingbourne Ladies-14:00",
        "date": "2026-12-13",
        "day": "Sun",
        "team": "Sittingbourne Ladies",
        "manager": "",
        "league": "South East Counties Women's Football League",
        "size": "11v11",
        "pitch": 1,
        "ko": "14:00",
        "opposition": "Park Regis",
        "venue": "W",
        "priceNet": 100,
        "club": "ladies",
    },
    {
        "id": "2027-01-10-Sittingbourne Ladies-14:00",
        "date": "2027-01-10",
        "day": "Sun",
        "team": "Sittingbourne Ladies",
        "manager": "",
        "league": "South East Counties Women's Football League",
        "size": "11v11",
        "pitch": 1,
        "ko": "14:00",
        "opposition": "Big Bear",
        "venue": "W",
        "priceNet": 100,
        "club": "ladies",
    },
    {
        "id": "2027-02-07-Sittingbourne Ladies-14:00",
        "date": "2027-02-07",
        "day": "Sun",
        "team": "Sittingbourne Ladies",
        "manager": "",
        "league": "South East Counties Women's Football League",
        "size": "11v11",
        "pitch": 1,
        "ko": "14:00",
        "opposition": "Lydd Town",
        "venue": "W",
        "priceNet": 100,
        "club": "ladies",
    },
    # Sittingbourne FC First Team home fixtures, Isthmian League South East
    # Division (Isthmian fixtures page, verified 3 Dec 2026). Home only.
    # Main Pitch, 11v11, £100 net. They block the Main Pitch on the board
    # so nothing can be double-booked over a first-team home game.
    {
        "id": "2026-12-05-Sittingbourne FC-15:00",
        "date": "2026-12-05",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Deal Town",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2026-12-12-Sittingbourne FC-15:00",
        "date": "2026-12-12",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Punjab United",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2026-12-28-Sittingbourne FC-13:00",
        "date": "2026-12-28",
        "day": "Mon",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "13:00",
        "opposition": "Sheppey United",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-01-16-Sittingbourne FC-15:00",
        "date": "2027-01-16",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Broadbridge Heath",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-01-30-Sittingbourne FC-15:00",
        "date": "2027-01-30",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Sevenoaks Town",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-02-09-Sittingbourne FC-19:45",
        "date": "2027-02-09",
        "day": "Tue",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "19:45",
        "opposition": "Erith Town",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-02-13-Sittingbourne FC-15:00",
        "date": "2027-02-13",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Horley Town",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-02-27-Sittingbourne FC-15:00",
        "date": "2027-02-27",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Crowborough Athletic",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-03-13-Sittingbourne FC-15:00",
        "date": "2027-03-13",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Herne Bay",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-03-27-Sittingbourne FC-15:00",
        "date": "2027-03-27",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Margate",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-04-03-Sittingbourne FC-15:00",
        "date": "2027-04-03",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "AFC Croydon Athletic",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
    {
        "id": "2027-04-17-Sittingbourne FC-15:00",
        "date": "2027-04-17",
        "day": "Sat",
        "team": "Sittingbourne FC",
        "manager": "Joe Anderson",
        "league": "Isthmian League South East Division",
        "size": "11v11",
        "pitch": 1,
        "ko": "15:00",
        "opposition": "Eastbourne Town",
        "venue": "W",
        "priceNet": 100,
        "club": "first-team",
    },
]


def safe_fill_rgb(cell):
    try:
        rgb = cell.fill.fgColor.rgb
        return rgb if isinstance(rgb, str) else None
    except Exception:
        return None


def parse_ko(v):
    """Return 'HH:MM' string or None."""
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    if isinstance(v, dt.time):
        return v.strftime("%H:%M")
    if isinstance(v, (int, float)):
        n = int(v)
        return "%02d:%02d" % (n // 100, n % 100)
    s = str(v).strip()
    for fmt in ("%H:%M", "%H.%M", "%I:%M %p"):
        try:
            return dt.datetime.strptime(s, fmt).time().strftime("%H:%M")
        except ValueError:
            continue
    return None


def resolve_date(raw, tab_weekday, prev_date):
    """Resolve a workbook date cell to a real date.

    tab_weekday: 5 = Saturday tab, 6 = Sunday tab (Mon=0).
    Returns a dt.date or None if it cannot be resolved.
    """
    if raw is None:
        return None
    if isinstance(raw, dt.datetime):
        raw_date = raw.date()
    elif isinstance(raw, dt.date):
        raw_date = raw
    elif isinstance(raw, str):
        s = raw.strip()
        if not s:
            return None
        d = None
        for fmt in ("%d/%m/%Y", "%d/%m/%y"):
            try:
                d = dt.datetime.strptime(s, fmt).date()
                break
            except ValueError:
                continue
        if d is None:
            return None
        # text dates are day-first as typed; Jan-2027 dates were mistyped
        # with year 26 (e.g. '16/01/26' = 16 Jan 2027)
        if d.weekday() == tab_weekday:
            return d
        d2 = d.replace(year=d.year + 1)
        if d2.weekday() == tab_weekday:
            return d2
        return None
    else:
        return None

    # datetime cell: literal or day/month-swapped candidates
    cands = []
    try:
        swapped = raw_date.replace(day=raw_date.month, month=raw_date.day)
    except ValueError:
        swapped = None
    for c in (raw_date, swapped):
        if c is None:
            continue
        if c.weekday() != tab_weekday:
            continue
        if c < SEASON_START or c > SEASON_END:
            continue
        if c not in cands:
            cands.append(c)
    if not cands:
        return None
    if len(cands) == 1:
        return cands[0]
    # both candidates fit: prefer one that keeps the block sequence ascending
    if prev_date is not None:
        after = [c for c in cands if c >= prev_date]
        if len(after) == 1:
            return after[0]
        if after:
            return min(after)
    return max(cands)


def find_blocks(ws):
    """Yield team blocks: dicts with team, manager, league, size, pitch,
    and the fixture row range."""
    cols = defaultdict(list)
    for row in ws.iter_rows():
        for c in row:
            if isinstance(c.value, str) and c.value.strip() == "Team":
                cols[c.column].append(c.row)
    blocks = []
    for col, rows in sorted(cols.items()):
        for i, trow in enumerate(sorted(rows)):
            team = ws.cell(row=trow, column=col + 1).value
            info = {"team": str(team).strip() if team else None,
                    "manager": None, "league": None, "size": None,
                    "pitch": None, "col": col, "header": None}
            header = None
            for r in range(trow, trow + 13):
                v = ws.cell(row=r, column=col).value
                if isinstance(v, str):
                    key = v.strip()
                    val = ws.cell(row=r, column=col + 1).value
                    if key == "Manager":
                        info["manager"] = str(val).strip() if val else None
                    elif key == "League":
                        info["league"] = str(val).strip() if val else None
                    elif key == "Size":
                        info["size"] = str(val).strip() if val else None
                    elif key == "Pitch":
                        info["pitch"] = str(val).strip() if val else None
                    elif key == "Date":
                        header = r
            if header is None or not info["team"]:
                continue
            end = rows[i + 1] - 1 if i + 1 < len(rows) else ws.max_row
            info["header"] = header
            info["start"] = header + 1
            info["end"] = end
            blocks.append(info)
    return blocks


def pitch_number(pitch_str):
    """'Pitch 2' -> 2, 'Main Pitch' -> 1, 'Sorts Own'/None -> None."""
    if not pitch_str:
        return None
    s = str(pitch_str).strip().lower()
    if s == "main pitch":
        return 1
    if s.startswith("pitch"):
        try:
            return int(s.replace("pitch", "").strip())
        except ValueError:
            return None
    return None


def extract(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    teams = {}
    fixtures = []
    anomalies = []
    for tab, weekday in (("Woodstock - Saturday", 5), ("Woodstock - Sunday", 6)):
        ws = wb[tab]
        for b in find_blocks(ws):
            short = b["team"].replace("Sittingbourne Youth ", "")
            pnum = pitch_number(b["pitch"])
            teams[short] = {
                "name": short,
                "manager": b["manager"],
                "league": b["league"],
                "size": b["size"],
                "pitch": pnum,
            }
            prev = None
            for r in range(b["start"], b["end"] + 1):
                dcell = ws.cell(row=r, column=b["col"])
                ocell = ws.cell(row=r, column=b["col"] + 1)
                kcell = ws.cell(row=r, column=b["col"] + 2)
                vcell = ws.cell(row=r, column=b["col"] + 3)
                opp = str(ocell.value).strip() if ocell.value is not None else ""
                fills = (safe_fill_rgb(dcell), safe_fill_rgb(ocell),
                         safe_fill_rgb(kcell))
                is_red = RED in fills
                if dcell.value is None and not opp:
                    continue
                d = resolve_date(dcell.value, weekday, prev)
                if d is not None:
                    prev = d
                if not is_red:
                    continue
                if not opp:
                    continue
                if opp.strip().upper() == "PP" or "PP" in opp.upper().split():
                    continue
                if d is None:
                    if short not in EXCLUDED_TEAMS:
                        anomalies.append(
                            f"{tab} {short} row {r}: red home row, date "
                            f"{dcell.value!r} could not be resolved")
                    continue
                ko = parse_ko(kcell.value)
                venue = str(vcell.value).strip() if vcell.value is not None else ""
                price = RATES_NET.get(pnum) if pnum else None
                fixtures.append({
                    "id": f"{d.isoformat()}-{short}-{ko or 'TBC'}",
                    "date": d.isoformat(),
                    "day": "Sat" if weekday == 5 else "Sun",
                    "team": short,
                    "manager": b["manager"],
                    "league": b["league"],
                    "size": b["size"],
                    "pitch": pnum,
                    "ko": ko,
                    "opposition": opp,
                    "venue": venue,
                    "priceNet": price,
                    "club": "youth",
                })
                if ko is None and short not in EXCLUDED_TEAMS:
                    anomalies.append(
                        f"{d.isoformat()} {short}: home fixture with no "
                        f"kick-off (shown as TBC, not priced in month-end)")
                if pnum is None and short not in EXCLUDED_TEAMS:
                    anomalies.append(
                        f"{d.isoformat()} {short}: home fixture with no "
                        f"pitch assigned (To confirm, unpriced)")
    # U16 Red is always excluded, even if it slipped through
    fixtures = [f for f in fixtures if f["team"] not in EXCLUDED_TEAMS]
    fixtures.sort(key=lambda f: (f["date"], f["ko"] or "99:99", f["pitch"] or 99,
                                 f["team"]))
    return teams, fixtures, anomalies


def month_totals(fixtures, year, month, club="youth"):
    rows = [f for f in fixtures
            if f.get("club", "youth") == club
            and f["date"].startswith(f"{year:04d}-{month:02d}")
            and f["ko"] is not None and f["priceNet"] is not None]
    net = sum(f["priceNet"] for f in rows)
    vat = round(net * VAT_RATE, 2)
    return len(rows), net, vat, round(net + vat, 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workbook", default=None)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()
    here = os.path.dirname(os.path.abspath(__file__))
    site = os.path.dirname(here)
    wb_path = args.workbook
    if not wb_path:
        local = os.path.join(here, "workbook-latest.xlsx")
        if os.path.exists(local):
            wb_path = local
        else:
            wb_path = os.path.join(here, "workbook-download.xlsx")
            print("Downloading latest workbook from Drive...")
            subprocess.run([
                "/opt/hatch/bin/hatch_gws_cli", "drive", "files", "get",
                "--params",
                '{"fileId": "%s", "alt": "media"}' % DRIVE_FILE_ID,
                "-o", wb_path], check=True)
    out_path = args.out or os.path.join(site, "woodstockpitchbookings", "data", "fixtures.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    wb = openpyxl.load_workbook(wb_path, data_only=True)
    modified = None
    teams, fixtures, anomalies = extract(wb_path)
    # Fixtures from outside the workbook (e.g. Sittingbourne Valley on
    # Pitch 3) — merged in so a workbook re-import keeps them.
    fixtures = fixtures + [dict(f) for f in EXTRA_FIXTURES]
    fixtures.sort(key=lambda f: (f["date"], f["ko"] or "99:99", f["pitch"] or 99,
                                 f["team"]))

    data = {
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(),
        "source": "Sittingbourne Youth 26-27 - WORING VERSION.xlsx (Drive %s)" % DRIVE_FILE_ID,
        "ratesNet": RATES_NET,
        "vatRate": VAT_RATE,
        "teams": [teams[k] for k in sorted(teams)
                  if k not in EXCLUDED_TEAMS],
        "fixtures": fixtures,
    }
    with open(out_path, "w") as fh:
        json.dump(data, fh, indent=2)
    print(f"Wrote {out_path}: {len(fixtures)} home fixtures, "
          f"{len(data['teams'])} teams")

    # ---- sanity checks ----
    dec_n, dec_net, dec_vat, dec_tot = month_totals(fixtures, 2026, 12)
    print(f"December 2026: {dec_n} bookings, net £{dec_net}, "
          f"VAT £{dec_vat}, total £{dec_tot}")
    print("Expected:      22 bookings, net £1085, VAT £217, total £1302")
    if (dec_n, dec_net, dec_vat, dec_tot) != (22, 1085, 217, 1302):
        print("!! DECEMBER TOTALS DO NOT MATCH — investigate before deploying")
    wk = [f for f in fixtures if f["date"] in ("2026-12-05", "2026-12-06")]
    print(f"Weekend 5-6 Dec 2026 (Woodstock): {len(wk)} fixtures "
          f"(expected 10: 4 Sat + 6 Sun)")
    for f in wk:
        print("   ", f["date"], f["ko"], f["team"], "Pitch", f["pitch"],
              "£" + str(f["priceNet"]))
    dates = sorted({f["date"] for f in fixtures})
    print(f"Season range in data: {dates[0]} .. {dates[-1]} "
          f"({len(dates)} fixture days)")
    months = sorted({d[:7] for d in dates})
    print("Months:", ", ".join(months))
    for y, m in [(2026, 9), (2026, 10), (2026, 11), (2027, 1), (2027, 2)]:
        n, net, vat, tot = month_totals(fixtures, y, m)
        print(f"  {y}-{m:02d}: {n} bookings, net £{net}, total £{tot}")
    if anomalies:
        print(f"\nAnomalies ({len(anomalies)}):")
        for a in anomalies:
            print("  -", a)


if __name__ == "__main__":
    main()
