/* Fixture Pulse 24/7 — Woodstock Pitch Booking
   Static site. Data comes from data/fixtures.json (built from the
   Sittingbourne Youth workbook). Manual bookings are shared through
   Supabase (source of truth); this browser's localStorage keeps a
   fallback copy so the form still works offline. U16 Red is always
   excluded. */
(function () {
  "use strict";

  var SLOT_START = 9 * 60 + 30; // 09:30
  var SLOT_END = 15 * 60 + 30;  // 15:30 (last slot starts 15:00)
  var SLOT_MIN = 30;
  var SLOT_COUNT = (SLOT_END - SLOT_START) / SLOT_MIN; // 12
  var FIXTURE_MIN = 90; // a workbook fixture blocks its pitch for 90 minutes
  var LS_KEY = "fp-manual-bookings-v1";
  var U16_MSG = "U16 Red is excluded from the Woodstock Pitch Booking System and can't be booked.";
  var SB_URL = "https://pokrvfudgpjpbcsfsdux.supabase.co";
  var SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBva3J2ZnVkZ3BqcGJjc2ZzZHV4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0MTQ0MjcsImV4cCI6MjExMTk5MDQyN30.43hbY5j2WG3DkeMgN-olwIGIi_mIo0wpN6vwAye-T0A";
  var SB_REFRESH_MS = 30000; // re-fetch shared bookings every 30 seconds
  var sbOnline = false; // true once a Supabase round-trip has succeeded
  /* Shared password gate (a simple gate, not high security): SHA-256 of the
     shared password. To change the password, replace this with the SHA-256
     hex digest of the new one. */
  var SITE_PASSWORD_HASH = "286ccf5a462d38b59cb978feccf2e31da0b6dcdd6f43e7531b1eb40104b44910";

  var TEAMS = [
    "U7 Red", "U8 Black", "U8 Red", "U9 Yellow", "U10 Black", "U10 Blue",
    "U10 Green", "U10 Grey", "U10 Orange", "U10 Red", "U10 Yellow",
    "U10 (L) Red", "U11 Blue", "U11 Red", "U11 Yellow", "U11 (L) Red",
    "U12 Green", "U12 Red", "U12 White", "U12 Yellow", "U13 Black",
    "U13 Red", "U13 (L) Red", "U14 Black", "U14 Red", "U15 Red",
    "U18 Prem", "U18 Red", "Sittingbourne Ladies", "Sittingbourne Valley"
  ];

  /* One month-end invoice per club: youth, ladies and valley each get
     their own totals and PDF. A fixture's club comes from fixtures.json;
     a manual booking's club comes from its team name. */
  var CLUBS = [
    { id: "youth", label: "Sittingbourne Youth", org: "Sittingbourne Youth FC" },
    { id: "ladies", label: "Sittingbourne Ladies", org: "Sittingbourne Ladies FC" },
    { id: "valley", label: "Sittingbourne Valley", org: "Sittingbourne Valley FC" }
  ];
  function clubForTeam(team) {
    if (team === "Sittingbourne Ladies") return "ladies";
    if (team === "Sittingbourne Valley") return "valley";
    return "youth";
  }
  function clubById(id) {
    for (var i = 0; i < CLUBS.length; i++) if (CLUBS[i].id === id) return CLUBS[i];
    return CLUBS[0];
  }
  function selectedClub() {
    var sel = $("club-select");
    return sel && sel.value ? sel.value : "youth";
  }

  var PITCHES = [
    { n: 1, name: "Main Pitch", size: "11v11" },
    { n: 2, name: "Pitch 2", size: "9v9" },
    { n: 3, name: "Pitch 3", size: "11v11" },
    { n: 4, name: "Pitch 4", size: "7v7" },
    { n: 5, name: "Pitch 5", size: "5v5" },
    { n: 6, name: "Pitch 6", size: "3v3" }
  ];

  var data = null;          // fixtures.json contents
  var manual = [];          // manual bookings from localStorage
  var selectedDate = null;  // Date object for the board

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  function toMin(hhmm) {
    if (!hhmm) return null;
    var p = hhmm.split(":");
    return parseInt(p[0], 10) * 60 + parseInt(p[1], 10);
  }
  function fmtMin(m) {
    return String(Math.floor(m / 60)).padStart(2, "0") + ":" +
           String(m % 60).padStart(2, "0");
  }
  function iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") +
           "-" + String(d.getDate()).padStart(2, "0");
  }
  function parseISO(s) {
    var p = s.split("-");
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  }
  function fmtDateLong(d) {
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  function fmtDateShort(d) {
    return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  }
  function fmtDateShortWeek(d) {
    return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "2-digit" }).replace(",", "");
  }
  function fmtTime(d) {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  function gbp(n) { return "\u00A3" + Number(n).toFixed(2); }
  function isU16(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9]/g, "") === "u16red";
  }
  function pitchByNum(n) {
    for (var i = 0; i < PITCHES.length; i++) if (PITCHES[i].n === n) return PITCHES[i];
    return null;
  }
  function pitchLabel(n) {
    if (!n) return "To confirm";
    var p = pitchByNum(n);
    return p ? p.name : "Pitch " + n;
  }
  function rateFor(n) {
    if (data && data.ratesNet && data.ratesNet[String(n)] != null) return data.ratesNet[String(n)];
    var p = pitchByNum(n);
    return p ? { 1: 100, 2: 50, 3: 55, 4: 45, 5: 40, 6: 20 }[n] : null;
  }
  /* localStorage is only a fallback cache; Supabase is the source of truth */
  function loadManual() {
    try { manual = JSON.parse(localStorage.getItem(LS_KEY) || "[]"); }
    catch (e) { manual = []; }
    if (!Array.isArray(manual)) manual = [];
  }
  function saveManual() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(manual)); } catch (e) {}
  }

  /* ---------- Supabase (shared bookings) ---------- */
  function sbHeaders() {
    return {
      "apikey": SB_KEY,
      "Authorization": "Bearer " + SB_KEY,
      "Content-Type": "application/json"
    };
  }
  function sbRowToManual(r) {
    return {
      id: r.id, team: r.team, pitch: r.pitch, date: r.date, start: r.start,
      durationMin: r.duration_min, notes: r.notes || ""
    };
  }
  function manualToSbRow(m) {
    return {
      id: m.id, team: m.team, pitch: m.pitch, date: m.date, start: m.start,
      duration_min: m.durationMin, notes: m.notes || ""
    };
  }
  function fetchShared() {
    return fetch(SB_URL + "/rest/v1/bookings?select=*", { headers: sbHeaders() })
      .then(function (r) {
        if (!r.ok) throw new Error("Supabase " + r.status);
        return r.json();
      })
      .then(function (rows) {
        sbOnline = true;
        var server = rows.map(sbRowToManual);
        /* keep bookings created on this device while offline; they are
           re-pushed below until Supabase accepts them */
        var pending = manual.filter(function (m) { return m._pending; });
        var merged = server.concat(pending.filter(function (m) {
          return !server.some(function (s) { return s.id === m.id; });
        }));
        var changed = JSON.stringify(merged) !== JSON.stringify(manual);
        manual = merged;
        saveManual();
        pending.forEach(function (m) { pushBooking(m, true); });
        if (changed && data) {
          renderBoard();
          renderMonthEnd();
        }
      })
      .catch(function () { sbOnline = false; });
  }
  function pushBooking(m, isRetry) {
    return fetch(SB_URL + "/rest/v1/bookings", {
      method: "POST",
      headers: Object.assign({}, sbHeaders(), { "Prefer": "return=representation" }),
      body: JSON.stringify(manualToSbRow(m))
    }).then(function (r) {
      /* 409 = the row is already there (a retry after a success we missed) */
      if (!r.ok && r.status !== 409) throw new Error("Supabase " + r.status);
      sbOnline = true;
      if (m._pending) { delete m._pending; saveManual(); }
      if (!isRetry) fetchShared();
    }).catch(function () {
      /* offline: the booking stays visible on this device and is
         re-pushed on the next successful fetch */
      sbOnline = false;
      m._pending = true;
      saveManual();
    });
  }
  function deleteShared(id) {
    return fetch(SB_URL + "/rest/v1/bookings?id=eq." + encodeURIComponent(id), {
      method: "DELETE",
      headers: sbHeaders()
    }).then(function (r) {
      if (!r.ok) throw new Error("Supabase " + r.status);
      sbOnline = true;
      fetchShared();
    }).catch(function () { sbOnline = false; });
  }

  /* ---------- unified bookings ---------- */
  function allBookings() {
    var out = [];
    (data.fixtures || []).forEach(function (f) {
      out.push({
        id: f.id, date: f.date, team: f.team, manager: f.manager || "",
        size: f.size || "", pitch: f.pitch, ko: f.ko,
        startMin: toMin(f.ko), durationMin: FIXTURE_MIN,
        priceNet: f.priceNet, source: "fixture", notes: "",
        opposition: f.opposition || "", club: f.club || "youth"
      });
    });
    manual.forEach(function (m) {
      out.push({
        id: m.id, date: m.date, team: m.team, manager: "", size: "",
        pitch: m.pitch, ko: m.start, startMin: toMin(m.start),
        durationMin: m.durationMin, priceNet: rateFor(m.pitch),
        source: "manual", notes: m.notes || "", opposition: "",
        club: clubForTeam(m.team)
      });
    });
    return out;
  }
  function bookingsForDate(dateStr) {
    return allBookings().filter(function (b) { return b.date === dateStr; });
  }
  function overlaps(aStart, aDur, bStart, bDur) {
    return aStart < bStart + bDur && bStart < aStart + aDur;
  }
  function findClash(dateStr, pitch, startMin, durationMin, ignoreId) {
    var list = bookingsForDate(dateStr).filter(function (b) {
      return b.pitch === pitch && b.startMin != null && b.id !== ignoreId;
    });
    for (var i = 0; i < list.length; i++) {
      if (overlaps(startMin, durationMin, list[i].startMin, list[i].durationMin)) return list[i];
    }
    return null;
  }

  /* ---------- board ---------- */
  function comingSaturday() {
    var d = new Date();
    var add = (6 - d.getDay() + 7) % 7; // days until Saturday
    d.setDate(d.getDate() + add);
    return d;
  }
  var STRIP_DAYS = 14; // day cards shown, starting at the upcoming Saturday
  function renderDayStrip() {
    var strip = $("day-strip");
    strip.innerHTML = "";
    var start = comingSaturday();
    var selStr = iso(selectedDate);
    for (var i = 0; i < STRIP_DAYS; i++) {
      var d = new Date(start);
      d.setDate(start.getDate() + i);
      var card = document.createElement("button");
      card.type = "button";
      card.className = "day-card" + (iso(d) === selStr ? " selected" : "");
      card.setAttribute("aria-pressed", iso(d) === selStr ? "true" : "false");
      var dow = document.createElement("span");
      dow.className = "dc-dow";
      dow.textContent = d.toLocaleDateString("en-GB", { weekday: "short" }).toUpperCase();
      var num = document.createElement("span");
      num.className = "dc-num";
      num.textContent = String(d.getDate());
      var mon = document.createElement("span");
      mon.className = "dc-mon";
      mon.textContent = d.toLocaleDateString("en-GB", { month: "short" }).toUpperCase();
      card.appendChild(dow);
      card.appendChild(num);
      card.appendChild(mon);
      card.addEventListener("click", (function (day) {
        return function () {
          selectedDate = day;
          renderBoard();
        };
      })(d));
      strip.appendChild(card);
    }
  }
  function bookingCovering(pitchBookings, slotMin) {
    for (var j = 0; j < pitchBookings.length; j++) {
      var b = pitchBookings[j];
      if (b.startMin != null && slotMin >= b.startMin && slotMin < b.startMin + b.durationMin) return b;
    }
    return null;
  }
  function renderBoard() {
    var dateStr = iso(selectedDate);
    $("board-date").value = dateStr;
    $("board-day-heading").textContent =
      selectedDate.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    renderDayStrip();
    var board = $("board");
    board.innerHTML = "";
    var todays = bookingsForDate(dateStr);
    PITCHES.forEach(function (p) {
      var rate = rateFor(p.n);
      var section = document.createElement("div");
      section.className = "pitch-section";
      var head = document.createElement("div");
      head.className = "pitch-head";
      var name = document.createElement("span");
      name.className = "pitch-name";
      name.textContent = p.name;
      var pr = document.createElement("span");
      pr.className = "pitch-rate";
      pr.textContent = p.size.toUpperCase() + " \u00B7 " +
        (rate != null ? gbp(Math.round(rate * 1.2 * 100) / 100) + " INC VAT" : "Price TBC");
      head.appendChild(name);
      head.appendChild(pr);
      section.appendChild(head);
      var slots = document.createElement("div");
      slots.className = "pitch-slots";
      var pitchBookings = todays.filter(function (b) {
        return b.pitch === p.n && b.startMin != null;
      }).sort(function (a, b) { return a.startMin - b.startMin; });
      for (var i = 0; i < SLOT_COUNT; i++) {
        var slotMin = SLOT_START + i * SLOT_MIN;
        var b = bookingCovering(pitchBookings, slotMin);
        if (b) {
          var blk = document.createElement("button");
          blk.type = "button";
          blk.className = "slot booked" + (b.source === "manual" ? " manual" : "");
          var t1 = document.createElement("span");
          t1.className = "slot-team";
          t1.textContent = b.team;
          var t2 = document.createElement("span");
          t2.className = "slot-time";
          t2.textContent = fmtMin(slotMin);
          blk.appendChild(t1);
          blk.appendChild(t2);
          blk.addEventListener("click", (function (booking) {
            return function () { showDetails(booking); };
          })(b));
          slots.appendChild(blk);
        } else {
          var free = document.createElement("button");
          free.type = "button";
          free.className = "slot";
          var f1 = document.createElement("span");
          f1.className = "slot-time";
          f1.textContent = fmtMin(slotMin);
          var f2 = document.createElement("span");
          f2.className = "slot-state";
          f2.textContent = "Free";
          free.appendChild(f1);
          free.appendChild(f2);
          free.addEventListener("click", (function (pitchNum, start) {
            return function () { openBookingForm({ pitch: pitchNum, date: dateStr, start: start }); };
          })(p.n, fmtMin(slotMin)));
          slots.appendChild(free);
        }
      }
      section.appendChild(slots);
      board.appendChild(section);
    });
  }

  /* ---------- weekend list ---------- */
  function weeksInData() {
    var set = {};
    allBookings().forEach(function (b) {
      if (b.source !== "fixture") return;
      var d = parseISO(b.date);
      var sat = new Date(d);
      sat.setDate(d.getDate() - ((d.getDay() + 1) % 7)); // Saturday of that week
      set[iso(sat)] = true;
    });
    return Object.keys(set).sort();
  }
  function selectedWeekSaturday() {
    var sel = $("week-select");
    return (sel && sel.value) ? parseISO(sel.value) : comingSaturday();
  }
  function fillWeekSelect() {
    var sel = $("week-select");
    var weeks = weeksInData();
    var current = sel.value;
    sel.innerHTML = "";
    weeks.forEach(function (w) {
      var opt = document.createElement("option");
      opt.value = w;
      opt.textContent = fmtDateShortWeek(parseISO(w));
      sel.appendChild(opt);
    });
    if (weeks.length) {
      var coming = iso(comingSaturday());
      sel.value = (current && weeks.indexOf(current) !== -1) ? current
        : (weeks.indexOf(coming) !== -1 ? coming : weeks[weeks.length - 1]);
    }
  }
  function renderWeekend() {
    var sat = selectedWeekSaturday();
    var sun = new Date(sat);
    sun.setDate(sun.getDate() + 1);
    var heading = document.querySelector("#weekend h2");
    if (heading) {
      heading.textContent = (iso(sat) === iso(comingSaturday()))
        ? "This weekend at Woodstock"
        : "Week of " + fmtDateLong(sat);
    }
    var wrap = $("weekend-list");
    wrap.innerHTML = "";
    [sat, sun].forEach(function (d) {
      var group = document.createElement("div");
      group.className = "day-group";
      var h = document.createElement("h3");
      h.textContent = fmtDateLong(d);
      group.appendChild(h);
      var list = bookingsForDate(iso(d)).filter(function (b) { return b.source === "fixture"; })
        .sort(function (a, b) {
          if (a.pitch !== b.pitch) return (a.pitch || 99) - (b.pitch || 99);
          return (a.startMin == null ? 9999 : a.startMin) - (b.startMin == null ? 9999 : b.startMin);
        });
      if (!list.length) {
        var none = document.createElement("p");
        none.className = "no-fixtures";
        none.textContent = "No fixtures.";
        group.appendChild(none);
      }
      list.forEach(function (b) {
        var row = document.createElement("div");
        row.className = "fixture-row";
        var ko = document.createElement("span");
        ko.className = "ko";
        ko.textContent = b.ko || "TBC";
        var team = document.createElement("span");
        team.className = "team";
        team.textContent = (b.club === "first-team" && b.opposition)
          ? "Sittingbourne vs " + b.opposition
          : b.team;
        var pitch = document.createElement("span");
        pitch.className = "pitch";
        pitch.textContent = pitchLabel(b.pitch);
        var meta = document.createElement("span");
        meta.className = "meta";
        var bits = [];
        if (b.size) bits.push(b.size);
        if (b.manager && b.club !== "first-team") bits.push(b.manager);
        meta.textContent = bits.join("  ·  ");
        row.appendChild(ko);
        row.appendChild(team);
        row.appendChild(pitch);
        row.appendChild(meta);
        group.appendChild(row);
      });
      wrap.appendChild(group);
    });
  }

  /* ---------- month-end ---------- */
  function monthsInData(club) {
    var set = {};
    allBookings().forEach(function (b) { if (b.club === club) set[b.date.slice(0, 7)] = true; });
    return Object.keys(set).sort();
  }
  function monthRows(yearMonth, club) {
    var rows = allBookings().filter(function (b) {
      return b.club === club && b.date.slice(0, 7) === yearMonth && b.ko != null;
    }).sort(function (a, b) {
      return (a.date + (a.ko || "")).localeCompare(b.date + (b.ko || ""));
    });
    return rows;
  }
  function renderMonthEnd() {
    var csel = $("club-select");
    if (csel && !csel.options.length) {
      CLUBS.forEach(function (c) {
        var o = document.createElement("option");
        o.value = c.id;
        o.textContent = c.label;
        csel.appendChild(o);
      });
    }
    var sel = $("month-select");
    var months = monthsInData(selectedClub());
    var current = sel.value;
    sel.innerHTML = "";
    months.forEach(function (m) {
      var opt = document.createElement("option");
      opt.value = m;
      var parts = m.split("-");
      var d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, 1);
      opt.textContent = d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
      sel.appendChild(opt);
    });
    if (months.length) {
      var nowYm = iso(new Date()).slice(0, 7);
      sel.value = (current && months.indexOf(current) !== -1) ? current
        : (months.indexOf(nowYm) !== -1 ? nowYm : months[months.length - 1]);
    }
    renderMonthTable();
  }
  function renderMonthTable() {
    var ym = $("month-select").value;
    var club = selectedClub();
    var wrap = $("month-summary");
    wrap.innerHTML = "";
    if (!ym) { wrap.textContent = "No bookings."; return; }
    var rows = monthRows(ym, club);
    var priced = rows.filter(function (r) { return r.priceNet != null; });
    var unpriced = rows.filter(function (r) { return r.priceNet == null; });
    var table = document.createElement("table");
    table.className = "summary";
    var thead = document.createElement("thead");
    thead.innerHTML = "<tr><th>Date</th><th>Kick-off</th><th>Team</th><th>Pitch</th>" +
      "<th class=\"num\">Price</th><th class=\"num\">VAT</th><th class=\"num\">Line total</th></tr>";
    table.appendChild(thead);
    var tbody = document.createElement("tbody");
    priced.forEach(function (r) {
      var vat = Math.round(r.priceNet * 0.2 * 100) / 100;
      var tr = document.createElement("tr");
      tr.innerHTML = "<td>" + fmtDateShort(parseISO(r.date)) + "</td><td>" + (r.ko || "TBC") + "</td>" +
        "<td></td><td>" + pitchLabel(r.pitch) + "</td>" +
        "<td class=\"num\">" + gbp(r.priceNet) + "</td><td class=\"num\">" + gbp(vat) + "</td>" +
        "<td class=\"num\">" + gbp(r.priceNet + vat) + "</td>";
      tr.children[2].textContent = r.team;
      tbody.appendChild(tr);
    });
    unpriced.forEach(function (r) {
      var tr = document.createElement("tr");
      tr.innerHTML = "<td>" + fmtDateShort(parseISO(r.date)) + "</td><td>" + (r.ko || "TBC") + "</td>" +
        "<td></td><td class=\"tbc\">" + pitchLabel(r.pitch) + "</td>" +
        "<td class=\"num tbc\">\u2014</td><td class=\"num tbc\">\u2014</td><td class=\"num tbc\">\u2014</td>";
      tr.children[2].textContent = r.team;
      tbody.appendChild(tr);
    });
    var net = priced.reduce(function (s, r) { return s + r.priceNet; }, 0);
    var vatTot = Math.round(net * 0.2 * 100) / 100;
    var tot = document.createElement("tr");
    tot.className = "totals";
    tot.innerHTML = "<td colspan=\"4\">Total (" + priced.length + " bookings)</td>" +
      "<td class=\"num\">" + gbp(net) + "</td><td class=\"num\">" + gbp(vatTot) + "</td>" +
      "<td class=\"num\">" + gbp(net + vatTot) + "</td>";
    tbody.appendChild(tot);
    table.appendChild(tbody);
    wrap.appendChild(table);
  }

  function downloadMonthPdf() {
    var ym = $("month-select").value;
    var club = selectedClub();
    var clubInfo = clubById(club);
    if (!ym || !window.jspdf) return;
    var parts = ym.split("-");
    var monthName = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, 1)
      .toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    var rows = monthRows(ym, club);
    var priced = rows.filter(function (r) { return r.priceNet != null; });
    var unpriced = rows.filter(function (r) { return r.priceNet == null; });
    var build = function (logo) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    var titleY = 18, subY = 25, tableY = 31;
    if (logo) {
      doc.addImage(logo, "PNG", 14, 8, 55, 9.8);
      titleY = 28; subY = 35; tableY = 41;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Woodstock Pitch Hire \u2014 " + clubInfo.label + " \u2014 " + monthName, 14, titleY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(clubInfo.org, 14, subY);
    var body = priced.map(function (r) {
      var vat = Math.round(r.priceNet * 0.2 * 100) / 100;
      return [fmtDateShort(parseISO(r.date)), r.ko || "TBC", r.team,
        pitchLabel(r.pitch), gbp(r.priceNet), gbp(vat), gbp(r.priceNet + vat)];
    });
    unpriced.forEach(function (r) {
      body.push([fmtDateShort(parseISO(r.date)), r.ko || "TBC", r.team, pitchLabel(r.pitch), "\u2014", "\u2014", "\u2014"]);
    });
    doc.autoTable({
      startY: tableY,
      head: [["Date", "Kick-off", "Team", "Pitch", "Price", "VAT", "Line total"]],
      body: body,
      styles: { fontSize: 10 },
      headStyles: { fillColor: [0, 165, 255] },
      columnStyles: { 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } }
    });
    var net = priced.reduce(function (s, r) { return s + r.priceNet; }, 0);
    var vatTot = Math.round(net * 0.2 * 100) / 100;
    var y = doc.lastAutoTable.finalY + 10;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text("Net total: " + gbp(net), 14, y);
    doc.text("VAT (20%): " + gbp(vatTot), 14, y + 7);
    doc.text("Total: " + gbp(net + vatTot), 14, y + 14);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    var now = new Date();
    doc.text("Prices net, VAT at 20%. Generated " + fmtDateLong(now) + " at " + fmtTime(now) + ".", 14, y + 24);
    doc.save("woodstock-pitch-hire-" + club + "-" + ym + ".pdf");
    };
    if (window.fetch) {
      fetch("assets/logo.png").then(function (r) { return r.ok ? r.blob() : null; }).then(function (blob) {
        if (!blob) { build(null); return; }
        var fr = new FileReader();
        fr.onload = function () { build(fr.result); };
        fr.onerror = function () { build(null); };
        fr.readAsDataURL(blob);
      }).catch(function () { build(null); });
    } else {
      build(null);
    }
  }

  /* ---------- weekly list PDF (coming Saturday to Friday) ---------- */
  var WEEK_BOX_TITLES = {
    "first-team": "Sittingbourne FC \u2014 First Team",
    "ladies": "Sittingbourne Ladies",
    "valley": "Sittingbourne Valley"
  };
  function weekRow(b) {
    var team = b.team;
    if (b.club !== "youth" && b.opposition) team += " vs " + b.opposition;
    return [b.ko || "TBC", team, pitchLabel(b.pitch), b.size || "", b.manager || ""];
  }
  function sortPitchThenTime(a, b) {
    if (a.pitch !== b.pitch) return (a.pitch || 99) - (b.pitch || 99);
    return (a.startMin == null ? 9999 : a.startMin) - (b.startMin == null ? 9999 : b.startMin);
  }
  function downloadWeekPdf() {
    if (!window.jspdf) return;
    var sat = selectedWeekSaturday();
    var fri = new Date(sat);
    fri.setDate(fri.getDate() + 6);
    var rangeLabel = sat.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) +
      " \u2013 " + fri.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    var build = function (logo) {
    var doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
    var titleY = 18, subY = 25, cy = 38;
    if (logo) {
      doc.addImage(logo, "PNG", 14, 8, 55, 9.8);
      titleY = 28; subY = 35; cy = 44;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Woodstock \u2014 This Week's Fixtures", 14, titleY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.text(rangeLabel + "  |  Home fixtures at Woodstock", 14, subY);
    for (var i = 0; i < 7; i++) {
      var d = new Date(sat);
      d.setDate(d.getDate() + i);
      var list = bookingsForDate(iso(d)).filter(function (b) { return b.source === "fixture"; });
      if (!list.length) continue;
      var youth = list.filter(function (b) { return b.club === "youth"; }).sort(sortPitchThenTime);
      var others = list.filter(function (b) { return b.club !== "youth"; });
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.text(fmtDateLong(d), 14, cy);
      cy += 7;
      if (youth.length) {
        doc.autoTable({
          startY: cy,
          head: [["Kick-off", "Team", "Pitch", "Format", "Manager"]],
          body: youth.map(weekRow),
          styles: { fontSize: 10 },
          headStyles: { fillColor: [0, 165, 255] }
        });
        cy = doc.lastAutoTable.finalY + 5;
      }
      ["first-team", "ladies", "valley"].forEach(function (cid) {
        var rows = others.filter(function (b) { return b.club === cid; }).sort(sortPitchThenTime);
        if (!rows.length) return;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(WEEK_BOX_TITLES[cid], 14, cy + 1);
        doc.autoTable({
          startY: cy + 4,
          head: [["Kick-off", "Team", "Pitch", "Format", "Manager"]],
          body: rows.map(weekRow),
          styles: { fontSize: 10 },
          headStyles: { fillColor: [0, 165, 255] }
        });
        cy = doc.lastAutoTable.finalY + 5;
      });
      cy += 4;
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    var now = new Date();
    doc.text("Generated " + fmtDateLong(now) + " at " + fmtTime(now) + ".", 14, cy + 2);
    doc.save("woodstock-weekly-list-" + iso(sat) + ".pdf");
    };
    if (window.fetch) {
      fetch("assets/logo.png").then(function (r) { return r.ok ? r.blob() : null; }).then(function (blob) {
        if (!blob) { build(null); return; }
        var fr = new FileReader();
        fr.onload = function () { build(fr.result); };
        fr.onerror = function () { build(null); };
        fr.readAsDataURL(blob);
      }).catch(function () { build(null); });
    } else {
      build(null);
    }
  }

  /* ---------- modals ---------- */
  function showModal(id) { $(id).hidden = false; }
  function hideModal(id) { $(id).hidden = true; }
  function showClash(title, text) {
    $("clash-title").textContent = title;
    $("clash-text").textContent = text;
    showModal("clash-modal");
  }

  function fillTeamSelect() {
    var sel = $("f-team");
    sel.innerHTML = "";
    TEAMS.forEach(function (t) {
      var opt = document.createElement("option");
      opt.value = t;
      opt.textContent = t;
      sel.appendChild(opt);
    });
    var other = document.createElement("option");
    other.value = "__other";
    other.textContent = "Other \u2014 type a new team";
    sel.appendChild(other);
  }
  function fillPitchSelect() {
    var sel = $("f-pitch");
    sel.innerHTML = "";
    PITCHES.forEach(function (p) {
      var opt = document.createElement("option");
      opt.value = p.n;
      opt.textContent = p.name + " (" + p.size + ")";
      sel.appendChild(opt);
    });
  }
  function fillStartSelect() {
    var sel = $("f-start");
    sel.innerHTML = "";
    for (var m = SLOT_START; m < SLOT_END; m += SLOT_MIN) {
      var opt = document.createElement("option");
      opt.value = fmtMin(m);
      opt.textContent = fmtMin(m);
      sel.appendChild(opt);
    }
  }
  function updatePriceLine() {
    var n = parseInt($("f-pitch").value, 10);
    var rate = rateFor(n);
    $("f-price").textContent = rate != null
      ? "Pitch price: " + gbp(Math.round(rate * 1.2 * 100) / 100) + " (inc VAT)"
      : "Pitch price: to confirm";
  }
  function openBookingForm(prefill) {
    fillTeamSelect();
    fillPitchSelect();
    fillStartSelect();
    $("f-team-other-wrap").hidden = true;
    $("f-team-other").value = "";
    $("f-notes").value = "";
    if (prefill) {
      if (prefill.pitch) $("f-pitch").value = String(prefill.pitch);
      if (prefill.date) $("f-date").value = prefill.date;
      if (prefill.start) $("f-start").value = prefill.start;
    } else {
      $("f-date").value = iso(selectedDate);
      $("f-start").value = "10:00";
    }
    updatePriceLine();
    showModal("booking-modal");
  }
  function teamFromForm() {
    if ($("f-team").value === "__other") return $("f-team-other").value.trim();
    return $("f-team").value;
  }

  function showDetails(b) {
    $("details-title").textContent = b.team + " — " + fmtDateShort(parseISO(b.date));
    var body = $("details-body");
    body.innerHTML = "";
    var lines = [
      ["Pitch", pitchLabel(b.pitch)],
      ["Time", (b.ko || "TBC") + (b.startMin != null ? "–" + fmtMin(Math.min(b.startMin + b.durationMin, SLOT_END)) : "")],
      ["Price", b.priceNet != null ? gbp(Math.round(b.priceNet * 1.2 * 100) / 100) + " (inc VAT)" : "To confirm"]
    ];
    if (b.manager) lines.push(["Manager", b.manager]);
    if (b.size) lines.push(["Format", b.size]);
    if (b.notes) lines.push(["Notes", b.notes]);
    if (b.source === "fixture") lines.push(["Source", "Spreadsheet"]);
    lines.forEach(function (kv) {
      var p = document.createElement("p");
      var strong = document.createElement("strong");
      strong.textContent = kv[0] + ": ";
      p.appendChild(strong);
      p.appendChild(document.createTextNode(kv[1]));
      body.appendChild(p);
    });
    var cancelBtn = $("details-cancel-booking");
    if (b.source === "manual") {
      cancelBtn.hidden = false;
      cancelBtn.onclick = function () {
        manual = manual.filter(function (m) { return m.id !== b.id; });
        saveManual();
        deleteShared(b.id);
        hideModal("details-modal");
        renderBoard();
        renderMonthTable();
      };
    } else {
      cancelBtn.hidden = true;
      cancelBtn.onclick = null;
    }
    showModal("details-modal");
  }

  /* ---------- shared password gate ---------- */
  function sha256hex(str) {
    var buf = new TextEncoder().encode(str);
    return crypto.subtle.digest("SHA-256", buf).then(function (hash) {
      return Array.from(new Uint8Array(hash)).map(function (b) {
        return ("0" + b.toString(16)).slice(-2);
      }).join("");
    });
  }
  /* Stay logged in for 5 minutes of activity; after 5 minutes idle the
     password screen comes back. The timestamp lives in sessionStorage
     (per tab), so closing the tab always logs out. */
  var IDLE_MS = 5 * 60 * 1000;
  var IDLE_CHECK_MS = 30 * 1000;
  var initialised = false;
  function authTs() {
    try {
      var t = parseInt(sessionStorage.getItem("fp-auth-at") || "0", 10);
      return isNaN(t) ? 0 : t;
    } catch (e) { return 0; }
  }
  function authed() {
    var t = authTs();
    return t > 0 && (Date.now() - t) < IDLE_MS;
  }
  function bumpActivity() {
    if (!authed()) return;
    try { sessionStorage.setItem("fp-auth-at", String(Date.now())); } catch (e) {}
  }
  /* ---------- Face ID (WebAuthn) device unlock ----------
     Optional convenience on top of the password gate: after a password
     login the user can enrol this device, and later logins on the same
     device/browser offer a Face ID prompt instead of typing. The
     credential id lives in localStorage and there is no server, so this
     is the same trust level as the gate itself — a local unlock, not
     high-security authentication. */
  var FACEID_KEY = "fp-faceid-cred";
  var FACEID_SKIP_KEY = "fp-faceid-skip";
  function webauthnOK() {
    return !!(window.isSecureContext && window.PublicKeyCredential &&
      navigator.credentials && navigator.credentials.create && navigator.credentials.get);
  }
  function faceIdCredRaw() {
    try { return localStorage.getItem(FACEID_KEY) || ""; } catch (e) { return ""; }
  }
  function faceIdEnrolled() { return !!faceIdCredRaw(); }
  function faceIdSkipped() {
    try { return localStorage.getItem(FACEID_SKIP_KEY) === "1"; } catch (e) { return false; }
  }
  function randBytes(n) {
    var b = new Uint8Array(n);
    crypto.getRandomValues(b);
    return b;
  }
  function bytesToB64url(buf) {
    var bytes = new Uint8Array(buf);
    var bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function b64urlToBytes(s) {
    s = s.replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = atob(s);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
  function unlock() {
    try { sessionStorage.setItem("fp-auth-at", String(Date.now())); } catch (e) {}
    $("gate-enrol").hidden = true;
    $("gate-main").hidden = false;
    $("gate").hidden = true;
    if (!initialised) { init(); } else { fetchShared(); }
  }
  function refreshGateAuthUI() {
    var enrolled = faceIdEnrolled() && webauthnOK();
    $("gate-faceid").hidden = !enrolled;
    $("gate-or").hidden = !enrolled;
    $("gate-faceid-forget").hidden = !enrolled;
    $("gate-intro").textContent = enrolled
      ? "Use Face ID or the shared password to continue."
      : "Enter the shared password to continue.";
    var enter = $("gate-enter");
    enter.classList.toggle("btn-primary", !enrolled);
    enter.classList.toggle("btn-ghost", enrolled);
  }
  function tryFaceId() {
    if (!webauthnOK() || !faceIdEnrolled()) return;
    navigator.credentials.get({
      publicKey: {
        challenge: randBytes(32),
        rpId: location.hostname,
        allowCredentials: [{ type: "public-key", id: b64urlToBytes(faceIdCredRaw()) }],
        userVerification: "required",
        timeout: 60000
      }
    }).then(function () {
      unlock();
    }).catch(function () {
      $("gate-error").textContent = "Face ID didn't work \u2014 use the password instead.";
      $("gate-error").hidden = false;
    });
  }
  function afterPassword() {
    if (!webauthnOK() || faceIdEnrolled() || faceIdSkipped()) { unlock(); return; }
    var uvpa = PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable;
    if (!uvpa) { unlock(); return; }
    uvpa.call(PublicKeyCredential).then(function (ok) {
      if (!ok) { unlock(); return; }
      $("gate-main").hidden = true;
      $("gate-error").hidden = true;
      $("gate-enrol-error").hidden = true;
      $("gate-enrol").hidden = false;
    }).catch(function () { unlock(); });
  }
  function enrolFaceId() {
    navigator.credentials.create({
      publicKey: {
        challenge: randBytes(32),
        rp: { id: location.hostname, name: "Fixture Pulse Woodstock" },
        user: { id: randBytes(16), name: "woodstock", displayName: "Woodstock" },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          residentKey: "preferred",
          userVerification: "required"
        },
        timeout: 60000,
        attestation: "none"
      }
    }).then(function (cred) {
      try { localStorage.setItem(FACEID_KEY, bytesToB64url(cred.rawId)); } catch (e) {}
      unlock();
    }).catch(function () {
      var err = $("gate-enrol-error");
      err.textContent = "Face ID wasn't set up. You can try again, or carry on with the password for now.";
      err.hidden = false;
    });
  }
  function lock() {
    try { sessionStorage.removeItem("fp-auth-at"); } catch (e) {}
    $("gate-password").value = "";
    $("gate-enrol").hidden = true;
    $("gate-main").hidden = false;
    refreshGateAuthUI();
    $("gate-error").textContent = faceIdEnrolled()
      ? "Logged out after 5 minutes without activity \u2014 use Face ID or the password to get back in."
      : "Logged out after 5 minutes without activity \u2014 enter the password again.";
    $("gate-error").hidden = false;
    $("gate").hidden = false;
    if (!faceIdEnrolled()) $("gate-password").focus();
  }
  var gateWired = false;
  function initGate(show) {
    var gate = $("gate");
    if (show !== false) gate.hidden = false;
    refreshGateAuthUI();
    if (gateWired) return;
    gateWired = true;
    var tryPass = function () {
      var val = $("gate-password").value;
      if (!val) return;
      if (!window.crypto || !crypto.subtle) {
        $("gate-error").textContent = "This browser can't check the password \u2014 try another browser.";
        $("gate-error").hidden = false;
        return;
      }
      sha256hex(val).then(function (hex) {
        if (hex === SITE_PASSWORD_HASH) {
          afterPassword();
        } else {
          $("gate-error").textContent = "Wrong password \u2014 try again.";
          $("gate-error").hidden = false;
          $("gate-password").value = "";
          $("gate-password").focus();
        }
      });
    };
    $("gate-enter").addEventListener("click", tryPass);
    $("gate-password").addEventListener("keydown", function (e) {
      if (e.key === "Enter") { e.preventDefault(); tryPass(); }
    });
    var showBtn = $("gate-show");
    showBtn.addEventListener("click", function () {
      var pw = $("gate-password");
      var showing = pw.type === "text";
      pw.type = showing ? "password" : "text";
      showBtn.classList.toggle("showing", !showing);
      showBtn.setAttribute("aria-pressed", String(!showing));
      showBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
      pw.focus();
    });
    $("gate-faceid").addEventListener("click", tryFaceId);
    $("gate-faceid-forget").addEventListener("click", function () {
      try { localStorage.removeItem(FACEID_KEY); } catch (e) {}
      refreshGateAuthUI();
      $("gate-error").textContent = "Face ID removed from this device.";
      $("gate-error").hidden = false;
    });
    $("gate-enrol-yes").addEventListener("click", enrolFaceId);
    $("gate-enrol-no").addEventListener("click", function () {
      try { localStorage.setItem(FACEID_SKIP_KEY, "1"); } catch (e) {}
      unlock();
    });
    if (show !== false && !faceIdEnrolled()) $("gate-password").focus();
  }

  /* ---------- wire up ---------- */
  function init() {
    if (!authed()) { initGate(true); return; }
    initGate(false);
    $("gate").hidden = true;
    initialised = true;
    ["click", "keydown", "touchstart", "wheel"].forEach(function (ev) {
      document.addEventListener(ev, bumpActivity, { passive: true });
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden) bumpActivity();
    });
    setInterval(function () { if ($("gate").hidden && !authed()) lock(); }, IDLE_CHECK_MS);
    loadManual();
    fetchShared();
    setInterval(fetchShared, SB_REFRESH_MS);
    selectedDate = comingSaturday();
    $("board-date").addEventListener("change", function (e) {
      if (e.target.value) {
        selectedDate = parseISO(e.target.value);
        renderBoard();
      }
    });
    $("new-booking-btn").addEventListener("click", function () { openBookingForm(null); });
    $("booking-close").addEventListener("click", function () { hideModal("booking-modal"); });
    $("booking-modal").addEventListener("click", function (e) {
      if (e.target === $("booking-modal")) hideModal("booking-modal");
    });
    $("clash-ok").addEventListener("click", function () { hideModal("clash-modal"); });
    $("details-close").addEventListener("click", function () { hideModal("details-modal"); });
    $("f-team").addEventListener("change", function () {
      var other = $("f-team").value === "__other";
      $("f-team-other-wrap").hidden = !other;
      if (other) $("f-team-other").focus();
    });
    $("f-pitch").addEventListener("change", updatePriceLine);
    $("month-select").addEventListener("change", renderMonthTable);
    $("club-select").addEventListener("change", renderMonthEnd);
    $("week-select").addEventListener("change", renderWeekend);
    $("download-pdf").addEventListener("click", downloadMonthPdf);
    $("download-weekly").addEventListener("click", downloadWeekPdf);
    $("booking-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var team = teamFromForm();
      if (!team) { showClash("Cannot book", "Choose a team first."); return; }
      if (isU16(team)) { showClash("Cannot book", U16_MSG); return; }
      var pitch = parseInt($("f-pitch").value, 10);
      var dateStr = $("f-date").value;
      var start = $("f-start").value;
      var startMin = toMin(start);
      var durationMin = parseInt($("f-length").value, 10);
      if (!dateStr || startMin == null || startMin < SLOT_START ||
          startMin + durationMin > SLOT_END) {
        showClash("Cannot book", "Bookings run 09:30–15:30 in 30-minute slots.");
        return;
      }
      var clash = findClash(dateStr, pitch, startMin, durationMin, null);
      if (clash) {
        showClash("Pitch clash",
          pitchLabel(pitch) + " is already booked at " + fmtMin(clash.startMin) +
          " on " + fmtDateLong(parseISO(dateStr)) + " (" + clash.team + ").");
        return;
      }
      var booking = {
        id: "manual-" + Date.now(),
        team: team, pitch: pitch, date: dateStr, start: start,
        durationMin: durationMin, notes: $("f-notes").value.trim()
      };
      manual.push(booking);
      saveManual();
      pushBooking(booking, false);
      hideModal("booking-modal");
      selectedDate = parseISO(dateStr);
      renderBoard();
      renderMonthEnd();
    });

    fetch("data/fixtures.json").then(function (r) {
      if (!r.ok) throw new Error("fixtures.json not found");
      return r.json();
    }).then(function (json) {
      data = json;
      renderBoard();
      fillWeekSelect();
      renderWeekend();
      renderMonthEnd();
    }).catch(function () {
      $("board").innerHTML = "<p>Could not load the fixture data. " +
        "Serve this folder over HTTP (for example: python3 -m http.server) " +
        "and reload.</p>";
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
