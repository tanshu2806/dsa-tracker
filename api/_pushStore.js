import { get, put } from '@vercel/blob';
import { sendNotification, setVapidDetails } from 'web-push';

const SB_URL = 'https://sjkcavtvikftahvzcioc.supabase.co';
const SB_KEY = 'sb_publishable_ArgqW2RmW0Czh8tiXYG_6A__8jtSh3z';
const EXPECTED_USER = '55d1f4fd-29e2-45e8-8435-9e78b73d0e88';
const BLOB_PATH = 'push/state.json';

export async function verifyTanshuAuth(request) {
  const authHeader = request.headers.get('authorization') || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const res = await fetch(`${SB_URL}/auth/v1/user`, {
      headers: {
        apikey: SB_KEY,
        Authorization: `Bearer ${token}`
      }
    });
    if (!res.ok) return null;
    const user = await res.json();
    if (!user || user.id !== EXPECTED_USER) return null;
    return user;
  } catch (err) {
    console.error('Supabase auth verification failed:', err);
    return null;
  }
}

export function configureWebPush() {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'mailto:tanishktanshu@gmail.com';
  if (!pub || !priv) {
    throw new Error('Missing VAPID_PUBLIC_KEY or VAPID_PRIVATE_KEY');
  }
  setVapidDetails(subject, pub, priv);
}

export async function loadPushState() {
  try {
    const result = await get(BLOB_PATH, { access: 'private', useCache: false });
    if (!result || result.statusCode !== 200 || !result.stream) {
      return { subscriptions: [], daily: null, sentExecutionIds: [] };
    }
    const parsed = await new Response(result.stream).json();
    return {
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      daily: parsed.daily || null,
      sentExecutionIds: Array.isArray(parsed.sentExecutionIds) ? parsed.sentExecutionIds : []
    };
  } catch (err) {
    const msg = String(err?.message || err);
    if (err?.name === 'BlobNotFoundError' || msg.includes('not found') || msg.includes('404')) {
      return { subscriptions: [], daily: null, sentExecutionIds: [] };
    }
    throw err;
  }
}

export async function savePushState(state) {
  const clean = {
    subscriptions: Array.isArray(state.subscriptions) ? state.subscriptions : [],
    daily: state.daily || null,
    sentExecutionIds: (Array.isArray(state.sentExecutionIds) ? state.sentExecutionIds : []).slice(-30)
  };
  await put(BLOB_PATH, JSON.stringify(clean), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: 'application/json'
  });
}

export function istNowParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour) % 24
  };
}

export async function sendToSubscriptions(subscriptions, payloadObj, targetEndpoint = null) {
  configureWebPush();
  const payload = JSON.stringify(payloadObj);
  const targets = targetEndpoint
    ? subscriptions.filter((s) => s.endpoint === targetEndpoint)
    : subscriptions;

  const expiredEndpoints = new Set();
  let sent = 0;
  let failed = 0;

  await Promise.all(
    targets.map(async (sub) => {
      try {
        await sendNotification(sub, payload, { TTL: 3600 });
        sent++;
      } catch (err) {
        const code = err?.statusCode || err?.status;
        if (code === 404 || code === 410) {
          expiredEndpoints.add(sub.endpoint);
        } else {
          failed++;
          console.error('Web Push delivery error:', code, err?.body || err?.message);
        }
      }
    })
  );

  return {
    sent,
    failed,
    expiredEndpoints,
    remaining: subscriptions.filter((s) => !expiredEndpoints.has(s.endpoint))
  };
}
