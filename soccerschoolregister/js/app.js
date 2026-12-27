/* Fixture Pulse — Brickies Soccer School Register (coaches' page)
   Static site. Register data is shared through Supabase (same project as
   the Woodstock pitch booking site) so every coach sees the same register
   on their own phone. Tables: register_children, register_sessions,
   register_attendance (see scripts/register_schema.sql). Attendance only —
   there is NO finance or payment information on this page.
   The Saturday 12:00 Register-to-Payments sync reads attendance from
   these tables: a child counts as attending a month if they have a
   'present' (or 'taster') row in register_attendance for a session in
   that month. */
(function () {
  "use strict";

  var SB_URL = "https://pokrvfudgpjpbcsfsdux.supabase.co";
  var SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBva3J2ZnVkZ3BqcGJjc2ZzZHV4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0MTQ0MjcsImV4cCI6MjExMTk5MDQyN30.43hbY5j2WG3DkeMgN-olwIGIi_mIo0wpN6vwAye-T0A";
  var SB_REFRESH_MS = 30000; // re-fetch shared register every 30 seconds

  /* Seed data: the 26 children and 30 Saturday sessions (2 Jan - 24 Jul
     2027) exactly as they are on the Muse Soccer School Register space.
     Used only if the Supabase tables are empty (first ever load). Names
     are stored exactly as on the Muse register; the year group is kept
     in its own column so the groups below always match. */
  var SEED_CHILDREN = [
    { name: "Ivy Jones - Our Kids (yr3)", year_group: "yr3", is_coach_child: true },
    { name: "Tommy Jones - our Kids (rec)", year_group: "reception", is_coach_child: true },
    { name: "Albie Lawrence - our kids (yr1)", year_group: "yr1", is_coach_child: true },
    { name: "Elsie - Lawrence - Our Kids (yr3)", year_group: "yr3", is_coach_child: true },
    { name: "Rowan (nurs)", year_group: "nursery", is_coach_child: false },
    { name: "Lennie (rec)", year_group: "reception", is_coach_child: false },
    { name: "Malakai (rec)", year_group: "reception", is_coach_child: false },
    { name: "Mylo (rec)", year_group: "reception", is_coach_child: false },
    { name: "Rafferty (rec)", year_group: "reception", is_coach_child: false },
    { name: "Albert (yr1)", year_group: "yr1", is_coach_child: false },
    { name: "Arthur (yr1)", year_group: "yr1", is_coach_child: false },
    { name: "David (yr1)", year_group: "yr1", is_coach_child: false },
    { name: "Gayson (yr1)", year_group: "yr1", is_coach_child: false },
    { name: "Henry (yr1)", year_group: "yr1", is_coach_child: false },
    { name: "Teddy (yr1)", year_group: "yr1", is_coach_child: false },
    { name: "Alfie (yr2)", year_group: "yr2", is_coach_child: false },
    { name: "Gabriel (yr2)", year_group: "yr2", is_coach_child: false },
    { name: "Jude (yr2)", year_group: "yr2", is_coach_child: false },
    { name: "Leonid (yr2)", year_group: "yr2", is_coach_child: false },
    { name: "Albie B - (yr3)", year_group: "yr3", is_coach_child: false },
    { name: "Ashton (yr3)", year_group: "yr3", is_coach_child: false },
    { name: "Franklin (yr3)", year_group: "yr3", is_coach_child: false },
    { name: "Archie", year_group: null, is_coach_child: false },
    { name: "Hudson", year_group: null, is_coach_child: false },
    { name: "Isla", year_group: null, is_coach_child: false },
    { name: "Mason", year_group: null, is_coach_child: false }
  ];
  var SEED_SESSIONS = [
    "2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30",
    "2027-02-06", "2027-02-13", "2027-02-20", "2027-02-27",
    "2027-03-06", "2027-03-13", "2027-03-20", "2027-03-27",
    "2027-04-03", "2027-04-10", "2027-04-17", "2027-04-24",
    "2027-05-01", "2027-05-08", "2027-05-15", "2027-05-22", "2027-05-29",
    "2027-06-05", "2027-06-12", "2027-06-19", "2027-06-26",
    "2027-07-03", "2027-07-10", "2027-07-17", "2027-07-24"
  ];

  var GROUPS = [
    { key: "coach", label: "Coaches Children" },
    { key: "nursery", label: "Nursery" },
    { key: "reception", label: "Reception" },
    { key: "yr1", label: "Year 1" },
    { key: "yr2", label: "Year 2" },
    { key: "yr3", label: "Year 3" },
    { key: "other", label: "Other" }
  ];

  var children = [];
  var sessions = [];
  var marks = {}; // child_id + "|" + session_date -> status
  var currentDate = null;
  var loadError = false;

  function $(id) { return document.getElementById(id); }

  function sbHeaders(extra) {
    var h = {
      "apikey": SB_KEY,
      "Authorization": "Bearer " + SB_KEY,
      "Content-Type": "application/json"
    };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function sbGet(path) {
    return fetch(SB_URL + "/rest/v1/" + path, { headers: sbHeaders() })
      .then(function (r) { if (!r.ok) throw new Error("GET " + path + " " + r.status); return r.json(); });
  }
  function sbSend(method, path, body, prefer) {
    return fetch(SB_URL + "/rest/v1/" + path, {
      method: method,
      headers: sbHeaders(prefer ? { "Prefer": prefer } : null),
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      if (!r.ok) return r.text().then(function (t) { throw new Error(method + " " + path + " " + r.status + " " + t); });
      return r.status === 204 ? null : r.json().catch(function () { return null; });
    });
  }

  function todayISO() {
    var d = new Date();
    var m = String(d.getMonth() + 1); if (m.length < 2) m = "0" + m;
    var day = String(d.getDate()); if (day.length < 2) day = "0" + day;
    return d.getFullYear() + "-" + m + "-" + day;
  }
  function fmtDate(iso) {
    var d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
  function groupOf(child) {
    if (child.is_coach_child) return "coach";
    return child.year_group || "other";
  }
  var YEAR_RANK = { nursery: 0, reception: 1, yr1: 2, yr2: 3, yr3: 4 };
  function byAgeThenName(a, b) {
    var ra = YEAR_RANK[a.year_group] != null ? YEAR_RANK[a.year_group] : 5;
    var rb = YEAR_RANK[b.year_group] != null ? YEAR_RANK[b.year_group] : 5;
    if (ra !== rb) return ra - rb;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  }
  /* Coaches Children group only: order by surname (the last word before
     the year tag), then by full name - keeps siblings together. */
  function surnameOf(name) {
    var base = name.replace(/\s*\([^)]*\)\s*$/, "");
    var parts = base.split(/\s+/);
    return (parts.length > 1 ? parts[parts.length - 1] : base).toLowerCase();
  }
  function bySurnameThenName(a, b) {
    var sa = surnameOf(a.name), sb = surnameOf(b.name);
    if (sa !== sb) return sa < sb ? -1 : 1;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  }
  function firstSessionOnOrAfter(isoDate) {
    for (var i = 0; i < sessions.length; i++) if (sessions[i] >= isoDate) return sessions[i];
    return null;
  }
  function tasterEligible(child, date) {
    /* Taster is only for a newly added child in their first week, and
       never for coaches' children. Seeded children have no joined_on, so
       they never get a Taster button. */
    if (!child.joined_on || child.is_coach_child) return false;
    return firstSessionOnOrAfter(child.joined_on) === date;
  }

  function seedIfEmpty() {
    var jobs = [];
    if (children.length === 0) {
      jobs.push(sbSend("POST", "register_children?on_conflict=name", SEED_CHILDREN, "resolution=ignore-duplicates,return=representation"));
    }
    if (sessions.length === 0) {
      var rows = SEED_SESSIONS.map(function (d) { return { session_date: d }; });
      jobs.push(sbSend("POST", "register_sessions?on_conflict=session_date", rows, "resolution=ignore-duplicates,return=representation"));
    }
    if (!jobs.length) return Promise.resolve(false);
    return Promise.all(jobs).then(function () { return true; });
  }

  function loadAll() {
    return Promise.all([
      sbGet("register_children?select=*&order=name"),
      sbGet("register_sessions?select=*&order=session_date"),
      sbGet("register_attendance?select=*")
    ]).then(function (res) {
      children = res[0];
      sessions = res[1].map(function (s) { return s.session_date; });
      marks = {};
      res[2].forEach(function (a) { marks[a.child_id + "|" + a.session_date] = a.status; });
      loadError = false;
      return seedIfEmpty();
    }).then(function (seeded) {
      if (seeded) return loadAll();
    }).catch(function (e) {
      loadError = true;
      render();
      throw e;
    });
  }

  var userPickedDate = false;
  function pickCurrentSession() {
    if (userPickedDate && currentDate && sessions.indexOf(currentDate) >= 0) return;
    /* Default session rolls forward every Sunday at 06:00: a Saturday
       stays on the page until 06:00 the next morning, then the page
       moves on to the following Saturday. */
    var now = new Date();
    if (now.getDay() === 0 && now.getHours() < 6) now.setDate(now.getDate() - 1);
    var m = String(now.getMonth() + 1); if (m.length < 2) m = "0" + m;
    var day = String(now.getDate()); if (day.length < 2) day = "0" + day;
    var eff = now.getFullYear() + "-" + m + "-" + day;
    currentDate = firstSessionOnOrAfter(eff) || sessions[sessions.length - 1] || null;
  }

  function render() {
    var banner = $("load-error");
    if (loadError) { banner.hidden = false; return; }
    banner.hidden = true;
    pickCurrentSession();

    var sel = $("session-select");
    sel.innerHTML = "";
    sessions.forEach(function (d) {
      var o = document.createElement("option");
      o.value = d; o.textContent = fmtDate(d);
      if (d === currentDate) o.selected = true;
      sel.appendChild(o);
    });
    var markedCount = 0;
    children.forEach(function (c) { if (marks[c.id + "|" + currentDate]) markedCount++; });
    $("session-count").textContent = currentDate ? markedCount + " of " + children.length + " in" : "";

    var wrap = $("groups");
    wrap.innerHTML = "";
    GROUPS.forEach(function (g) {
      var kids = children.filter(function (c) { return groupOf(c) === g.key; }).sort(g.key === "coach" ? bySurnameThenName : byAgeThenName);
      if (!kids.length) return;
      var sec = document.createElement("section");
      var h = document.createElement("h2");
      h.textContent = g.label;
      sec.appendChild(h);
      var ul = document.createElement("ul");
      ul.className = "list";
      kids.forEach(function (c) {
        var li = document.createElement("li");
        var st = marks[c.id + "|" + currentDate];
        li.className = "child-row" + (st === "present" ? " on-present" : st === "taster" ? " on-taster" : "");
        var name = document.createElement("span");
        name.className = "child-name";
        name.textContent = c.name;
        li.appendChild(name);
        var btns = document.createElement("span");
        btns.className = "child-btns";
        var status = marks[c.id + "|" + currentDate];
        var att = document.createElement("button");
        att.type = "button";
        att.className = "btn att-btn" + (status === "present" ? " on" : "");
        att.textContent = status === "present" ? "✓ Attended" : "Attended";
        att.addEventListener("click", function () { toggleMark(c, "present"); });
        btns.appendChild(att);
        if (tasterEligible(c, currentDate)) {
          var tas = document.createElement("button");
          tas.type = "button";
          tas.className = "btn taster-btn" + (status === "taster" ? " on" : "");
          tas.textContent = status === "taster" ? "✓ Taster" : "Taster";
          tas.addEventListener("click", function () { toggleMark(c, "taster"); });
          btns.appendChild(tas);
        }
        li.appendChild(btns);
        ul.appendChild(li);
      });
      sec.appendChild(ul);
      wrap.appendChild(sec);
    });

    fillChildSelect($("edit-select"));
    fillChildSelect($("remove-select"));
    var es = $("edit-select");
    if (es.value) {
      var chosen = children.filter(function (c) { return String(c.id) === es.value; })[0];
      if (chosen && document.activeElement !== $("edit-name")) $("edit-name").value = chosen.name;
    }
  }

  function fillChildSelect(sel) {
    var prev = sel.value;
    sel.innerHTML = "";
    var o0 = document.createElement("option");
    o0.value = ""; o0.textContent = "Choose a child…";
    sel.appendChild(o0);
    children.forEach(function (c) {
      var o = document.createElement("option");
      o.value = String(c.id); o.textContent = c.name;
      sel.appendChild(o);
    });
    if (prev) sel.value = prev;
  }

  function toggleMark(child, status) {
    var key = child.id + "|" + currentDate;
    var existing = marks[key];
    var done = function () { loadAll().then(render); };
    if (existing === status) {
      // tapping again clears the mark
      sbSend("DELETE", "register_attendance?child_id=eq." + child.id + "&session_date=eq." + currentDate)
        .then(done, done);
    } else if (existing) {
      sbSend("PATCH", "register_attendance?child_id=eq." + child.id + "&session_date=eq." + currentDate, { status: status })
        .then(done, done);
    } else {
      sbSend("POST", "register_attendance", [{ child_id: child.id, session_date: currentDate, status: status }])
        .then(done, done);
    }
  }

  function nameTaken(name, exceptId) {
    var n = name.trim().toLowerCase();
    return children.some(function (c) {
      return c.id !== exceptId && c.name.trim().toLowerCase() === n;
    });
  }
  function fullNameOk(name) {
    var parts = name.trim().split(/\s+/);
    return parts.length >= 2 && parts[0].length > 0 && parts[1].length > 0;
  }
  function msg(id, text, ok) {
    var el = $(id);
    el.textContent = text || "";
    el.className = ok ? "form-msg ok" : "form-msg err";
    el.hidden = !text;
  }

  function init() {
    $("session-select").addEventListener("change", function () {
      userPickedDate = true;
      currentDate = this.value;
      render();
    });

    $("new-add").addEventListener("click", function () {
      var first = $("new-first").value.trim();
      var sur = $("new-surname").value.trim();
      var grp = $("new-group").value;
      if (!first || !sur) { msg("new-msg", "Please enter the child's first name AND surname."); return; }
      if (!grp) { msg("new-msg", "Please choose a year group."); return; }
      var name = first + " " + sur;
      if (nameTaken(name, null)) { msg("new-msg", "Another child on the register already has that name."); return; }
      sbSend("POST", "register_children", [{
        name: name, year_group: grp, is_coach_child: false, joined_on: todayISO()
      }], "return=representation").then(function () {
        $("new-first").value = ""; $("new-surname").value = ""; $("new-group").value = "";
        msg("new-msg", "Added " + name + ".", true);
        loadAll().then(render);
      }, function () { msg("new-msg", "Could not add the child - please try again."); });
    });

    $("edit-select").addEventListener("change", function () {
      var val = this.value;
      var chosen = children.filter(function (c) { return String(c.id) === val; })[0];
      $("edit-name").value = chosen ? chosen.name : "";
      msg("edit-msg", "");
    });
    $("edit-save").addEventListener("click", function () {
      var id = parseInt($("edit-select").value, 10);
      var name = $("edit-name").value.trim();
      if (!id) { msg("edit-msg", "Choose a child first."); return; }
      if (!fullNameOk(name)) { msg("edit-msg", "Please enter the full name - first name AND surname."); return; }
      if (nameTaken(name, id)) { msg("edit-msg", "Another child on the register already has that name."); return; }
      sbSend("PATCH", "register_children?id=eq." + id, { name: name }).then(function () {
        msg("edit-msg", "Name saved.", true);
        loadAll().then(render);
      }, function () { msg("edit-msg", "Could not save the name - please try again."); });
    });

    $("remove-btn").addEventListener("click", function () {
      var id = parseInt($("remove-select").value, 10);
      if (!id) { msg("remove-msg", "Choose a child first."); return; }
      var chosen = children.filter(function (c) { return c.id === id; })[0];
      if (!chosen) return;
      if (!window.confirm("Remove " + chosen.name + " from the register?")) return;
      sbSend("DELETE", "register_children?id=eq." + id).then(function () {
        msg("remove-msg", "Removed " + chosen.name + ".", true);
        loadAll().then(render);
      }, function () { msg("remove-msg", "Could not remove the child - please try again."); });
    });

    loadAll().then(render);
    setTimeout(function () {
      if (!loadError && children.length === 0) { loadError = true; render(); }
    }, 12000);
    setInterval(function () {
      if (document.hidden) return;
      loadAll().then(render).catch(function () {});
    }, SB_REFRESH_MS);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
