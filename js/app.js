// UI rendering, event handling, timer, and initialization
const cp = location.search.includes('compact');
if (cp) document.body.classList.add('cp');

let hasRenderedOnce = false;
let calAnimPending = false;
let lastCheckedSelector = null;
let viewDayIdx = null;
let dsShowAll = false;
let snowEnabled = (() => {
  try {
    return localStorage.getItem('dsa_cc_snow') !== '0';
  } catch (_) {
    return true;
  }
})();
let lastKnownTodayGoal = null;
let fireEngulfTimer = null;
let fireWaveTimer = null;
let fireStormTimers = [];

function streakTier(n) {
  if (n >= 100) {
    return {
      id: 'mythic',
      name: 'Mythic Gold',
      next: null,
      nextName: null,
      colors: ['#ff9d00', '#ffd700', '#7df9ff', '#ffcb33']
    };
  }
  if (n >= 30) {
    return {
      id: 'amethyst',
      name: 'Amethyst Flame',
      next: 100,
      nextName: 'Mythic Gold',
      colors: ['#9333ea', '#e879f9', '#fae8ff', '#c084fc']
    };
  }
  if (n >= 14) {
    return {
      id: 'sapphire',
      name: 'Sapphire Flame',
      next: 30,
      nextName: 'Amethyst Flame',
      colors: ['#0ea5e9', '#38bdf8', '#e0f7ff', '#1cb0f6']
    };
  }
  if (n >= 7) {
    return {
      id: 'crimson',
      name: 'Crimson Blaze',
      next: 14,
      nextName: 'Sapphire Flame',
      colors: ['#ff3b3b', '#ff8c1a', '#ffe270', '#ff5252']
    };
  }
  if (n >= 1) {
    return {
      id: 'ember',
      name: 'Ember Flame',
      next: 7,
      nextName: 'Crimson Blaze',
      colors: ['#ff7a00', '#ffb800', '#fff0a6', '#ff9600']
    };
  }
  return {
    id: 'cold',
    name: 'Dormant',
    next: 1,
    nextName: 'Ember Flame',
    colors: ['#56637a', '#70809c', '#99a7c2', '#64748b']
  };
}

let flameUid = 0;

function flameSVG(tier, cls = '') {
  const lit = tier.id !== 'cold';
  const uid = ++flameUid;
  const c1 = tier.colors?.[0] || '#ff7a00';
  const c2 = tier.colors?.[1] || '#ffb800';
  const c3 = tier.colors?.[2] || '#fff2a6';
  return `<svg class="flame-svg ${cls} ${lit ? 'is-lit' : 'is-cold'}" data-tier="${tier.id}" viewBox="0 0 64 76" aria-hidden="true">
    <defs>
      <radialGradient id="fa_${uid}" cx="50%" cy="62%" r="52%">
        <stop offset="0%" stop-color="${c2}" stop-opacity="0.48"/>
        <stop offset="55%" stop-color="${c1}" stop-opacity="0.18"/>
        <stop offset="100%" stop-color="${c1}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="fo_${uid}" x1="50%" y1="100%" x2="50%" y2="0%">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="68%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
      <linearGradient id="fm_${uid}" x1="50%" y1="100%" x2="50%" y2="0%">
        <stop offset="0%" stop-color="${c2}"/>
        <stop offset="72%" stop-color="${c2}"/>
        <stop offset="100%" stop-color="${c3}"/>
      </linearGradient>
      <linearGradient id="fc_${uid}" x1="50%" y1="100%" x2="50%" y2="0%">
        <stop offset="0%" stop-color="${c3}"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0.96"/>
      </linearGradient>
    </defs>
    ${lit ? `<ellipse class="fl-aura" cx="32" cy="48" rx="26" ry="26" fill="url(#fa_${uid})"/>` : ''}
    <path class="fl-outer" fill="url(#fo_${uid})" d="M34 6 C42 15 54 31 53 47 C52 60 44 70 32 70 C20 70 12 60 11 47 C10 34 15 24 20 20 C20 26 22 29 24 31 C25 21 29 12 34 6 Z"/>
    <path class="fl-mid" fill="url(#fm_${uid})" d="M33 21 C40 29 47 39 46 50 C45 60 40 68 32 68 C24 68 19 60 18 50 C17 42 20 36 23 33 C23.5 37 24.5 39 25.5 40 C27 32 29.5 26 33 21 Z"/>
    <path class="fl-core" fill="url(#fc_${uid})" d="M32 39 C38 45 40 53 39 58 C38 63 35.5 66 32 66 C28.5 66 26 63 25 58 C24 53 26 45 32 39 Z"/>
    ${lit ? `<circle class="fl-spark s1" cx="16" cy="20" r="2.1" fill="${c3}"/><circle class="fl-spark s2" cx="49" cy="16" r="1.7" fill="${c3}"/><circle class="fl-spark s3" cx="39" cy="8" r="1.5" fill="#ffffff"/>` : ''}
  </svg>`;
}

// Lightweight particle & full-screen fire engine
const fxParticles = [];
let fxRaf = 0;

function spawnBurst(x, y, count = 16, spread = 1, customPalette = null) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = document.getElementById('fxCanvas');
  if (!canvas) return;
  const palette = customPalette || ['#5ee0a0', '#8fb0ff', '#ffb454', '#a78bfa', '#79dce8'];
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const speed = (2.2 + Math.random() * 4.4) * spread;
    fxParticles.push({
      kind: 'spark',
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 1.4 * spread,
      size: 2.5 + Math.random() * 3.5,
      color: palette[i % palette.length],
      alpha: 1,
      decay: 0.022 + Math.random() * 0.018,
      gravity: 0.14
    });
  }
  if (!fxRaf) fxRaf = requestAnimationFrame(stepFx);
}

function spawnFireStormGust(colors, progress, w, h) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  // Diagonal sweeping storm front from bottom-left (-0.1) to top-right (1.15)
  const frontX = progress * (w + h * 0.45) - h * 0.25;
  const gustCount = 26;
  for (let i = 0; i < gustCount; i++) {
    const bandOffset = (Math.random() - 0.5) * Math.max(150, w * 0.24);
    const y = Math.random() * h;
    const x = frontX + (h - y) * 0.34 + bandOffset;
    const isTongue = i % 2 === 0;
    const speed = isTongue ? 10 + Math.random() * 14 : 15 + Math.random() * 18;
    const angle = -0.38 + (Math.random() - 0.5) * 0.42; // Sweeping right & upward
    if (isTongue) {
      fxParticles.push({
        kind: 'tongue',
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        len: 28 + Math.random() * 44,
        radius: 7 + Math.random() * 11,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.2 + Math.random() * 0.16,
        color: colors[i % colors.length],
        coreColor: colors[2] || '#fff4c2',
        alpha: 0.72 + Math.random() * 0.24,
        decay: 0.022 + Math.random() * 0.016
      });
    } else {
      fxParticles.push({
        kind: 'streak',
        x,
        y,
        prevX: x,
        prevY: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        width: 1.5 + Math.random() * 2.4,
        wobble: Math.random() * Math.PI * 2,
        color: colors[i % colors.length],
        alpha: 0.95,
        decay: 0.02 + Math.random() * 0.015
      });
    }
  }
  if (!fxRaf) fxRaf = requestAnimationFrame(stepFx);
}

function igniteBlock(el, colors, intensity = 1) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight || r.width < 10) return;

  const tongueCount = Math.round(7 * intensity);
  for (let i = 0; i < tongueCount; i++) {
    // Spawn flame tongues across top edge, bottom edge, and interior of the block
    const edgeRoll = Math.random();
    let x = r.left + Math.random() * r.width;
    let y = edgeRoll < 0.45 ? r.top + 4 : edgeRoll < 0.8 ? r.bottom - 4 : r.top + Math.random() * r.height;
    const vx = 1.6 + Math.random() * 4.2;
    const vy = -(3.4 + Math.random() * 5.2);
    fxParticles.push({
      kind: 'tongue',
      x,
      y,
      vx,
      vy,
      len: (18 + Math.random() * 24) * (intensity > 1 ? 1.15 : 0.95),
      radius: 5 + Math.random() * 7.5,
      wobble: Math.random() * Math.PI * 2,
      wobbleSpeed: 0.22 + Math.random() * 0.14,
      color: colors[i % colors.length],
      coreColor: colors[2] || '#fff4c2',
      alpha: 0.68 + Math.random() * 0.25,
      decay: 0.018 + Math.random() * 0.012
    });
  }

  const streakCount = Math.round(5 * intensity);
  for (let i = 0; i < streakCount; i++) {
    const x = r.left + Math.random() * r.width;
    const y = r.top + Math.random() * r.height;
    fxParticles.push({
      kind: 'streak',
      x,
      y,
      prevX: x,
      prevY: y,
      vx: 3.5 + Math.random() * 6.5,
      vy: -(4.2 + Math.random() * 6.8),
      width: 1.2 + Math.random() * 1.8,
      wobble: Math.random() * Math.PI * 2,
      color: colors[i % colors.length],
      alpha: 0.9,
      decay: 0.019 + Math.random() * 0.014
    });
  }
  if (!fxRaf) fxRaf = requestAnimationFrame(stepFx);
}

function clearFireStormTimers() {
  clearTimeout(fireEngulfTimer);
  clearInterval(fireWaveTimer);
  for (const tid of fireStormTimers) clearTimeout(tid);
  fireStormTimers = [];
}

function triggerFireEngulf(streakCount) {
  const tier = streakTier(streakCount > 0 ? streakCount : 1);
  const body = document.body;
  clearFireStormTimers();

  const targets = Array.from(
    document.querySelectorAll('.s, .pn, .friend-person, .friend-streak-card, .margin-date-rail, .cal-day:not(.empty):not(.no-plan)')
  );
  const w = window.innerWidth || 1;
  const h = window.innerHeight || 1;
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  body.setAttribute('data-tier', tier.id);
  body.classList.remove('fire-engulf');
  for (const el of targets) el.style.removeProperty('--ignite-delay');
  void body.offsetWidth;

  for (const el of targets) {
    const r = el.getBoundingClientRect();
    const cx = Math.max(0, Math.min(1, (r.left + r.width * 0.35) / w));
    const cy = Math.max(0, Math.min(1, 1 - (r.top + r.height * 0.5) / h));
    const hitMs = reduced ? 0 : Math.round((cx * 0.65 + cy * 0.25) * 760);
    el.style.setProperty('--ignite-delay', `${hitMs}ms`);

    if (!reduced && r.bottom > 0 && r.top < h) {
      const isCal = el.classList.contains('cal-day');
      if (!isCal || el.classList.contains('today') || el.classList.contains('sel') || Math.random() < 0.35) {
        const intensity = el.classList.contains('pn') ? 1.4 : isCal ? 0.45 : 1;
        fireStormTimers.push(setTimeout(() => igniteBlock(el, tier.colors, intensity), hitMs));
        if (!isCal) {
          fireStormTimers.push(setTimeout(() => igniteBlock(el, tier.colors, intensity * 0.7), hitMs + 420));
        }
      }
    }
  }

  body.classList.add('fire-engulf');

  if (!reduced) {
    let step = 0;
    const totalSteps = 19;
    spawnFireStormGust(tier.colors, -0.05, w, h);
    fireWaveTimer = setInterval(() => {
      step++;
      const progress = -0.05 + (step / totalSteps) * 1.2;
      spawnFireStormGust(tier.colors, progress, w, h);
      if (step >= totalSteps) clearInterval(fireWaveTimer);
    }, 42);
  }

  fireEngulfTimer = setTimeout(() => {
    clearFireStormTimers();
    body.classList.remove('fire-engulf');
    document.querySelectorAll('.s, .pn, .friend-person, .friend-streak-card, .margin-date-rail, .cal-day').forEach((el) => {
      el.style.removeProperty('--ignite-delay');
    });
  }, 3550);
}

function stepFx() {
  const canvas = document.getElementById('fxCanvas');
  if (!canvas) {
    fxRaf = 0;
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  for (let i = fxParticles.length - 1; i >= 0; i--) {
    const p = fxParticles[i];
    if (p.kind === 'tongue') {
      p.wobble += p.wobbleSpeed;
      p.x += p.vx + Math.sin(p.wobble) * 1.6;
      p.y += p.vy + Math.cos(p.wobble * 0.8) * 0.9;
      p.vx *= 0.965;
      p.vy = p.vy * 0.975 - 0.12; // Flaring upward lift as storm wind eases
      p.len *= 0.988;
      p.radius *= 0.985;
      p.alpha -= p.decay;
      if (p.alpha <= 0 || p.radius < 1) {
        fxParticles.splice(i, 1);
        continue;
      }
      const rot = Math.atan2(p.vy, p.vx);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(rot);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, p.alpha);

      const g = ctx.createLinearGradient(-p.len * 0.85, 0, p.radius * 0.9, 0);
      g.addColorStop(0, 'transparent');
      g.addColorStop(0.42, p.color);
      g.addColorStop(0.82, p.coreColor);
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;

      // Pointed flame tongue pointing in direction of motion, tail trailing behind
      ctx.beginPath();
      ctx.moveTo(p.radius * 0.9, 0);
      ctx.quadraticCurveTo(0, p.radius, -p.len * 0.9, 0);
      ctx.quadraticCurveTo(0, -p.radius, p.radius * 0.9, 0);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'streak') {
      p.prevX = p.x;
      p.prevY = p.y;
      p.wobble += 0.25;
      p.x += p.vx + Math.sin(p.wobble) * 1.8;
      p.y += p.vy + Math.cos(p.wobble * 1.1) * 1.2;
      p.vx *= 0.972;
      p.vy = p.vy * 0.978 - 0.1;
      p.alpha -= p.decay;
      if (p.alpha <= 0) {
        fxParticles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, p.alpha);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.prevX - p.vx * 0.8, p.prevY - p.vy * 0.8);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.restore();
    } else if (p.kind === 'flame') {
      p.wobble += 0.16;
      p.x += p.vx + Math.sin(p.wobble) * 1.1;
      p.y += p.vy;
      p.vy *= 0.992;
      p.size *= 0.986;
      p.alpha -= p.decay;
      if (p.alpha <= 0 || p.size < 2) {
        fxParticles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = p.alpha;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
      g.addColorStop(0, '#fff7cc');
      g.addColorStop(0.35, p.color);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'ember') {
      p.x += p.vx + Math.sin(p.y * 0.04) * 0.7;
      p.y += p.vy;
      p.alpha -= p.decay;
      if (p.alpha <= 0) {
        fxParticles.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.gravity;
      p.vx *= 0.985;
      p.alpha -= p.decay;
      if (p.alpha <= 0) {
        fxParticles.splice(i, 1);
        continue;
      }
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;

  if (fxParticles.length > 0) {
    fxRaf = requestAnimationFrame(stepFx);
  } else {
    ctx.clearRect(0, 0, w, h);
    fxRaf = 0;
  }
}

function calendarHTML(todayDate, selectedIndex, webSched) {
  const sched = webSched || getWebSchedule(todayDate);
  const year = calendarMonth.getFullYear();
  const month = calendarMonth.getMonth();
  const first = new Date(year, month, 1);
  const offset = first.getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const monthLabel = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const byDate = new Map(SCHEDULE.map((d, i) => [d.date, { d, i }]));
  const cells = [];

  let monthDsaTotal = 0;
  let monthDsaDone = 0;
  let monthAllDone = 0;
  let monthActiveDays = 0;

  for (let i = 0; i < offset; i++) {
    cells.push('<div class="cal-day empty" aria-hidden="true"></div>');
  }

  for (let day = 1; day <= days; day++) {
    const date = iso(new Date(year, month, day));
    const entry = byDate.get(date);
    const webEntry = sched.byDate.get(date);
    const web = webEntry?.planDay || null;
    const webCarry = webEntry?.carryLectures || [];
    const isWebPushed = !!webEntry?.pushed;
    const dsClass = hasDSClass(date);
    const isToday = date === todayDate;

    if (!entry && !webEntry && !dsClass) {
      cells.push(
        `<button class="cal-day no-plan" type="button" disabled aria-label="${date}"><div class="cal-top"><span class="num">${day}</span></div></button>`
      );
      continue;
    }

    const dItems = entry ? items(entry.d) : [];
    const dDone = dItems.filter((x) => S.done[x[0]]).length;
    const dTotal = dItems.length;
    const f = dTotal ? dDone / dTotal : 0;
    const dStatus = entry ? (f >= 1 ? 'done' : f > 0 ? 'partial' : date < todayDate ? 'missed' : '') : '';

    const wItems = [...webCarry, ...(web && !web.buffer ? web.udemyLectures || [] : [])];
    const wDone = wItems.filter((l) => S.done[l.id]).length;
    const wTotal = wItems.length;
    const wf = wTotal ? wDone / wTotal : 0;
    const wStatus = isWebPushed
      ? 'wd-pushed'
      : web
      ? web.buffer && wTotal === 0
        ? 'wd-buffer'
        : wf >= 1
        ? 'wd-done'
        : wf > 0
        ? 'wd-partial'
        : date < todayDate
        ? 'wd-missed'
        : ''
      : '';

    const dsDone = dsClass ? hasDSCompletedOn(date) : false;
    const hasActionable = !!entry || (!!web && (!web.buffer || wTotal > 0)) || dsClass;
    const allTracksDone =
      hasActionable &&
      (!entry || f >= 1) &&
      (!web || (web.buffer && wTotal === 0) || wf >= 1) &&
      (!dsClass || dsDone);

    if (entry) {
      monthDsaTotal++;
      if (f >= 1) monthDsaDone++;
    }
    if (hasActionable) {
      monthActiveDays++;
      if (allTracksDone) monthAllDone++;
    }

    const selected = (entry && entry.i === selectedIndex) || webSelectedDate === date;
    const dPillClass = f >= 1 ? 'is-done' : f > 0 ? 'is-part' : date < todayDate ? 'is-miss' : '';
    const wPillClass = isWebPushed || (web?.buffer && wTotal === 0)
      ? 'buf'
      : wf >= 1
      ? 'is-done'
      : wf > 0
      ? 'is-part'
      : date < todayDate
      ? 'is-miss'
      : '';
    const dsPillClass = dsDone ? 'is-done' : date < todayDate ? 'is-miss' : '';

    const dCount = entry
      ? `<span class="cal-pill dsa ${dPillClass}" style="--p:${Math.round(f * 100)}%"><span>DSA</span><b>${dDone}/${dTotal}</b></span>`
      : '';
    const wCount = isWebPushed
      ? `<span class="cal-pill buf"><span>WEB</span><b>Shift</b></span>`
      : web
      ? web.buffer && wTotal === 0
        ? `<span class="cal-pill buf"><span>WEB</span><b>Buf</b></span>`
        : `<span class="cal-pill web ${wPillClass}" style="--p:${Math.round(wf * 100)}%"><span>WEB</span><b>${wDone}/${wTotal}</b></span>`
      : '';
    const dsCount = dsClass
      ? `<span class="cal-pill ds ${dsPillClass}"><span>DS</span><b>${dsDone ? '✓' : 'Live'}</b></span>`
      : '';

    const badge = allTracksDone
      ? '<span class="cal-badge ok" title="All tasks completed">✓</span>'
      : isToday
      ? '<span class="cal-badge now" title="Today"></span>'
      : web?.buffer
      ? '<span class="cal-badge buf-dot" title="Buffer day"></span>'
      : '';

    cells.push(
      `<button type="button" class="cal-day ${dStatus} ${wStatus} ${allTracksDone ? 'all-done' : ''} ${isToday ? 'today' : ''} ${selected ? 'selected' : ''}" data-cal-day="${date}" title="${date}${entry ? ' · DSA ' + dDone + '/' + dTotal + ' tasks' : ''}${isWebPushed ? ' · Web shifted forward' : web ? (web.buffer && wTotal === 0 ? ' · Web buffer' : ' · Web ' + wDone + '/' + wTotal + ' lectures') : ''}${dsClass ? ' · Data Science class' + (dsDone ? ' completed' : '') : ''}"><div class="cal-top"><span class="num">${day}</span>${badge}</div><div class="cal-tracks">${dCount}${wCount}${dsCount}</div></button>`
    );
  }

  const total = Math.ceil((offset + days) / 7) * 7;
  while (cells.length < total) {
    cells.push('<div class="cal-day empty" aria-hidden="true"></div>');
  }

  const monthSummary = monthActiveDays
    ? `<span class="cal-summary">${monthAllDone}/${monthActiveDays} days cleared${monthDsaTotal ? ` · ${monthDsaDone}/${monthDsaTotal} DSA` : ''}</span>`
    : '';

  return `<div class="calendar-head"><div class="cal-title-wrap"><strong>${monthLabel}</strong>${monthSummary}</div><div class="calendar-nav"><button type="button" data-cal="prev" aria-label="Previous month">‹</button><button type="button" data-cal="today">Today</button><button type="button" data-cal="next" aria-label="Next month">›</button></div></div><div class="cal-weekdays"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div><div class="cal${calAnimPending ? ' cal-anim' : ''}">${cells.join('')}</div>`;
}

function frHtml() {
  if (cp) return '';
  return `<div class="pn fr"><h2>Friends · Daily progress</h2>
 <div class="friend-status-grid">
  <section class="friend-person"><div class="friend-head"><div class="friend-avatar">T</div><div class="friend-ident"><b>Tanshu</b><small>Daily DSA &amp; DS goals</small></div><span class="friend-pill" id="tanshuOverallStatus">Pending</span></div><div class="friend-goals"><div class="friend-goal"><span>DSA goal</span><b id="tanshuDsaStatus">Pending</b></div><div class="friend-goal"><span>Data Science goal</span><b id="tanshuDsStatus">Pending</b></div></div><small class="friend-foot" id="tanshuTaskCount">Calculating your progress…</small></section>
  <section class="friend-person"><div class="friend-head"><div class="friend-avatar">B</div><div class="friend-ident"><b>Bhumi</b><small>Daily learning goals</small></div><span class="friend-pill" id="bhumiOverallStatus">Pending</span></div><div class="friend-goals"><div class="friend-goal"><span>DSA goal</span><b id="bhumiDsaStatus">Pending</b></div><div class="friend-goal"><span>Web Development goal</span><b id="bhumiWebStatus">Pending</b></div></div><small class="friend-foot" id="bhumiTaskCount">Loading Bhumi’s progress…</small></section>
 </div>
 <div class="friend-streak-card" data-tier="ember"><div class="friend-flame" id="friendFlameWrap">${flameSVG(streakTier(0), 'friend-flame-svg')}</div><div class="friend-streak-main"><div class="friend-streak-number" id="sharedStreakValue">—</div><div class="friend-streak-label">Shared friends streak</div></div><div style="display:none" id="sharedStreakDetail">Waiting for both daily check-ins</div></div>
 <div class="friend-streak-meta"><span>Best: <b id="friendBestStreak">— days</b></span><span>Today: <b id="friendTodayCount">— / 2 complete</b></span></div><div class="friend-streak-message" id="friendStreakMessage">Waiting for both daily check-ins…</div></div>`;
}

const trow = (x) =>
  `<div class="it ${S.done[x.id] ? 'd' : ''}"><input type="checkbox" name="ds_${x.id}" data-t="${x.id}" ${S.done[x.id] ? 'checked' : ''}><span class="tx">${esc(x.t)} <small>${x.d || ''}</small></span></div>`;

function webTaskRow(day, kind, label, detail) {
  const key = `WD${day.day}:${kind}`;
  const done = !!S.done[key];
  return `<div class="it ${done ? 'd' : ''}"><input type="checkbox" name="wd_${key}" data-wd="${key}" ${done ? 'checked' : ''}><span class="tx"><b>${label}</b><br><small>${esc(detail)}</small></span></div>`;
}

function webDailyHtml(date, webSched) {
  const nowDate = today();
  const sched = webSched || getWebSchedule(nowDate);
  const entry = sched.byDate.get(date);
  const dIdx = sched.dates.indexOf(date);
  const hasPrev = dIdx > 0;
  const hasNext = dIdx >= 0 && dIdx < sched.dates.length - 1;

  if (!entry) {
    return `<div class="pn tp" style="--h:266"><div class="eb">Web Development · Day plan</div><div class="gl">No scheduled Web Development task for ${date}.</div><div class="row" style="justify-content:space-between;margin-top:10px"><small class="gl">${date}</small><button type="button" data-wd-nav="today">Today</button></div></div>`;
  }

  if (entry.pushed) {
    const canUndo = date === nowDate && !!(S.wdPush && S.wdPush[date]);
    return `<div class="pn tp" style="--h:266"><div class="eb">Web Development · Pushed forward</div><div class="gl" style="margin-top:6px">All lectures for ${date} were unticked, so Day ${entry.nextPlanDay} and the remaining plan shifted to the next date.</div><div class="row" style="justify-content:space-between;margin-top:12px"><small class="gl">${date} · Shifted forward</small>${canUndo ? '<button type="button" data-a="wd-unpush-today">Undo push</button>' : ''}<button type="button" data-wd-nav="prev" ${!hasPrev ? 'disabled' : ''}>Previous day</button><button type="button" data-wd-nav="today">Today</button><button type="button" data-wd-nav="next" ${!hasNext ? 'disabled' : ''}>Next day</button></div></div>`;
  }

  const day = entry.planDay;
  const carry = entry.carryLectures || [];
  const isBuffer = !!day.buffer;
  const heading = isBuffer
    ? 'Buffer day · optional catch-up / recovery'
    : 'Web Development · Day ' + day.day + '/' + WEB_PLAN.length;

  const totalSecOf = (ls) =>
    ls.reduce(
      (a, l) =>
        a +
        (() => {
          const p = l.duration.split(':').map(Number);
          return p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + p[2];
        })(),
      0
    );
  const fmt = (n) => {
    const h = Math.floor(n / 3600);
    const m = Math.floor((n % 3600) / 60);
    const s = n % 60;
    return h ? `${h}h ${m}m` : m ? `${m}m ${s ? `${s}s` : ''}` : `${s}s`;
  };
  const renderLectureBlock = (title, ls, barBg, showFromDay = false) => {
    const doneCount = ls.filter((l) => S.done[l.id]).length;
    const totalSec = totalSecOf(ls);
    return `<div class="pn" style="margin-top:12px"><div class="eb">${title}</div><div class="gl">${doneCount}/${ls.length} lectures completed · ${fmt(totalSec)} total watch time</div><div class="bar"><i style="width:${(doneCount / ls.length) * 100}%;background:${barBg}"></i></div>${ls
      .map(
        (l, i) =>
          `<label class="it ${S.done[l.id] ? 'd' : ''}" style="display:flex;align-items:flex-start;gap:10px;padding:9px 2px;border-bottom:1px solid var(--line)"><input type="checkbox" name="wd_${l.id}" data-wd="${l.id}" ${S.done[l.id] ? 'checked' : ''} style="margin-top:3px"><span class="tx"><b>${i + 1}.</b> ${showFromDay && l.fromDay ? `<span class="chip warn">Day ${l.fromDay}</span>` : ''}${esc(l.title)} <small class="gl">· ${l.duration}</small></span></label>`
      )
      .join('')}</div>`;
  };

  const dayLectures = !isBuffer && day.udemyLectures ? day.udemyLectures : [];
  const dayDoneCount = dayLectures.filter((l) => S.done[l.id]).length;
  const canManualPush = date === nowDate && !isBuffer && dayLectures.length > 0 && dayDoneCount === 0;

  return `<div class="pn tp" style="--h:${isBuffer ? 38 : 266}"><div class="eb">${heading}</div>${isBuffer ? `<h3 style="font-size:20px">Buffer day</h3>` : ''}${day.extra && day.extra.length ? `<div class="gl" style="margin-top:8px"><b>${isBuffer ? 'Buffer-day guidance' : 'Checkpoint notes'}</b><ul>${day.extra.map((x) => `<li>${esc(x.replace(/\*([^*]+)\*/g, '$1'))}</li>`).join('')}</ul></div>` : ''}${
    carry.length ? renderLectureBlock('Previous left out · carry-over', carry, 'linear-gradient(90deg,#ffb454,#fb923c)', true) : ''
  }${
    dayLectures.length ? renderLectureBlock('Udemy · exact lectures to watch', dayLectures, 'linear-gradient(90deg,#a78bfa,#c084fc)', false) : ''
  }<div class="row" style="justify-content:space-between;margin-top:8px"><small class="gl">${date} · ${isBuffer ? 'Flexible buffer day' : sched.shiftedDays ? `Shifted +${sched.shiftedDays}d` : 'Udemy lectures only'}</small>${canManualPush ? '<button type="button" data-a="wd-push-today">Push to tomorrow →</button>' : ''}<button type="button" data-wd-nav="prev" ${!hasPrev ? 'disabled' : ''}>Previous day</button><button type="button" data-wd-nav="today">Today</button><button type="button" data-wd-nav="next" ${!hasNext ? 'disabled' : ''}>Next day</button></div></div>`;
}

function trackHtml(webSched) {
  const nowDate = today();
  const T = webSelectedDate || nowDate;
  const backlog = getDSBacklog();
  const todaySlice = slice('dsb', backlog, 1);
  const doneCount = backlog.filter((x) => S.done[x.id]).length;
  const dl = backlog.length - doneCount;
  const dsPct = backlog.length ? Math.round((doneCount / backlog.length) * 100) : 100;

  const todayDone = hasDSCompletedOn(nowDate);
  let ds = [];
  if (T === nowDate) {
    ds = todaySlice;
  } else if (T < nowDate) {
    ds = backlog.filter((x) => S.done[x.id] && S.log[x.id] === T);
  } else {
    const excludeTodayIds = todayDone ? [] : todaySlice.map((x) => x.id);
    const remainingOthers = backlog.filter((x) => !S.done[x.id] && !excludeTodayIds.includes(x.id));
    const offset = dd(nowDate, T);
    if (offset >= 1 && offset - 1 < remainingOthers.length) {
      ds = [remainingOthers[offset - 1]];
    }
  }

  let etaLabel = '';
  if (dl > 0) {
    const todayPending = todaySlice.filter((x) => !S.done[x.id]).length;
    const daysOffset = todayPending > 0 ? dl - 1 : dl;
    const etaDt = new Date(nowDate + 'T12:00:00');
    etaDt.setDate(etaDt.getDate() + daysOffset);
    etaLabel = etaDt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }

  const todayIdsSet = new Set(todaySlice.map((x) => x.id));
  const hasMoreExtra = T === nowDate && backlog.some((x) => !S.done[x.id] && !todayIdsSet.has(x.id));
  const live = hasDSClass(T) ? { id: 'live:' + T, t: 'Attend Data Science live class' } : null;
  const showLive = live && !ds.some((x) => x.id === live.id);
  const dsDayDone = hasDSCompletedOn(T);
  const selectedWebDate = webSelectedDate || T;

  const dsRow = (x) =>
    `<div class="it ${S.done[x.id] ? 'd' : ''}"><input type="checkbox" name="ds_${x.id}" data-t="${x.id}" ${S.done[x.id] ? 'checked' : ''}><span class="tx"><span class="chip ${x.missedLive ? 'warn' : ''}">#${x.n}/${backlog.length}</span>${esc(x.t)} <small>${esc(x.d || '')}</small></span></div>`;

  const dsCard =
    ds.length || showLive || backlog.length
      ? `<div class="pn tp" style="--h:188"><div class="ds-head"><div class="eb">Data Science</div><div class="row" style="gap:6px">${
          dsDayDone ? '<span class="chip good">Done for day</span>' : ''
        }<span class="chip ${dl === 0 ? 'good' : ''}">${doneCount}/${backlog.length} backlog done</span></div></div><div class="gl">${
          dl
            ? `Backlog: ${dl} lecture${dl > 1 ? 's' : ''} left · 1/day plan${etaLabel ? ` · catch up ${etaLabel}` : ''}${showLive ? ' · tick any 1 today (backlog or live)' : ''}`
            : 'Backlog cleared · live classes only'
        }</div><div class="bar"><i style="width:${dsPct}%;background:linear-gradient(90deg,#38bdf8,#67dbe8,#5ee0a0)"></i></div>${ds.map(dsRow).join('')}${showLive ? trow(live) : ''}<div class="row ds-actions">${
          hasMoreExtra ? '<button type="button" data-a="more-ds">+1 extra today</button>' : ''
        }<button type="button" data-a="toggle-ds-all">${dsShowAll ? 'Hide all lectures' : `All ${backlog.length} lectures`}</button></div>${
          dsShowAll
            ? `<div class="ds-all-list">${backlog.map(dsRow).join('')}</div>`
            : ''
        }</div>`
      : '';

  return dsCard + webDailyHtml(selectedWebDate, webSched);
}

function render() {
  if (
    document.activeElement &&
    document.activeElement.matches('textarea,input[type=text],input[type=password]')
  ) {
    return;
  }

  const T = today();
  const D = SCHEDULE;
  const nx = D.findIndex((d) => frac(d) < 1);
  const sched =
    Math.min(Math.max(D.findIndex((d) => d.date >= T), 0), D.length - 1) ||
    (T > D[D.length - 1].date ? D.length - 1 : 0);
  const si = T > D[D.length - 1].date ? D.length - 1 : D.findIndex((d) => d.date >= T);
  const up = nx < 0 ? D.length - 1 : nx;
  const v = viewDayIdx != null ? viewDayIdx : up;
  const d = D[v];
  const [sk, bs] = streak();
  const tier = streakTier(sk);
  const todayEntry = D.find((x) => x.date === T);
  const todayGoalNow = todayEntry ? isStreakDayOk(todayEntry) : false;
  const webSched = getWebSchedule(T);
  const todayWeb = webSched.byDate.get(T);
  const webDoneDays = WEB_PLAN.filter((x) => !x.buffer && x.udemyLectures && x.udemyLectures.length && x.udemyLectures.every((l) => S.done[l.id])).length;
  const dsRemaining = getDSBacklog().filter((x) => !S.done[x.id]).length;
  const gap = nx < 0 ? 0 : si - up;
  const all = D.flatMap(items);
  const dn = all.filter((x) => S.done[x[0]]).length;
  const fl = Object.keys(S.flag).filter((k) => S.flag[k]);
  const nf = Object.keys(S.done).length;
  const ex = S.exported ? Math.floor((Date.now() - S.exported) / 864e5) : null;
  const bk = nf > 5 && (ex === null || ex > 7);
  const pct = Math.round(100 * frac(d));
  const lm = d.lectures.reduce((a, l) => a + l.min, 0);
  const todayObj = new Date(T + 'T12:00:00');
  const railDay = String(todayObj.getDate());
  const railMonth = todayObj.toLocaleDateString('en-US', { month: 'short' }).toUpperCase();
  const railWeekday = todayObj.toLocaleDateString('en-US', { weekday: 'short' }).toUpperCase();
  const railYear = todayObj.getFullYear();

  const qOf = (k) => {
    const [a, b] = k.split(':');
    const dy = D[a - 1];
    return b[0] == 'Q' ? dy.questions[b.slice(1)] : null;
  };

  const row = ([id, o], isQ) =>
    `<div class="it ${S.done[id] ? 'd' : ''}"><input type="checkbox" name="dsa_${id}" data-t="${id}" ${S.done[id] ? 'checked' : ''}><span class="tx">${isQ && o.src ? `<span class="chip">${esc(o.src)}</span>` : ''}${o.url ? `<a href="${esc(o.url)}" target="_blank">${esc(isQ ? o.t : o.title)}</a>` : esc(o.t || o.title)}${isQ ? '' : ` <small>#${o.n} · ${o.dur}</small>`}</span>${isQ && o.url ? `<button class="fl ${S.flag[id] ? 'on' : ''}" data-f="${id}" title="Revisit later">🚩</button>` : ''}</div>`;

  $('#app').innerHTML = `<aside class="margin-date-rail ${todayGoalNow ? 'goal-ok' : ''}" data-a="jump-today" role="button" tabindex="0" title="Today: ${railDay} ${railMonth} ${railYear} · Click to jump to today"><span class="mdr-dot" aria-hidden="true"></span><span class="mdr-week">${railWeekday}</span><span class="mdr-rule" aria-hidden="true"></span><strong class="mdr-day">${railDay}</strong><span class="mdr-month">${railMonth}</span><span class="mdr-rule" aria-hidden="true"></span><span class="mdr-year">${railYear}</span></aside>
 <div class="top"><div><h1>DSA Command Center</h1><span class="chip">Plan day ${d.day}/${D.length} · ${d.date}</span>${gap > 0 ? `<span class="chip warn">${gap} day${gap > 1 ? 's' : ''} behind</span>` : gap < 0 ? `<span class="chip good">${-gap} ahead</span>` : '<span class="chip good">on track</span>'}${bk ? '<span class="chip warn">backup overdue</span>' : ''}<span class="chip">Web ${todayWeb?.planDay ? `Day ${todayWeb.planDay.day}/${WEB_PLAN.length}` : todayWeb?.pushed ? 'Pushed' : `0/${WEB_PLAN.length}`}${webSched.shiftedDays ? ` (+${webSched.shiftedDays}d)` : ''} · ${webDoneDays} complete</span><span class="chip">${WEB_PLAN.filter((x) => x.buffer).length} buffer days</span><span class="chip">DS backlog ${dsRemaining} left</span></div><div class="row"><span class="top-date-badge ${todayGoalNow ? 'goal-ok' : ''}" data-a="jump-today" role="button" tabindex="0">${railWeekday} · <b>${railDay} ${railMonth}</b></span>${v !== up ? `<button data-a="up">⏎ Up next (Day ${D[up].day})</button>` : ''}<button type="button" id="pushBtn" class="push-btn" data-a="toggle-push" title="Enable mobile push reminders at 8 AM, 6 PM &amp; 11 PM IST">🔔 Alerts</button><button type="button" id="pushTestBtn" class="push-btn" data-a="test-push" style="display:none" title="Send a test mobile notification now">Ping</button><button type="button" class="snow-btn ${snowEnabled ? 'on' : ''}" data-a="toggle-snow" title="Toggle interactive snow">${snowEnabled ? '❄ Snow' : '❄ Off'}</button><button class="full" data-a="exp">Export</button><button class="full" data-a="imp">Import</button><input id="fi" type="file" accept=".json" hidden></div></div>
 <div class="st"><div class="s hero" data-tier="${tier.id}" data-a="streak-celebrate" role="button" tabindex="0" title="Click to view streak flame & tiers"><div class="hero-row">${flameSVG(tier, 'hero-flame')}<div><b>${sk}</b><span>day streak · ${tier.name} (best ${bs})</span></div></div><small class="hero-tier-hint">${tier.next ? `${tier.next - sk}d to ${tier.nextName}` : 'Max Mythic tier'}</small></div><div class="s"><b>${dn}/${all.length}</b><span>items done</span></div><div class="s"><b>${Math.max(dd(T, D[D.length - 1].date), 0)}</b><span>days to ${D[D.length - 1].date}</span></div><div class="s"><b>${D.filter((x) => frac(x) >= 1).length}/${D.length}</b><span>days complete</span></div></div>
 <div class="g"><div><div class="pn tp" style="--h:${hue(d)}"><div class="eb">${frac(d) >= 1 ? 'Completed' : (v !== up ? 'Viewing' : 'Up next')} · day ${d.day}</div><h3>${esc(d.topic)}</h3><div class="gl">${esc(d.goal)}</div><div class="bar"><i style="width:${pct}%"></i></div>
 ${d.lectures.length ? `<h2>Lectures · ${lm} min</h2>${d.lectures.map((l) => row([d.day + ':L' + l.n, l])).join('')}` : ''}
 <h2 style="margin-top:10px">${d.type == 'learn' ? 'Practice' : 'Tasks'}</h2>${d.questions.map((q, i) => row([d.day + ':Q' + i, q], 1)).join('') || '<small>No tasks.</small>'}
 ${v !== up && frac(d) >= 1 && nx >= 0 ? `<div class="row" style="margin-top:12px"><button data-a="up">Continue to Day ${D[up].day} →</button></div>` : ''}${D.slice(0, up).filter((x) => frac(x) < 1 && x.day != d.day).length && !cp ? `<div style="margin-top:8px"><small>Unfinished earlier:</small> ${D.slice(0, up).filter((x) => frac(x) < 1).map((x) => `<button data-d="${x.day - 1}">Day ${x.day}</button>`).join(' ')}</div>` : ''}</div>
 ${trackHtml(webSched)}${fl.length ? `<div class="pn"><h2>🚩 Revisit queue (${fl.length})</h2>${fl.map((k) => { const q = qOf(k); return q ? `<div class="it"><span class="tx"><a href="${esc(q.url)}" target="_blank">${esc(q.t)}</a></span><button class="fl on" data-f="${k}">clear</button></div>` : ''; }).join('')}</div>` : ''}</div><div>
 <div class="pn calendar-panel"><h2>Calendar</h2>${calendarHTML(T, v, webSched)}</div>
 ${frHtml()}
 </div></div>`;

  if (!hasRenderedOnce) {
    hasRenderedOnce = true;
    const appEl = $('#app');
    if (appEl) {
      appEl.classList.add('boot-anim');
      setTimeout(() => appEl.classList.remove('boot-anim'), 850);
    }
  }
  calAnimPending = false;

  if (lastCheckedSelector) {
    const checkedEl = document.querySelector(lastCheckedSelector);
    lastCheckedSelector = null;
    if (checkedEl) {
      const rowEl = checkedEl.closest('.it');
      if (rowEl) rowEl.classList.add('just-checked');
      const rect = checkedEl.getBoundingClientRect();
      spawnBurst(rect.left + rect.width / 2, rect.top + rect.height / 2, 16, 1);
      const barEl = checkedEl.closest('.pn')?.querySelector('.bar');
      if (barEl && barEl.querySelector('i')?.style.width === '100%') {
        const br = barEl.getBoundingClientRect();
        setTimeout(() => spawnBurst(br.left + br.width * 0.5, br.top, 26, 1.45), 90);
      }
    }
  }

  if (lastKnownTodayGoal === false && todayGoalNow === true) {
    triggerFireEngulf(sk);
  }
  lastKnownTodayGoal = todayGoalNow;

  refreshOwnProgress();
  applySharedDashboard();
  applyPeerProgress();
  if (typeof refreshPushButtonUI === 'function') refreshPushButtonUI();
  tick();
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button, [data-a]') || e.target;
  if (t.dataset.cal) {
    if (t.dataset.cal === 'prev') {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
    } else if (t.dataset.cal === 'next') {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
    } else {
      calendarMonth = new Date();
    }
    calAnimPending = true;
    render();
  } else if (t.dataset.calDay) {
    const idx = SCHEDULE.findIndex((x) => x.date === t.dataset.calDay);
    if (idx >= 0) {
      viewDayIdx = idx;
    }
    webSelectedDate = t.dataset.calDay;
    render();
  } else if (t.dataset.f) {
    mut(() => (S.flag[t.dataset.f] = !S.flag[t.dataset.f]));
  } else if (t.dataset.d != null) {
    viewDayIdx = +t.dataset.d;
    render();
  } else if (t.dataset.wdNav) {
    const dates = getWebSchedule().dates;
    const base = webSelectedDate || today();
    const idx = dates.indexOf(base);
    if (t.dataset.wdNav === 'today') {
      webSelectedDate = today();
    } else if (dates.length) {
      const curIdx = idx >= 0 ? idx : 0;
      webSelectedDate = dates[Math.max(0, Math.min(dates.length - 1, curIdx + (t.dataset.wdNav === 'next' ? 1 : -1)))];
    }
    render();
  } else if (t.dataset.a == 'wd-push-today') {
    mut(() => {
      S.wdPush[today()] = true;
    });
  } else if (t.dataset.a == 'wd-unpush-today') {
    mut(() => {
      delete S.wdPush[today()];
    });
  } else if (t.dataset.a == 'toggle-push') {
    if (typeof togglePushNotifications === 'function') togglePushNotifications();
  } else if (t.dataset.a == 'test-push') {
    if (typeof testPushNotification === 'function') testPushNotification();
  } else if (t.dataset.a == 'toggle-snow') {
    snowEnabled = !snowEnabled;
    try {
      localStorage.setItem('dsa_cc_snow', snowEnabled ? '1' : '0');
    } catch (_) {}
    updateSnowLoop();
    render();
  } else if (t.dataset.a == 'streak-celebrate') {
    const [sk] = streak();
    triggerFireEngulf(sk);
  } else if (t.dataset.a == 'jump-today') {
    const nowDate = today();
    const todayIdx = SCHEDULE.findIndex((x) => x.date === nowDate);
    viewDayIdx = todayIdx >= 0 ? todayIdx : null;
    calendarMonth = new Date();
    webSelectedDate = nowDate;
    render();
  } else if (t.dataset.a == 'up') {
    viewDayIdx = null;
    render();
  } else if (t.dataset.a == 'exp') {
    mut(() => (S.exported = Date.now()));
    const a = document.createElement('a');
    const u = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' }));
    a.href = u;
    a.download = 'dsa-progress-' + today() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  } else if (t.dataset.a == 'imp') {
    $('#fi').click();
  } else if (t.dataset.a == 'ts') {
    tr = !tr && (Notification.permission == 'default' && Notification.requestPermission(), true);
  } else if (t.dataset.a == 'tn') {
    nb();
  } else if (t.dataset.a == 'addf') {
    addf();
  } else if (t.dataset.a == 'cpc') {
    navigator.clipboard && navigator.clipboard.writeText(F.uid);
    t.textContent = 'Copied';
  } else if (t.dataset.a == 'rk') {
    F.key = '';
    fsv();
    render();
  } else if (t.dataset.a == 'more-ds') {
    mut(() => {
      const backlog = getDSBacklog();
      slice('dsb', backlog, 1);
      const next = backlog.find((x) => !S.done[x.id] && !S.dsb.ids.includes(x.id));
      if (next) S.dsb.ids.push(next.id);
    });
  } else if (t.dataset.a == 'toggle-ds-all') {
    dsShowAll = !dsShowAll;
    render();
  } else if (t.dataset.a == 'more') {
    mut(() => {
      const k = t.dataset.k;
      const l = k == 'wp' ? WI : DI;
      const h = S[k].ids;
      let q = 0;
      for (const x of l.filter((x) => !S.done[x.id] && !h.includes(x.id))) {
        if (q && q + x.m > 45) break;
        h.push(x.id);
        q += x.m;
        if (q >= 45) break;
      }
    });
  } else if (t.dataset.rf) {
    F.friends = F.friends.filter((x) => x != t.dataset.rf);
    fsv();
    render();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    const act = e.target?.dataset?.a;
    if (act === 'streak-celebrate') {
      e.preventDefault();
      const [sk] = streak();
      triggerFireEngulf(sk);
    } else if (act === 'jump-today') {
      e.preventDefault();
      const nowDate = today();
      const todayIdx = SCHEDULE.findIndex((x) => x.date === nowDate);
      viewDayIdx = todayIdx >= 0 ? todayIdx : null;
      calendarMonth = new Date();
      webSelectedDate = nowDate;
      render();
    }
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.t) {
    const id = t.dataset.t;
    if (viewDayIdx == null && /^\d+:(L|Q)/.test(id)) {
      const curNx = SCHEDULE.findIndex((x) => frac(x) < 1);
      viewDayIdx = curNx < 0 ? SCHEDULE.length - 1 : curNx;
    }
    lastCheckedSelector = t.checked ? `input[data-t="${CSS.escape(id)}"]` : null;
    mut(() => {
      S.done[id] = t.checked || undefined;
      if (id.startsWith('DSB') || id.startsWith('live:')) {
        if (t.checked) S.log[id] = today();
        else delete S.log[id];
      }
    });
  } else if (t.dataset.wd) {
    const id = t.dataset.wd;
    lastCheckedSelector = t.checked ? `input[data-wd="${CSS.escape(id)}"]` : null;
    mut(() => {
      S.done[id] = t.checked || undefined;
      if (t.checked) {
        S.log[id] = today();
        if (S.wdPush && S.wdPush[today()]) delete S.wdPush[today()];
      } else {
        delete S.log[id];
      }
    });
  } else if (t.dataset.n) {
    load();
    S.notes[t.dataset.n] = t.value;
    save();
  } else if (t.dataset.fr) {
    F[t.dataset.fr] = t.value.trim();
    fsv();
    render();
    sync();
  } else if (t.id == 'fi' && t.files[0]) {
    t.files[0].text().then((x) => {
      try {
        const n = JSON.parse(x);
        if (confirm('Replace current progress with this backup?')) {
          S = n;
          ['done', 'flag', 'notes', 'log', 'dsMissed'].forEach((k) => (S[k] = S[k] || {}));
          cloudDirty = true;
          cloudRevision++;
          save();
          render();
          if (cloudReady) syncNow();
        }
      } catch (_) {
        alert('Invalid backup file');
      }
    });
    t.value = '';
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.n) {
    load();
    S.notes[t.dataset.n] = t.value;
    saveLocalOnly();
    if (cloudReady) {
      cloudDirty = true;
      cloudRevision++;
      later();
    }
  }
});

window.addEventListener('storage', (e) => {
  if (e.key == KEY) {
    load();
    render();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (cloudReady && cloudDirty) syncNow();
  } else {
    load();
    render();
  }
  updateSnowLoop();
  updateFaviconLoop();
});

// Interactive cursor-reactive winter snowfall
const snowFlakes = [];
let snowRaf = 0;
let snowW = 0;
let snowH = 0;
const snowMouse = { x: -9999, y: -9999, vx: 0, vy: 0, active: false };

function makeSnowFlake(w, h, fromTop = false) {
  const depth = Math.random();
  const radius = depth < 0.5 ? 0.6 + Math.random() * 0.55 : depth < 0.85 ? 1.05 + Math.random() * 0.7 : 1.65 + Math.random() * 0.75;
  return {
    x: Math.random() * w,
    y: fromTop ? -8 - Math.random() * 30 : Math.random() * h,
    r: radius,
    depth,
    vyBase: 0.22 + depth * 0.66 + Math.random() * 0.18,
    vxBase: (Math.random() - 0.5) * 0.22,
    vx: 0,
    vy: 0,
    phase: Math.random() * Math.PI * 2,
    swayFreq: 0.01 + Math.random() * 0.014,
    swayAmp: 0.15 + depth * 0.28,
    alpha: depth < 0.5 ? 0.26 + Math.random() * 0.2 : depth < 0.85 ? 0.42 + Math.random() * 0.24 : 0.6 + Math.random() * 0.22,
    soft: depth >= 0.82
  };
}

function syncSnowPopulation() {
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  snowW = w;
  snowH = h;
  const target = Math.min(280, Math.max(120, Math.floor((w * h) / 6800)));
  while (snowFlakes.length < target) snowFlakes.push(makeSnowFlake(w, h, false));
  if (snowFlakes.length > target) snowFlakes.length = target;
}

function stepSnow() {
  const canvas = document.getElementById('snowCanvas');
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!canvas || !snowEnabled || document.hidden || reduced) {
    snowRaf = 0;
    if (canvas && (!snowEnabled || reduced)) {
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, canvas.width, canvas.height);
    }
    return;
  }

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w !== snowW || h !== snowH) syncSnowPopulation();
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const interactRadius = 130;
  const r2 = interactRadius * interactRadius;

  for (let i = 0; i < snowFlakes.length; i++) {
    const f = snowFlakes[i];
    f.phase += f.swayFreq;

    if (snowMouse.active) {
      const dx = f.x - snowMouse.x;
      const dy = f.y - snowMouse.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < r2 && distSq > 0.01) {
        const dist = Math.sqrt(distSq);
        const strength = (1 - dist / interactRadius) * (0.55 + f.depth * 0.65);
        f.vx += (dx / dist) * strength * 1.15 + snowMouse.vx * strength * 0.16;
        f.vy += (dy / dist) * strength * 0.95 + snowMouse.vy * strength * 0.14;
      }
    }

    f.vx *= 0.94;
    f.vy *= 0.94;
    f.x += f.vxBase + Math.sin(f.phase) * f.swayAmp + f.vx;
    f.y += f.vyBase + f.vy;

    if (f.y > h + 12) {
      f.y = -8;
      f.x = Math.random() * w;
      f.vx = 0;
      f.vy = 0;
    } else if (f.y < -28) {
      f.y = h + 8;
    }
    if (f.x > w + 12) f.x = -10;
    else if (f.x < -12) f.x = w + 10;

    ctx.globalAlpha = f.alpha;
    if (f.soft) {
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 1.75);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.45, 'rgba(220, 238, 255, 0.7)');
      g.addColorStop(1, 'rgba(200, 228, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * 1.75, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = '#e8f3ff';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.globalAlpha = 1;
  snowMouse.vx *= 0.82;
  snowMouse.vy *= 0.82;
  snowRaf = requestAnimationFrame(stepSnow);
}

function updateSnowLoop() {
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canvas = document.getElementById('snowCanvas');
  if (!snowEnabled || document.hidden || reduced) {
    if (snowRaf) {
      cancelAnimationFrame(snowRaf);
      snowRaf = 0;
    }
    if (canvas && (!snowEnabled || reduced)) {
      const c = canvas.getContext('2d');
      c.clearRect(0, 0, canvas.width, canvas.height);
    }
    return;
  }
  if (!snowFlakes.length) syncSnowPopulation();
  if (!snowRaf) snowRaf = requestAnimationFrame(stepSnow);
}

window.addEventListener('pointermove', (e) => {
  if (!snowEnabled) return;
  if (snowMouse.active) {
    snowMouse.vx = Math.max(-18, Math.min(18, e.clientX - snowMouse.x));
    snowMouse.vy = Math.max(-18, Math.min(18, e.clientY - snowMouse.y));
  }
  snowMouse.x = e.clientX;
  snowMouse.y = e.clientY;
  snowMouse.active = true;
}, { passive: true });

window.addEventListener('pointerdown', (e) => {
  if (!snowEnabled) return;
  const cx = e.clientX;
  const cy = e.clientY;
  const puffRadius = 115;
  for (let i = 0; i < snowFlakes.length; i++) {
    const f = snowFlakes[i];
    const dx = f.x - cx;
    const dy = f.y - cy;
    const d = Math.hypot(dx, dy);
    if (d < puffRadius && d > 0.5) {
      const push = (1 - d / puffRadius) * 4.2;
      f.vx += (dx / d) * push;
      f.vy += (dy / d) * push;
    }
  }
}, { passive: true });

window.addEventListener('pointerleave', () => {
  snowMouse.active = false;
});

window.addEventListener('resize', () => {
  if (snowEnabled) syncSnowPopulation();
}, { passive: true });

// Animated streak-tier flame favicon (32x32 offscreen canvas)
let favCanvas = null;
let favTimer = null;
let favPhase = 0;

function drawFaviconFrame() {
  const link = document.getElementById('appFavicon');
  if (!link) return;
  if (!favCanvas) {
    favCanvas = document.createElement('canvas');
    favCanvas.width = 32;
    favCanvas.height = 32;
  }
  const ctx = favCanvas.getContext('2d');
  if (!ctx) return;

  const [sk] = streak();
  const tier = streakTier(sk);
  const lit = tier.id !== 'cold';
  const ablaze = document.body.classList.contains('fire-engulf');
  const [c1, c2, c3] = tier.colors;

  favPhase += ablaze ? 0.42 : 0.24;
  const sway = Math.sin(favPhase) * (ablaze ? 3.2 : 1.9);
  const sway2 = Math.cos(favPhase * 1.35) * (ablaze ? 2.4 : 1.4);
  const stretch = 1 + Math.sin(favPhase * 1.7) * (ablaze ? 0.09 : 0.045);

  ctx.clearRect(0, 0, 32, 32);

  // Subtle ambient glow when lit or blazing
  if (lit || ablaze) {
    const aura = ctx.createRadialGradient(16, 19, 1, 16, 19, ablaze ? 16 : 13);
    aura.addColorStop(0, c2 + (ablaze ? '88' : '44'));
    aura.addColorStop(1, 'transparent');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(16, 19, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.translate(16, 29);
  ctx.scale(0.41, 0.41 * stretch);
  ctx.translate(-32, -70);

  // Outer flame
  const g1 = ctx.createLinearGradient(32, 70, 32, 6);
  g1.addColorStop(0, c1);
  g1.addColorStop(0.68, c1);
  g1.addColorStop(1, c2);
  ctx.fillStyle = g1;
  ctx.beginPath();
  ctx.moveTo(34 + sway, 6);
  ctx.bezierCurveTo(42 + sway * 0.6, 15, 54, 31, 53, 47);
  ctx.bezierCurveTo(52, 60, 44, 70, 32, 70);
  ctx.bezierCurveTo(20, 70, 12, 60, 11, 47);
  ctx.bezierCurveTo(10, 34, 15, 24, 20 + sway2 * 0.7, 20);
  ctx.bezierCurveTo(20, 26, 22, 29, 24, 31);
  ctx.bezierCurveTo(25, 21, 29 + sway * 0.5, 12, 34 + sway, 6);
  ctx.fill();

  // Mid flame
  const g2 = ctx.createLinearGradient(32, 68, 32, 21);
  g2.addColorStop(0, c2);
  g2.addColorStop(0.72, c2);
  g2.addColorStop(1, c3);
  ctx.fillStyle = g2;
  ctx.beginPath();
  ctx.moveTo(33 - sway2 * 0.8, 21);
  ctx.bezierCurveTo(40, 29, 47, 39, 46, 50);
  ctx.bezierCurveTo(45, 60, 40, 68, 32, 68);
  ctx.bezierCurveTo(24, 68, 19, 60, 18, 50);
  ctx.bezierCurveTo(17, 42, 20, 36, 23, 33);
  ctx.bezierCurveTo(23.5, 37, 24.5, 39, 25.5, 40);
  ctx.bezierCurveTo(27, 32, 29.5 - sway2 * 0.4, 26, 33 - sway2 * 0.8, 21);
  ctx.fill();

  // Inner core
  const coreScale = 0.94 + Math.sin(favPhase * 2.1) * 0.08;
  ctx.save();
  ctx.translate(32, 66);
  ctx.scale(coreScale, coreScale);
  ctx.translate(-32, -66);
  const g3 = ctx.createLinearGradient(32, 66, 32, 39);
  g3.addColorStop(0, c3);
  g3.addColorStop(1, '#ffffff');
  ctx.fillStyle = g3;
  ctx.beginPath();
  ctx.moveTo(32 + sway * 0.3, 39);
  ctx.bezierCurveTo(38, 45, 40, 53, 39, 58);
  ctx.bezierCurveTo(38, 63, 35.5, 66, 32, 66);
  ctx.bezierCurveTo(28.5, 66, 26, 63, 25, 58);
  ctx.bezierCurveTo(24, 53, 26, 45, 32 + sway * 0.3, 39);
  ctx.fill();
  ctx.restore();

  // Rising spark dots when lit
  if (lit || ablaze) {
    const sp1 = ((favPhase * 0.35) % 1);
    const sp2 = (((favPhase * 0.35) + 0.5) % 1);
    ctx.globalAlpha = (1 - sp1) * 0.95;
    ctx.fillStyle = c3;
    ctx.beginPath();
    ctx.arc(17 + Math.sin(favPhase + 1) * 2.5, 22 - sp1 * 18, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = (1 - sp2) * 0.9;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(47 + Math.cos(favPhase) * 2.5, 18 - sp2 * 16, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  ctx.restore();
  link.type = 'image/png';
  link.href = favCanvas.toDataURL('image/png');
}

function updateFaviconLoop() {
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  clearInterval(favTimer);
  favTimer = null;
  if (reduced || document.hidden) return;
  drawFaviconFrame();
  favTimer = setInterval(drawFaviconFrame, 130);
}

let tb = 0;
let tr = false;
let tl = BL[0][1] * 60;

function nb() {
  tb = (tb + 1) % 4;
  tl = BL[tb][1] * 60;
  if (Notification.permission == 'granted') new Notification('DSA: ' + BL[tb][0] + ' block');
  render();
}

function tick() {
  const e = $('#tt');
  if (e) {
    e.textContent =
      String(Math.floor(tl / 60)).padStart(2, '0') + ':' + String(tl % 60).padStart(2, '0');
  }
}

setInterval(() => {
  if (tr && --tl <= 0) nb();
  tick();
}, 1000);

setInterval(() => {
  if (!document.hidden) render();
}, 60000);

refreshOwnProgress();
render();
updateSnowLoop();
updateFaviconLoop();
initCloud();
