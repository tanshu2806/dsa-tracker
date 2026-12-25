// DOM helpers, local state persistence, and progress calculations
const $ = (s) => document.querySelector(s);

const esc = (s) =>
  String(s).replace(/[&<>"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;'
  }[c]));

const iso = (d) =>
  d.getFullYear() +
  '-' +
  String(d.getMonth() + 1).padStart(2, '0') +
  '-' +
  String(d.getDate()).padStart(2, '0');

const dd = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);

let S;

const load = () => {
  try {
    S = JSON.parse(localStorage.getItem(KEY)) || {};
  } catch (e) {
    S = {};
  }
  ['done', 'flag', 'notes', 'log', 'dsMissed', 'wdPush'].forEach((k) => {
    S[k] = S[k] || {};
  });
};

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
    if (cloudReady) {
      cloudDirty = true;
      cloudRevision++;
      later();
    }
  } catch (e) {
    alert('Could not save progress: ' + e.message);
  }
};

const saveLocalOnly = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (_) {}
};

const mut = (f) => {
  load();
  f();
  save();
  render();
};

load();

const items = (d) => [
  ...d.lectures.map((l) => [d.day + ':L' + l.n, l]),
  ...d.questions.map((q, i) => [d.day + ':Q' + i, q])
];

const frac = (d) => {
  const it = items(d);
  return it.length ? it.filter((x) => S.done[x[0]]).length / it.length : 1;
};

const today = () => iso(new Date());

function hasDSCompletedOn(date) {
  const liveKey = 'live:' + date;
  if (S.done[liveKey] && (!S.log[liveKey] || S.log[liveKey] === date)) return true;
  for (const [id, val] of Object.entries(S.done)) {
    if (!val) continue;
    if ((id.startsWith('DSB') || id.startsWith('live:')) && S.log[id] === date) return true;
  }
  if (S.dsb && S.dsb.date === date && Array.isArray(S.dsb.ids)) {
    if (S.dsb.ids.some((id) => S.done[id])) return true;
  }
  return false;
}

function isStreakDayOk(d) {
  if (!d || frac(d) < 1) return false;
  if (d.date < DS_ANCHOR) return true;
  return hasDSCompletedOn(d.date);
}

function streak() {
  const ok = (date) => {
    const d = SCHEDULE.find((x) => x.date === date);
    return isStreakDayOk(d);
  };
  let t = new Date();
  let n = 0;
  if (!ok(iso(t))) t.setDate(t.getDate() - 1);
  while (ok(iso(t))) {
    n++;
    t.setDate(t.getDate() - 1);
  }
  let best = 0;
  let run = 0;
  let prev = null;
  SCHEDULE.filter((x) => ok(x.date))
    .map((x) => x.date)
    .sort()
    .forEach((d) => {
      run = prev && dd(prev, d) === 1 ? run + 1 : 1;
      prev = d;
      best = Math.max(best, run);
    });
  return [n, best];
}

let calendarMonth = new Date();
let webSelectedDate = today();

function hasDSClass(date) {
  const dt = new Date(date + 'T12:00:00');
  const dow = dt.getDay();
  if (dow === 0 || dow === 6) return true;
  if (dow !== 3) return false;
  const weeks = Math.round((dt - new Date(DS_ANCHOR + 'T12:00:00')) / 86400000 / 7);
  return weeks >= 0 && weeks % 2 === 0;
}

const DS_BACKLOG_TOTAL = 35;

const DS_BACKLOG = Array.from({ length: DS_BACKLOG_TOTAL }, (_, i) => {
  const n = i + 1;
  return {
    id: 'DSB' + n,
    n,
    t: `Backlog Lecture ${n}`,
    d: 'Sep 6 – Dec 13',
    m: 120
  };
});

function getDSBacklog() {
  const T = today();
  const list = [...DS_BACKLOG];
  if (T <= DS_ANCHOR) return list;

  let changed = false;
  let courseN = DS_BACKLOG.length;
  const cur = new Date(DS_ANCHOR + 'T12:00:00');
  const end = new Date(T + 'T12:00:00');
  while (cur < end) {
    const date = iso(cur);
    if (hasDSClass(date)) {
      courseN++;
      if (!S.done['live:' + date] && !S.dsMissed[date]) {
        S.dsMissed[date] = true;
        changed = true;
      }
      if (S.dsMissed[date] && !(S.done['live:' + date] && (!S.log['live:' + date] || S.log['live:' + date] === date))) {
        const label = cur.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric'
        });
        list.push({
          id: 'live:' + date,
          n: list.length + 1,
          courseN,
          date,
          t: `Lecture ${courseN} · Missed Live`,
          d: label,
          m: 120,
          missedLive: true
        });
      }
    }
    cur.setDate(cur.getDate() + 1);
  }
  if (changed) save();
  return list;
}

function mergeState(remote, local) {
  const out = { ...remote, ...local };
  for (const k of ['done', 'flag', 'notes', 'log', 'dsMissed', 'wdPush']) {
    out[k] = { ...(remote[k] || {}), ...(local[k] || {}) };
  }
  const localDoneCount = Object.keys(local.done || {}).length;
  const remoteDoneCount = Object.keys(remote.done || {}).length;
  if (remote.dsb && (!local.dsb || remoteDoneCount > localDoneCount || remote.dsb.date > (local.dsb.date || ''))) {
    out.dsb = remote.dsb;
  }
  return out;
}

const mm = (s) => {
  const p = s.split(':').map(Number);
  return p.length == 3 ? p[0] * 60 + p[1] + p[2] / 60 : p[0] + p[1] / 60;
};

const WI = WEB.flatMap((g, gi) =>
  g.d.map((d, i) => ({
    id: 'W' + gi + '.' + i,
    t: g.g + ' · lecture ' + (i + 1) + '/' + g.d.length,
    d,
    m: mm(d)
  }))
);

const DI = DSB.map(([id, t, d]) => ({ id, t, d, m: mm(d) }));

function getWebSchedule(nowDate = today()) {
  const byDate = new Map();
  const dates = [];
  if (!Array.isArray(WEB_PLAN) || !WEB_PLAN.length) {
    return { byDate, dates, shiftedDays: 0 };
  }

  const lectureDays = WEB_PLAN.filter((x) => !x.buffer);
  const bufferByDate = new Map(WEB_PLAN.filter((x) => x.buffer).map((x) => [x.date, x]));
  const bufferTemplate = WEB_PLAN.find((x) => x.buffer) || null;

  let lecIdx = 0;
  let carry = [];
  let shiftedDays = 0;
  let safety = 0;
  const cur = new Date(WEB_PLAN[0].date + 'T12:00:00');

  const isDoneOnOrBefore = (id, dStr) => !!S.done[id] && (!S.log[id] || S.log[id] <= dStr);

  while (lecIdx < lectureDays.length && safety++ < 650) {
    const curDate = iso(cur);
    const activeCarry = carry.filter((l) => !S.done[l.id] || (S.log[l.id] && S.log[l.id] >= curDate));

    // Sundays are fixed buffer days; lecture content hops over Sunday without shifting buffer days.
    if (cur.getDay() === 0) {
      const bufDay = bufferByDate.get(curDate) || {
        day: bufferTemplate ? bufferTemplate.day : 0,
        date: curDate,
        buffer: true,
        extra: bufferTemplate?.extra || [],
        udemyLectures: []
      };
      byDate.set(curDate, { date: curDate, planDay: bufDay, carryLectures: activeCarry, pushed: false });
    } else {
      const p = lectureDays[lecIdx];
      const isManuallyPushed = !!(S.wdPush && S.wdPush[curDate]);
      const ls = p.udemyLectures || [];
      const doneCount = ls.filter((l) => (curDate < nowDate ? isDoneOnOrBefore(l.id, curDate) : S.done[l.id])).length;
      const shouldPush =
        (curDate < nowDate && doneCount === 0) ||
        (curDate <= nowDate && isManuallyPushed && doneCount === 0);

      if (shouldPush) {
        byDate.set(curDate, { date: curDate, planDay: null, carryLectures: [], pushed: true, nextPlanDay: p.day });
        shiftedDays++;
      } else {
        byDate.set(curDate, { date: curDate, planDay: p, carryLectures: activeCarry, pushed: false });
        lecIdx++;
        if (curDate < nowDate && doneCount < ls.length) {
          for (const l of ls) {
            if (!isDoneOnOrBefore(l.id, curDate)) {
              carry.push({ ...l, fromDay: p.day, fromDate: curDate });
            }
          }
        }
      }
    }

    dates.push(curDate);
    cur.setDate(cur.getDate() + 1);
  }

  return { byDate, dates, shiftedDays };
}

function slice(k, list, b) {
  const T = today();
  const cur = S[k];
  const hasTodayRelevance =
    cur &&
    cur.date === T &&
    Array.isArray(cur.ids) &&
    cur.ids.some((id) => !S.done[id] || S.log[id] === T);
  const allLeftDone = !list.some((x) => !S.done[x.id]);
  if (!cur || cur.date !== T || (!hasTodayRelevance && !allLeftDone)) {
    let a = [];
    let q = 0;
    for (const x of list.filter((x) => !S.done[x.id])) {
      if (a.length && q + x.m > b) break;
      a.push(x.id);
      q += x.m;
      if (q >= b) break;
    }
    S[k] = { date: T, ids: a };
    save();
  }
  return S[k].ids.map((i) => list.find((x) => x.id == i)).filter(Boolean);
}
