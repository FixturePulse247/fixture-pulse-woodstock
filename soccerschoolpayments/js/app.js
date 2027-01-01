/* Brickies Soccer School Payments (Ben only)
   Monthly payments at £25 per child per month, from December 2026.
   Children, sessions and attendance are read live from the register
   tables (register_children / register_sessions / register_attendance);
   payment marks live in payments_monthly. A child owes for a month if
   they attended at least one session in it. Coaches' children never owe. */
(function () {
  "use strict";

  var SB_URL = "https://pokrvfudgpjpbcsfsdux.supabase.co";
  var SB_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBva3J2ZnVkZ3BqcGJjc2ZzZHV4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY0MTQ0MjcsImV4cCI6MjExMTk5MDQyN30.43hbY5j2WG3DkeMgN-olwIGIi_mIo0wpN6vwAye-T0A";
  var FEE_PENCE = 2500;
  var FIRST_MONTH = "2026-12";

  var GROUPS = [
    { key: "coach", label: "Coaches Children" },
    { key: "nursery", label: "Nursery" },
    { key: "reception", label: "Reception" },
    { key: "yr1", label: "Year 1" },
    { key: "yr2", label: "Year 2" },
    { key: "yr3", label: "Year 3" }
  ];
  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"];

  var children = [];        // {id, name, year_group, is_coach_child}
  var sessions = [];        // ["2026-12-05", ...]
  var attendance = {};      // childId -> { "2026-12-05": true }
  var payments = {};        // childId + "|" + month -> {paid, paid_at}
  var months = [];          // ["2026-12", "2027-01", ...] up to current month
  var currentMonth = null;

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

  function displayName(name) {
    return name.replace(/\s*\([^)]*\)\s*$/, "").trim();
  }
  function surnameKey(name) {
    var parts = displayName(name).split(/\s+/);
    return (parts[parts.length - 1] + " " + parts[0]).toLowerCase();
  }
  function monthOf(iso) { return iso.slice(0, 7); }
  function monthLabel(mk) {
    return MONTH_NAMES[parseInt(mk.slice(5, 7), 10) - 1] + " " + mk.slice(0, 4);
  }
  function todayMonth() {
    var d = new Date();
    var m = String(d.getMonth() + 1); if (m.length < 2) m = "0" + m;
    return d.getFullYear() + "-" + m;
  }
  function buildMonths() {
    var out = [];
    var cur = FIRST_MONTH, last = todayMonth();
    while (cur <= last) {
      out.push(cur);
      var y = parseInt(cur.slice(0, 4), 10), m = parseInt(cur.slice(5, 7), 10) + 1;
      if (m > 12) { m = 1; y += 1; }
      cur = y + "-" + (m < 10 ? "0" + m : "" + m);
    }
    return out;
  }
  function money(pence) { return "£" + (pence / 100).toFixed(pence % 100 ? 2 : 0); }
  function fmtDay(iso) {
    var d = new Date(iso + "T12:00:00");
    return "Sat " + String(d.getDate()).padStart(2, "0") + " " +
      ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
  }

  function attendedDates(childId, mk) {
    var map = attendance[childId] || {};
    return sessions.filter(function (d) { return monthOf(d) === mk && map[d]; });
  }
  function isPaid(childId, mk) {
    var row = payments[childId + "|" + mk];
    return !!(row && row.paid);
  }
  function monthTotals(mk) {
    var due = 0, paidCount = 0;
    children.forEach(function (c) {
      if (c.is_coach_child) return;
      if (!attendedDates(c.id, mk).length) return;
      due += FEE_PENCE;
      if (isPaid(c.id, mk)) paidCount += 1;
    });
    return { due: due, collected: paidCount * FEE_PENCE, owing: due - paidCount * FEE_PENCE };
  }

  function renderMonthOptions() {
    var sel = document.getElementById("month-select");
    sel.innerHTML = "";
    months.forEach(function (mk) {
      var o = document.createElement("option");
      o.value = mk;
      o.textContent = monthLabel(mk);
      if (mk === currentMonth) o.selected = true;
      sel.appendChild(o);
    });
  }

  function render() {
    var mk = currentMonth;
    var totals = monthTotals(mk);
    var summary = document.getElementById("month-summary");
    var owingCount = (totals.due - totals.collected) / FEE_PENCE;
    summary.textContent = totals.due === 0
      ? "No payments due"
      : money(totals.collected) + " of " + money(totals.due) + " paid - " + owingCount + " owing";

    var host = document.getElementById("groups");
    host.innerHTML = "";
    GROUPS.forEach(function (g) {
      var kids = children.filter(function (c) {
        return g.key === "coach" ? c.is_coach_child : (!c.is_coach_child && c.year_group === g.key);
      });
      if (g.key === "coach") kids.sort(function (a, b) { return surnameKey(a.name) < surnameKey(b.name) ? -1 : 1; });
      if (!kids.length) return;
      var section = document.createElement("section");
      var h2 = document.createElement("h2");
      h2.textContent = g.label;
      section.appendChild(h2);
      var ul = document.createElement("ul");
      ul.className = "list";
      kids.forEach(function (c) {
        var dates = attendedDates(c.id, mk);
        var li = document.createElement("li");
        li.className = "child-row" + (dates.length && isPaid(c.id, mk) ? " on-present" : "");
        var main = document.createElement("div");
        main.className = "child-main";
        var nm = document.createElement("div");
        nm.className = "child-name";
        nm.textContent = displayName(c.name);
        main.appendChild(nm);
        var sub = document.createElement("div");
        sub.className = "pay-dates";
        sub.textContent = c.is_coach_child
          ? (dates.length ? "Attended " + dates.map(fmtDay).join(", ") : "Did not attend this month")
          : (dates.length ? "Attended " + dates.map(fmtDay).join(", ") : "Did not attend this month - nothing due");
        main.appendChild(sub);
        li.appendChild(main);

        if (c.is_coach_child) {
          var nc = document.createElement("span");
          nc.className = "no-charge";
          nc.textContent = "No charge";
          li.appendChild(nc);
        } else if (dates.length) {
          var btn = document.createElement("button");
          var paid = isPaid(c.id, mk);
          btn.className = "att-btn" + (paid ? " on" : "");
          btn.type = "button";
          btn.textContent = paid ? "Paid" : "Mark paid";
          btn.addEventListener("click", function () { togglePaid(c, mk, btn); });
          li.appendChild(btn);
        }
        ul.appendChild(li);
      });
      section.appendChild(ul);
      host.appendChild(section);
    });
    renderIncome();
  }

  function renderIncome() {
    var host = document.getElementById("income");
    var rows = months.map(function (mk) {
      var t = monthTotals(mk);
      return "<tr><td>" + monthLabel(mk) + "</td><td>" + money(t.due) + "</td><td>" +
        money(t.collected) + "</td><td class=\"owed\">" + money(t.owing) + "</td></tr>";
    }).join("");
    host.innerHTML = "<table class=\"income-table\"><tr><th>Month</th><th>Due</th><th>Paid</th><th>Owing</th></tr>" + rows + "</table>";
  }

  function togglePaid(child, mk, btn) {
    var nowPaid = !isPaid(child.id, mk);
    btn.disabled = true;
    var body = {
      child_id: child.id,
      month: mk,
      paid: nowPaid,
      paid_at: nowPaid ? new Date().toISOString() : null,
      updated_at: new Date().toISOString()
    };
    sbSend("POST", "payments_monthly?on_conflict=child_id,month", body, "resolution=merge-duplicates,return=minimal")
      .then(function () {
        payments[child.id + "|" + mk] = { paid: nowPaid, paid_at: body.paid_at };
        render();
      })
      .catch(function () {
        btn.disabled = false;
        document.getElementById("load-error").hidden = false;
      });
  }

  function load() {
    Promise.all([
      sbGet("register_children?select=id,name,year_group,is_coach_child&order=id"),
      sbGet("register_sessions?select=session_date&order=session_date"),
      sbGet("register_attendance?select=child_id,session_date,status"),
      sbGet("payments_monthly?select=child_id,month,paid,paid_at")
    ]).then(function (res) {
      children = res[0];
      sessions = res[1].map(function (s) { return s.session_date; });
      attendance = {};
      res[2].forEach(function (a) {
        if (!attendance[a.child_id]) attendance[a.child_id] = {};
        attendance[a.child_id][a.session_date] = true;
      });
      payments = {};
      res[3].forEach(function (p) { payments[p.child_id + "|" + p.month] = p; });
      months = buildMonths();
      currentMonth = months.indexOf(todayMonth()) >= 0 ? todayMonth() : months[months.length - 1];
      renderMonthOptions();
      render();
    }).catch(function () {
      document.getElementById("load-error").hidden = false;
    });
  }

  document.getElementById("month-select").addEventListener("change", function (e) {
    currentMonth = e.target.value;
    render();
  });

  load();
})();
