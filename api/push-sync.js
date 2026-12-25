import {
  loadPushState,
  savePushState,
  sendToSubscriptions,
  verifyTanshuAuth
} from './_pushStore.js';

function isValidSub(sub) {
  return Boolean(
    sub &&
      typeof sub.endpoint === 'string' &&
      sub.endpoint.startsWith('https://') &&
      sub.keys &&
      typeof sub.keys.p256dh === 'string' &&
      typeof sub.keys.auth === 'string'
  );
}

export async function POST(request) {
  const user = await verifyTanshuAuth(request);
  if (!user) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body;
  try {
    body = await request.json();
  } catch (_) {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  try {
    const state = await loadPushState();
    const action = body?.action || 'sync';

    if (body?.daily && typeof body.daily.date === 'string') {
      state.daily = {
        date: body.daily.date,
        dsaDone: Boolean(body.daily.dsaDone),
        dsDone: Boolean(body.daily.dsDone),
        goalMet: Boolean(body.daily.goalMet),
        streak: Number(body.daily.streak || 0),
        updatedAt: new Date().toISOString()
      };
    }

    if (action === 'subscribe' || action === 'test') {
      if (isValidSub(body?.subscription)) {
        const cleanSub = {
          endpoint: body.subscription.endpoint,
          expirationTime: body.subscription.expirationTime || null,
          keys: {
            p256dh: body.subscription.keys.p256dh,
            auth: body.subscription.keys.auth
          }
        };
        const idx = state.subscriptions.findIndex((s) => s.endpoint === cleanSub.endpoint);
        if (idx >= 0) state.subscriptions[idx] = cleanSub;
        else state.subscriptions.push(cleanSub);
      } else if (action === 'subscribe') {
        return Response.json({ error: 'Invalid push subscription' }, { status: 400 });
      }
    } else if (action === 'unsubscribe') {
      const ep = body?.endpoint || body?.subscription?.endpoint;
      if (ep) {
        state.subscriptions = state.subscriptions.filter((s) => s.endpoint !== ep);
      }
    }

    if (action === 'test') {
      const targetEndpoint = isValidSub(body?.subscription) ? body.subscription.endpoint : null;
      const result = await sendToSubscriptions(
        state.subscriptions,
        {
          title: 'DSA Command Center',
          body: 'Mobile reminders are active! You will get pings at 8 AM, 6 PM, and 11 PM IST if today is still pending.',
          url: '/',
          tag: 'dsa-test-ping'
        },
        targetEndpoint
      );
      state.subscriptions = result.remaining;
      await savePushState(state);
      return Response.json({
        ok: result.sent > 0,
        sent: result.sent,
        failed: result.failed,
        count: state.subscriptions.length
      });
    }

    await savePushState(state);
    return Response.json({ ok: true, count: state.subscriptions.length });
  } catch (err) {
    console.error('push-sync failed:', err);
    return Response.json({ error: err?.message || 'Internal error' }, { status: 500 });
  }
}
