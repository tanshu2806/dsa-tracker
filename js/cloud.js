// Supabase connection, authentication, sync, and shared friends progress
const SB_URL = 'https://sjkcavtvikftahvzcioc.supabase.co';
const SB_KEY = 'sb_publishable_ArgqW2RmW0Czh8tiXYG_6A__8jtSh3z';
const GROUP_ID = 'bbcb7a39-c1a9-4daa-a1cd-8bea164e47dd';
const EXPECTED_USER = '55d1f4fd-29e2-45e8-8435-9e78b73d0e88';

let cloudClient = null;
let cloudUser = null;
let cloudReady = false;
let cloudBusy = false;
let cloudDirty = false;
let cloudRevision = 0;
let cloudTimer = null;
let cloudChannel = null;
let cloudErr = '';
let pullPending = false;
let sharedCache = null;
let peerCache = {
  dsaDone: false,
  webDone: false,
  goalMet: false,
  foot: 'Loading Bhumi’s progress…'
};
let cloudPollTimer = null;
let cloudStarted = false;
let pushReg = null;
let pushSubscribed = false;
let pushBusy = false;

const cloudMsg = (m) => {
  const e = document.getElementById('cloudMsg');
  if (e) e.textContent = m;
  cloudStatus(m);
};

function cloudStatus(m) {
  const e = document.getElementById('cloudStatus');
  if (e) {
    e.style.display = 'block';
    e.innerHTML =
      esc(m) +
      (cloudUser
        ? '<button id="cloudSync" ' +
          (cloudBusy ? 'disabled' : '') +
          '>Sync now</button><button id="cloudOut">Sign out</button>'
        : '');
    const b = document.getElementById('cloudOut');
    if (b) {
      b.onclick = async () => {
        await cloudClient.auth.signOut();
        location.reload();
      };
    }
    const y = document.getElementById('cloudSync');
    if (y) y.onclick = syncNow;
  }
}

function later() {
  clearTimeout(cloudTimer);
  if (cloudReady) {
    cloudStatus('Saved locally · syncing…');
    cloudTimer = setTimeout(() => {
      if (cloudReady && cloudDirty) syncNow();
    }, 1800);
  }
}

async function syncNow() {
  if (!cloudReady || cloudBusy) return;
  clearTimeout(cloudTimer);
  cloudStatus('Syncing…');
  try {
    await pullCloud(!cloudDirty);
    await pushCloud();
    if (cloudErr) throw new Error(cloudErr);
    await refreshShared();
    await refreshPeerProgress();
    cloudStatus('Synced · ' + new Date().toLocaleTimeString());
  } catch (e) {
    cloudStatus('Sync failed · local changes are safe: ' + (e.message || e));
  }
}

async function pullCloud(initial = false) {
  if (!cloudUser) return;
  if (cloudBusy || cloudDirty) {
    pullPending = true;
    return;
  }
  const { data, error } = await cloudClient
    .from('tracker_items')
    .select('data,updated_at')
    .eq('user_id', cloudUser.id)
    .eq('area', 'dsa')
    .eq('item_key', 'dsa_state_v2')
    .maybeSingle();
  if (error) throw error;
  if (cloudBusy || cloudDirty) {
    pullPending = true;
    return;
  }
  if (data && data.data) {
    if (initial) {
      const merged = mergeState(data.data, S);
      const changed = JSON.stringify(merged) !== JSON.stringify(data.data);
      S = merged;
      if (changed) {
        cloudDirty = true;
        cloudRevision++;
      }
    } else {
      S = data.data;
    }
    ['done', 'flag', 'notes', 'log', 'dsMissed', 'wdPush'].forEach((k) => {
      S[k] = S[k] || {};
    });
    saveLocalOnly();
    render();
    if (cloudDirty) later();
  } else if (initial) {
    cloudDirty = true;
    cloudRevision++;
    later();
  }
}

async function pushCloud() {
  if (!cloudReady || !cloudUser || cloudBusy || !cloudDirty) return;
  cloudBusy = true;
  const rev = cloudRevision;
  const snapshot = JSON.parse(JSON.stringify(S));
  try {
    const payload = {
      user_id: cloudUser.id,
      area: 'dsa',
      item_key: 'dsa_state_v2',
      title: 'DSA Command Center progress',
      status: 'in_progress',
      data: snapshot,
      updated_at: new Date().toISOString()
    };
    const { error } = await cloudClient
      .from('tracker_items')
      .upsert(payload, { onConflict: 'user_id,area,item_key' });
    if (error) throw error;

    const dates = SCHEDULE.map((d) => {
      const dsaDone = frac(d) >= 1;
      const goalMet = isStreakDayOk(d);
      return {
        user_id: cloudUser.id,
        activity_date: d.date,
        dsa_done: dsaDone,
        web_done: false,
        goal_met: goalMet,
        updated_at: new Date().toISOString()
      };
    });
    if (dates.length) {
      const { error: e } = await cloudClient
        .from('daily_checkins')
        .upsert(dates, { onConflict: 'user_id,activity_date' });
      if (e) throw e;
    }

    if (cloudRevision === rev) {
      cloudDirty = false;
      cloudErr = '';
      cloudStatus('Synced · ' + new Date().toLocaleTimeString());
      syncPushDailyStatus();
    } else {
      cloudStatus('Saving newer changes…');
    }
  } catch (e) {
    cloudErr = e.message || String(e);
    cloudStatus('Sync error: ' + cloudErr);
  } finally {
    cloudBusy = false;
    cloudStatus(
      cloudErr
        ? 'Sync failed · ' + cloudErr
        : cloudDirty
        ? 'Unsynced changes remain'
        : 'Synced · ' + new Date().toLocaleTimeString()
    );
  }
}

function applySharedDashboard() {
  if (!sharedCache) return;
  const row = sharedCache;
  const valueEl =
    document.getElementById('sharedStreak') || document.getElementById('sharedStreakValue');
  const detailEl = document.getElementById('sharedStreakDetail');
  const members = Array.isArray(row.members) ? row.members : [];
  const done = members.length
    ? members.filter((x) => !!x.goal_met).length
    : Number(row.today_completed_members || 0);
  const total = Number(row.member_count || members.length || 2);
  const curStreak = Number(row.current_streak || 0);
  if (valueEl) {
    valueEl.textContent = curStreak + ' day' + (curStreak === 1 ? '' : 's');
  }
  const flameWrap = document.getElementById('friendFlameWrap');
  if (flameWrap && typeof streakTier === 'function' && typeof flameSVG === 'function') {
    const t = streakTier(curStreak);
    flameWrap.innerHTML = flameSVG(t, 'friend-flame-svg');
    const card = flameWrap.closest('.friend-streak-card');
    if (card) card.setAttribute('data-tier', t.id);
  }
  if (detailEl) {
    detailEl.textContent = `Today: ${done}/${total} members completed · Best: ${Number(row.best_streak || 0)} days`;
  }
  const bestEl = document.getElementById('friendBestStreak');
  if (bestEl) bestEl.textContent = Number(row.best_streak || 0) + ' days';
  const todayEl = document.getElementById('friendTodayCount');
  if (todayEl) todayEl.textContent = done + ' / ' + total + ' complete';
  const msgEl = document.getElementById('friendStreakMessage');
  if (msgEl) {
    msgEl.textContent =
      done === total && total === 2
        ? '🔥 Both daily goals complete — streak extended!'
        : done === 0
        ? 'Waiting for both daily check-ins…'
        : done === 1
        ? 'One friend is done. One more to keep the streak alive!'
        : 'Waiting for the group to be ready…';
  }
}

async function refreshShared() {
  if (!cloudClient || !cloudUser || !cloudReady) return;
  try {
    const { data, error } = await cloudClient.rpc('get_shared_streak_dashboard', {
      p_group_id: GROUP_ID
    });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('No shared streak result returned');
    sharedCache = row;
    const members = Array.isArray(row.members) ? row.members : [];
    const b =
      members.find((x) => x.user_id === 'f38af73d-6e90-42f7-8a3d-2d38dec37d64') ||
      members.find((x) => String(x.display_name || '').toLowerCase() === 'bhumi');
    if (b) {
      peerCache.dsaDone = !!b.dsa_done;
      peerCache.webDone = !!b.web_done;
      peerCache.goalMet = !!b.goal_met;
    }
    applySharedDashboard();
    applyPeerProgress();
  } catch (err) {
    const msgEl = document.getElementById('friendStreakMessage');
    if (msgEl) msgEl.textContent = 'Shared streak unavailable: ' + (err.message || String(err));
    console.warn('Shared streak refresh failed:', err);
  }
}

function refreshOwnProgress() {
  const totalDone = SCHEDULE.flatMap(items).filter((x) => S.done[x[0]]).length;
  const todayDate = today();
  const todayEntry = SCHEDULE.find((d) => d.date === todayDate);
  const dsaToday = todayEntry ? frac(todayEntry) >= 1 : false;
  const dsToday = hasDSCompletedOn(todayDate);
  const goalToday = todayEntry ? isStreakDayOk(todayEntry) : false;

  const dsaEl = document.getElementById('tanshuDsaStatus');
  if (dsaEl) {
    dsaEl.textContent = dsaToday ? 'Completed' : 'Pending';
    dsaEl.classList.toggle('pending', !dsaToday);
  }
  const dsEl = document.getElementById('tanshuDsStatus');
  if (dsEl) {
    dsEl.textContent = dsToday ? 'Completed' : 'Pending';
    dsEl.classList.toggle('pending', !dsToday);
  }
  const pill = document.getElementById('tanshuOverallStatus');
  if (pill) {
    pill.textContent = goalToday ? 'Completed' : 'In progress';
    pill.classList.toggle('pending', !goalToday);
  }
  const foot = document.getElementById('tanshuTaskCount');
  if (foot) foot.textContent = `${totalDone} DSA tasks completed`;
}

function applyPeerProgress() {
  const ds = document.getElementById('bhumiDsaStatus');
  const ws = document.getElementById('bhumiWebStatus');
  const foot = document.getElementById('bhumiTaskCount');
  const pill = document.getElementById('bhumiOverallStatus');
  if (ds) {
    ds.textContent = peerCache.dsaDone ? 'Completed' : 'Pending';
    ds.classList.toggle('pending', !peerCache.dsaDone);
  }
  if (ws) {
    ws.textContent = peerCache.webDone ? 'Completed' : 'Pending';
    ws.classList.toggle('pending', !peerCache.webDone);
  }
  if (pill) {
    pill.textContent = peerCache.goalMet ? 'Completed' : 'In progress';
    pill.classList.toggle('pending', !peerCache.goalMet);
  }
  if (foot) foot.textContent = peerCache.foot;
}

async function refreshPeerProgress() {
  try {
    if (!cloudClient || !cloudUser) return;
    const { data, error } = await cloudClient
      .from('tracker_items')
      .select('user_id,area,item_key,data,updated_at')
      .neq('user_id', cloudUser.id);
    if (error) throw error;
    const rows = data || [];
    const countDone = (obj) => Object.values(obj || {}).filter(Boolean).length;
    const d = rows.find((x) => x.area === 'dsa' && x.item_key === 'bhumi_dsa_v1');
    const w = rows.find((x) => x.area === 'web' && x.item_key === 'bhumi_web_v1');
    const dCount = countDone(d?.data?.done);
    const wCount = countDone(w?.data?.done);
    peerCache.foot = `DSA: ${dCount} tasks completed · Web Development: ${wCount} milestones completed`;
    applyPeerProgress();
  } catch (e) {
    peerCache.foot = 'Friend progress unavailable: ' + (e.message || e);
    applyPeerProgress();
  }
}

async function startCloud() {
  if (cloudStarted) return;
  try {
    const {
      data: { session }
    } = await cloudClient.auth.getSession();
    if (!session) {
      cloudStatus('Please sign in');
      return;
    }
    cloudUser = session.user;
    if (cloudUser.id !== EXPECTED_USER) {
      await cloudClient.auth.signOut();
      throw new Error('This HTML is assigned to Tanshu’s account. Sign in with the correct account.');
    }
    document.getElementById('cloudGate').style.display = 'none';
    cloudReady = true;
    cloudStarted = true;
    cloudStatus('Connected · syncing…');
    refreshOwnProgress();
    await pullCloud(true);
    await pushCloud();
    await initPushNotifications();
    syncPushDailyStatus();
    await refreshShared();
    await refreshPeerProgress();
    if (!cloudPollTimer) {
      cloudPollTimer = setInterval(() => {
        if (!document.hidden && cloudReady && !cloudBusy) {
          refreshShared();
          refreshPeerProgress();
        }
      }, 60000);
    }
  } catch (e) {
    cloudMsg(e.message || String(e));
    document.getElementById('cloudGate').style.display = 'flex';
  }
}

document.getElementById('cloudLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('cloudEmail').value.trim();
  const password = document.getElementById('cloudPassword').value;
  cloudMsg('Signing in…');
  const { error } = await cloudClient.auth.signInWithPassword({ email, password });
  if (error) {
    cloudMsg(error.message);
    return;
  }
  await startCloud();
});

function initCloud() {
  const sbScript = document.createElement('script');
  sbScript.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2';
  sbScript.onload = () => {
    cloudClient = window.supabase.createClient(SB_URL, SB_KEY, {
      auth: {
        storageKey: 'tanshu_sb_auth_v1',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    startCloud();
  };
    sbScript.onerror = () => cloudMsg('Could not load Supabase client. Check internet connection.');
  document.head.appendChild(sbScript);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function dailyPushSummary() {
  const todayDate = today();
  const todayEntry = SCHEDULE.find((d) => d.date === todayDate);
  const dsaDone = todayEntry ? frac(todayEntry) >= 1 : true;
  const dsDone = hasDSCompletedOn(todayDate);
  const goalMet = todayEntry ? isStreakDayOk(todayEntry) : dsDone;
  const [sk] = streak();
  return {
    date: todayDate,
    dsaDone,
    dsDone,
    goalMet,
    streak: sk
  };
}

async function getSupabaseAccessToken() {
  if (!cloudClient) return '';
  try {
    const {
      data: { session }
    } = await cloudClient.auth.getSession();
    return session?.access_token || '';
  } catch (_) {
    return '';
  }
}

async function callPushApi(body) {
  const token = await getSupabaseAccessToken();
  if (!token) throw new Error('Sign in first so alerts link to your account.');
  const res = await fetch('/api/push-sync', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + token
    },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

async function syncPushDailyStatus() {
  if (!cloudReady || !cloudUser) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  try {
    const token = await getSupabaseAccessToken();
    if (!token) return;
    await fetch('/api/push-sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + token
      },
      body: JSON.stringify({
        action: 'sync',
        daily: dailyPushSummary()
      })
    });
  } catch (_) {}
}

function refreshPushButtonUI() {
  const btn = document.getElementById('pushBtn');
  const testBtn = document.getElementById('pushTestBtn');
  if (btn) {
    btn.classList.toggle('on', pushSubscribed);
    btn.disabled = pushBusy;
    btn.textContent = pushBusy ? '🔔 …' : pushSubscribed ? '🔔 Alerts On' : '🔔 Alerts';
    btn.title = pushSubscribed
      ? 'Daily mobile alerts active (8 AM, 6 PM, 11 PM IST) · Click to disable on this device'
      : 'Enable mobile push reminders at 8 AM, 6 PM & 11 PM IST';
  }
  if (testBtn) {
    testBtn.style.display = pushSubscribed ? '' : 'none';
    testBtn.disabled = pushBusy;
  }
}

async function initPushNotifications() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') return;
  try {
    pushReg = await navigator.serviceWorker.register('/sw.js');
    if ('PushManager' in window) {
      const sub = await pushReg.pushManager.getSubscription();
      pushSubscribed = Boolean(sub);
      if (sub) {
        callPushApi({ action: 'subscribe', subscription: sub.toJSON(), daily: dailyPushSummary() }).catch(() => {});
      }
    }
  } catch (err) {
    console.warn('Service worker registration failed:', err);
  }
  refreshPushButtonUI();
}

async function togglePushNotifications() {
  if (pushBusy) return;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

  if (isIos && !isStandalone) {
    alert('On iPhone: tap the Safari Share button -> "Add to Home Screen", then open the app from your Home Screen icon and tap Alerts.');
    return;
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    alert('Web Push notifications are not supported in this browser.');
    return;
  }
  if (location.protocol !== 'https:' && location.hostname !== 'localhost') {
    alert('Push alerts require HTTPS (open https://tanshu-dsa-tracker.vercel.app/).');
    return;
  }

  pushBusy = true;
  refreshPushButtonUI();
  try {
    if (!pushReg) {
      pushReg = await navigator.serviceWorker.register('/sw.js');
    }
    await navigator.serviceWorker.ready;

    if (pushSubscribed) {
      const existing = await pushReg.pushManager.getSubscription();
      if (existing) {
        await callPushApi({ action: 'unsubscribe', endpoint: existing.endpoint }).catch(() => {});
        await existing.unsubscribe();
      }
      pushSubscribed = false;
      cloudStatus('Mobile push alerts turned off for this device');
    } else {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        throw new Error('Notification permission was not granted.');
      }
      const cfgRes = await fetch('/api/push-config');
      const cfg = await cfgRes.json();
      if (!cfgRes.ok || !cfg.publicKey) {
        throw new Error(cfg.error || 'VAPID public key missing on server.');
      }
      let sub = await pushReg.pushManager.getSubscription();
      if (!sub) {
        sub = await pushReg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(cfg.publicKey)
        });
      }
      const res = await callPushApi({
        action: 'test',
        subscription: sub.toJSON(),
        daily: dailyPushSummary()
      });
      pushSubscribed = true;
      cloudStatus(res.sent ? 'Mobile alerts active · test notification sent!' : 'Subscribed · check notification settings');
    }
  } catch (err) {
    alert('Could not update notifications: ' + (err.message || err));
  } finally {
    pushBusy = false;
    refreshPushButtonUI();
  }
}

async function testPushNotification() {
  if (pushBusy || !pushSubscribed) return;
  pushBusy = true;
  refreshPushButtonUI();
  try {
    const existing = pushReg ? await pushReg.pushManager.getSubscription() : null;
    const res = await callPushApi({
      action: 'test',
      subscription: existing ? existing.toJSON() : undefined,
      daily: dailyPushSummary()
    });
    cloudStatus(res.sent ? 'Test notification sent!' : 'No active subscription delivered');
  } catch (err) {
    alert('Test ping failed: ' + (err.message || err));
  } finally {
    pushBusy = false;
    refreshPushButtonUI();
  }
}
