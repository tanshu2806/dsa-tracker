import { handleSchedule } from '@vercel/schedules';
import {
  istNowParts,
  loadPushState,
  savePushState,
  sendToSubscriptions
} from './_pushStore.js';

function buildReminderCopy(daily, ist) {
  const sameDay = daily && daily.date === ist.date;
  const streakCount = Number(daily?.streak || 0);
  const dsaDone = sameDay ? Boolean(daily.dsaDone) : false;
  const dsDone = sameDay ? Boolean(daily.dsDone) : false;

  const missing = [];
  if (!dsaDone) missing.push('DSA');
  if (!dsDone) missing.push('1 DS lecture');
  const pendingLabel = missing.length ? missing.join(' + ') : 'DSA + 1 DS lecture';

  if (ist.hour < 12) {
    return {
      title: 'Morning check-in · DSA Command Center',
      body: `Knock out today's ${pendingLabel}${streakCount > 0 ? ` to protect your ${streakCount}-day streak` : ''}.`,
      url: '/',
      tag: `dsa-reminder-${ist.date}-am`
    };
  }
  if (ist.hour < 21) {
    return {
      title: 'Evening reminder · Keep your streak alive',
      body: `Still pending today: ${pendingLabel}${streakCount > 0 ? ` (current streak: ${streakCount}d)` : ''}.`,
      url: '/',
      tag: `dsa-reminder-${ist.date}-pm`
    };
  }
  return {
    title: 'Final call before midnight!',
    body: `Only ~1 hour left today — finish ${pendingLabel}${streakCount > 0 ? ` to keep your ${streakCount}-day streak!` : '!'}`,
    url: '/',
    tag: `dsa-reminder-${ist.date}-night`
  };
}

export const POST = handleSchedule(async (metadata) => {
  const state = await loadPushState();
  if (state.sentExecutionIds.includes(metadata.executionId)) {
    return;
  }

  const ist = istNowParts(metadata.scheduledAt || new Date());
  if (!state.subscriptions.length) {
    state.sentExecutionIds.push(metadata.executionId);
    await savePushState(state);
    return;
  }

  // Skip notification if today's streak goal (DSA + 1 DS lecture) is already marked complete
  if (state.daily && state.daily.date === ist.date && state.daily.goalMet) {
    state.sentExecutionIds.push(metadata.executionId);
    await savePushState(state);
    return;
  }

  const payload = buildReminderCopy(state.daily, ist);
  const result = await sendToSubscriptions(state.subscriptions, payload);
  state.subscriptions = result.remaining;
  state.sentExecutionIds.push(metadata.executionId);
  await savePushState(state);
});
