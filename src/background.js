// Service worker: extension icon badge, system reminders and background updates.
// Badge and reminders work from the deadline data cached whenever a Moodle page is open.
// Only when the user has connected an account (options page) does this contact Moodle itself,
// with the app token, to refresh the deadlines, look for new announcements and check
// which assignments have been handed in.
importScripts('core.js', 'token-api.js');

const TBM = globalThis.TBM;
const TICK = 'tbm:tick';
const FETCH = 'tbm:fetch';
const FETCH_MINUTES = 120;
const CAMPUS_TTL_MS = 24 * 3600 * 1000; // courses rarely change
const ASSIGNMENT_DAYS = 45; // how long after the deadline an assignment stays listed
const STATUS_BATCH = 4;
const MAX_NEWS_NOTIFICATIONS = 3;
const NEWS_PREFIX = 'tbm:news:';
const MOODLE_HOME = 'https://moodle.ncku.edu.tw/my/';
// Same as --tbm-fill-urgent / --tbm-fill-soon in styles/tokens.css.
const BADGE_COLORS = { urgent: '#b04a3c', soon: '#5f6263' };

async function readState() {
  const data = await chrome.storage.local.get({
    'cache:deadlines': null,
    dismissedDeadlines: {},
    prefs: null
  });
  return {
    events: data['cache:deadlines']?.value ?? [],
    dismissed: data.dismissedDeadlines ?? {},
    prefs: TBM.readPrefs(data.prefs)
  };
}

async function updateBadge({ events, dismissed }) {
  const { count, tone } = TBM.badgeState(events, { now: Date.now(), dismissed });
  await chrome.action.setBadgeText({ text: count ? String(count) : '' });
  if (count) await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLORS[tone] ?? BADGE_COLORS.soon });
}

/** Make the reminder alarms match the cached deadlines (and the notify setting). */
async function scheduleReminders({ events, dismissed, prefs }) {
  const wanted = prefs.notify ? TBM.planReminders(events, { now: Date.now(), dismissed }) : [];
  const wantedByName = new Map(wanted.map(reminder => [reminder.name, reminder]));
  const existing = (await chrome.alarms.getAll()).filter(alarm => TBM.parseReminder(alarm.name));

  const kept = new Set();
  for (const alarm of existing) {
    const reminder = wantedByName.get(alarm.name);
    if (reminder && Math.abs(alarm.scheduledTime - reminder.when) < 60 * 1000) kept.add(alarm.name);
    else await chrome.alarms.clear(alarm.name);
  }
  for (const reminder of wanted) {
    if (!kept.has(reminder.name)) await chrome.alarms.create(reminder.name, { when: reminder.when });
  }
}

async function sync() {
  // Alarms may be cleared on browser restart; keep the periodic badge refresh alive.
  if (!(await chrome.alarms.get(TICK))) await chrome.alarms.create(TICK, { periodInMinutes: 30 });
  const { backgroundAccount } = await chrome.storage.local.get({ backgroundAccount: null });
  const fetching = await chrome.alarms.get(FETCH);
  if (backgroundAccount && !fetching) await chrome.alarms.create(FETCH, { periodInMinutes: FETCH_MINUTES });
  if (!backgroundAccount && fetching) await chrome.alarms.clear(FETCH);
  const state = await readState();
  await Promise.all([updateBadge(state), scheduleReminders(state)]);
}

// ----- background updates (optional; needs a connected account) -----

let refreshing = null;

/** Refresh from Moodle, unless the last try was under `maxAgeMs` ago. One run at a time. */
function refresh(maxAgeMs = 0) {
  refreshing ??= runRefresh(maxAgeMs)
    .catch(error => console.warn('[The Greater M] background update failed:', error))
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function runRefresh(maxAgeMs) {
  const account = await TBM.loadAccount();
  const { backgroundStatus: last } = await chrome.storage.local.get({ backgroundStatus: null });
  if (!account || (last && Date.now() - last.time < maxAgeMs)) return;
  // The user may disconnect, or connect again, while requests are under way.
  const stillConnected = () => TBM.isConnected(account.id);

  let error = null;
  try {
    const events = await TBM.fetchDeadlines(account.token);
    if (!(await stillConnected())) return;
    await chrome.storage.local.set({ 'cache:deadlines': { time: Date.now(), value: events } });
    const { courses, forums } = await campus(account, stillConnected);
    await refreshNews(account, forums, stillConnected);
    await refreshAssignments(account, courses, stillConnected);
  } catch (caught) {
    error = caught;
  }
  if (!(await stillConnected())) return;
  if (error?.code === 'invalidtoken') await TBM.forgetAccount(account.id);
  // `time` is the last try, `okTime` the last success.
  const time = Date.now();
  await chrome.storage.local.set({
    backgroundStatus: { time, okTime: error ? last?.okTime ?? null : time, error: error ? error.code ?? 'network' : null }
  });
  if (error) throw error;
}

/** This semester's courses and their announcement forums, cached for a day. */
async function campus(account, stillConnected) {
  const { 'cache:campus': entry, 'cache:courses2': list } =
    await chrome.storage.local.get({ 'cache:campus': null, 'cache:courses2': null });
  if (entry && list && Date.now() - entry.time < CAMPUS_TTL_MS) return entry.value;
  const { enrolled, ...value } = await TBM.fetchCampus(account);
  if (!(await stillConnected())) return value;
  const updates = { 'cache:campus': { time: Date.now(), value } };
  // The popup's course list, for a browser where no Moodle page has been opened yet.
  // Moodle pages fetch a fuller one; time 0 has the next page do so right away.
  if (!list) updates['cache:courses2'] = { time: 0, value: enrolled };
  await chrome.storage.local.set(updates);
  return value;
}

async function refreshNews(account, forums, stillConnected) {
  const fetched = [];
  let failure = null;
  // One after the other, to go easy on Moodle.
  for (const forum of forums) {
    try {
      fetched.push({ forumId: forum.id, items: await TBM.fetchForumNews(account.token, forum) });
    } catch (error) {
      if (error.code === 'invalidtoken') throw error;
      failure = error; // one closed forum must not hide the others
      console.warn('[The Greater M] announcements failed for', forum.course, error);
    }
  }
  if (failure && fetched.length === 0) throw failure;
  if (!(await stillConnected())) return;
  // Read as late as possible: a page may have marked something as read meanwhile.
  const { 'cache:news': entry, prefs } = await chrome.storage.local.get({ 'cache:news': null, prefs: null });
  const { value, added } = TBM.mergeNews(entry?.value, fetched, { forumIds: forums.map(forum => forum.id), now: Date.now() });
  await chrome.storage.local.set({ 'cache:news': { time: Date.now(), value } });
  if (TBM.readPrefs(prefs).notify) await notifyNews(added);
}

async function refreshAssignments(account, courses, stillConnected) {
  const names = new Map(courses.map(course => [course.id, course.zh]));
  const oldest = Date.now() / 1000 - ASSIGNMENT_DAYS * 24 * 3600;
  const list = (await TBM.fetchAssignments(account.token, courses))
    .filter(assignment => !assignment.duedate || assignment.duedate > oldest);
  const { 'cache:assignments': entry } = await chrome.storage.local.get({ 'cache:assignments': null });
  const known = new Map((entry?.value ?? []).map(item => [item.id, item]));

  const check = async assignment => {
    const old = known.get(assignment.cmid);
    if (TBM.assignmentSettled(old, assignment, Date.now())) return old;
    try {
      return await TBM.fetchAssignmentStatus(account.token, assignment, names.get(assignment.course) ?? '');
    } catch (error) {
      if (error.code === 'invalidtoken') throw error;
      console.warn('[The Greater M] submission status failed for', assignment.name, error);
      return old ?? null; // keep what was known
    }
  };
  const value = [];
  for (let start = 0; start < list.length; start += STATUS_BATCH) {
    value.push(...await Promise.all(list.slice(start, start + STATUS_BATCH).map(check)));
    // Also keeps the service worker from idling out during a long list.
    if (!(await stillConnected())) return;
  }
  await chrome.storage.local.set({ 'cache:assignments': { time: Date.now(), value: value.filter(Boolean) } });
}

/** The user has just looked at (or handed in) this assignment: check that one only. */
async function recheckAssignment(id) {
  const read = async () => (await chrome.storage.local.get({ 'cache:assignments': null }))['cache:assignments'];
  const account = await TBM.loadAccount();
  const item = (await read())?.value.find(candidate => candidate.id === id);
  if (!account || !item) return;
  const fresh = await TBM.fetchAssignmentStatus(account.token, item.source, item.course);
  const entry = await read();
  if (!entry || !(await TBM.isConnected(account.id))) return;
  await chrome.storage.local.set({
    'cache:assignments': { ...entry, value: entry.value.map(old => old.id === id ? fresh : old) }
  });
}

async function notifyNews(added) {
  const base = { type: 'basic', iconUrl: 'assets/icon-128.png' };
  if (added.length > MAX_NEWS_NOTIFICATIONS) {
    const courses = [...new Set(added.map(item => item.course))].join('、');
    await chrome.notifications.clear(NEWS_PREFIX + 'all');
    await chrome.notifications.create(NEWS_PREFIX + 'all', { ...base, title: `📢 ${added.length} 則新公告`, message: courses });
    return;
  }
  for (const item of added) {
    await chrome.notifications.create(NEWS_PREFIX + item.id, { ...base, title: `📢 ${item.title}`, message: item.course });
  }
}

async function openNews(notificationId) {
  const id = Number(notificationId.slice(NEWS_PREFIX.length)); // NaN for the summary
  const { 'cache:news': entry } = await chrome.storage.local.get({ 'cache:news': null });
  const item = entry?.value.items.find(candidate => candidate.id === id);
  await chrome.tabs.create({ url: item ? TBM.moodleUrl(item.url) : MOODLE_HOME });
  await chrome.notifications.clear(notificationId);
  const value = TBM.markNewsRead(entry?.value, [id]);
  if (value) await chrome.storage.local.set({ 'cache:news': { ...entry, value } });
}

/** Why a reminder should not be shown, or null to show it. */
function skipReason(event, eventId, hours, { dismissed, prefs }, now) {
  if (!prefs.notify) return '系統通知已在設定中關閉';
  if (!event) return `快取裡找不到作業 ${eventId}`;
  if (eventId in dismissed) return `作業「${event.name}」已收起（不用理）`;
  if (!TBM.reminderStillDue(event, hours, now)) return `作業「${event.name}」已截止，或有更接近的提醒`;
  return null;
}

async function showReminder(alarmName, { eventId, hours }) {
  const state = await readState();
  const event = state.events.find(item => String(item.id) === eventId);
  const now = Date.now();
  const reason = skipReason(event, eventId, hours, state, now);
  if (reason) {
    console.info('[The Greater M] reminder skipped:', reason);
    return false;
  }
  const options = {
    type: 'basic',
    iconUrl: 'assets/icon-128.png',
    title: `⏰ ${event.name}`,
    message: `${TBM.formatDue(event.timesort, now)} 截止（${TBM.formatRemaining(event.timesort, now)}）`,
    priority: 2
  };
  if (event.course) options.contextMessage = event.course;
  try {
    // Re-creating an existing id only updates it silently; clear it so the OS shows a banner.
    await chrome.notifications.clear(alarmName);
    await chrome.notifications.create(alarmName, options);
    console.info('[The Greater M] reminder shown:', event.name);
    return true;
  } catch (error) {
    console.error('[The Greater M] notification failed:', error);
    return false;
  }
}

// ----- settings sync between the user's own browsers -----
// The scripts keep reading storage.local; these keys are mirrored to and from storage.sync.
// (The manifest's fixed "key" gives every install the same extension id, which sync needs.)

const SYNCED_KEYS = ['prefs', 'courseCategory', 'themeSettings', 'dashboardRedirToDash', 'dismissedDeadlines', 'ignoredAssignments'];
const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Copy changed synced keys into the other storage area, unless it already has them. */
async function mirror(changes, target) {
  const keys = SYNCED_KEYS.filter(key => key in changes);
  if (keys.length === 0) return;
  try {
    const current = await target.get(keys);
    const updates = {};
    const removals = [];
    for (const key of keys) {
      const value = changes[key].newValue;
      if (sameValue(current[key], value)) continue; // also stops the echo of our own write
      if (value === undefined) removals.push(key);
      else updates[key] = value;
    }
    if (Object.keys(updates).length > 0) await target.set(updates);
    if (removals.length > 0) await target.remove(removals);
  } catch (error) {
    console.warn('[The Greater M] settings sync failed:', error);
  }
}

/** On start: take what other devices saved, and offer what only this one has. */
async function reconcileSync() {
  try {
    const [remote, local] = await Promise.all([
      chrome.storage.sync.get(SYNCED_KEYS), chrome.storage.local.get(SYNCED_KEYS)
    ]);
    const pull = {};
    const push = {};
    for (const key of SYNCED_KEYS) {
      if (key in remote) { if (!sameValue(remote[key], local[key])) pull[key] = remote[key]; }
      else if (key in local) push[key] = local[key];
    }
    if (Object.keys(pull).length > 0) await chrome.storage.local.set(pull);
    if (Object.keys(push).length > 0) await chrome.storage.sync.set(push);
  } catch (error) {
    console.warn('[The Greater M] settings sync failed:', error);
  }
}

// Diagnostics for the service worker console: `await tbmDebug.test()`.
globalThis.tbmDebug = {
  async test() {
    const state = await readState();
    const now = Date.now();
    const upcoming = TBM.selectDeadlines(state.events, { now, days: 365, dismissed: state.dismissed });
    console.table({
      系統通知設定: state.prefs.notify,
      快取作業數: state.events.length,
      已隱藏數: Object.keys(state.dismissed).length,
      可通知作業數: upcoming.length,
      通知權限: await chrome.notifications.getPermissionLevel()
    });
    console.table((await chrome.alarms.getAll()).map(alarm => ({
      name: alarm.name, time: new Date(alarm.scheduledTime).toLocaleString()
    })));
    if (upcoming.length === 0) {
      console.warn('[The Greater M] 沒有可以通知的作業：快取是空的，或都已隱藏。先開一個 Moodle 頁面再試。');
      return false;
    }
    return showReminder(`tbm:remind:${upcoming[0].id}:3`, { eventId: String(upcoming[0].id), hours: 3 });
  }
};

const FETCH_MS = FETCH_MINUTES * 60 * 1000;
// Installed, updated or reloaded: the new version may need data the old one did not fetch.
chrome.runtime.onInstalled.addListener(() => {
  // Left in storage by older versions.
  chrome.storage.local.remove(['customBackground', 'customHeader', 'drawerTab', 'drawerPastOpen', 'toastShownFor']).catch(console.warn);
  reconcileSync(); sync(); refresh();
});
chrome.runtime.onStartup.addListener(() => { reconcileSync(); sync(); refresh(FETCH_MS); });

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  // The popup asks for fresher data when it opens.
  if (message?.type === 'tbm:refresh') refresh(10 * 60 * 1000);
  // A Moodle page cannot open the options page itself.
  if (message?.type === 'tbm:settings') chrome.tabs.create({ url: chrome.runtime.getURL('options.html#features') });
  if (message?.type === 'tbm:assignment') {
    recheckAssignment(message.id).catch(error => console.warn('[The Greater M] submission status failed:', error));
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync') return mirror(changes, chrome.storage.local);
  if (area !== 'local') return;
  mirror(changes, chrome.storage.sync);
  if (['cache:deadlines', 'dismissedDeadlines', 'prefs', 'backgroundAccount'].some(key => key in changes)) sync();
  if (changes.backgroundAccount?.newValue) refresh(); // just connected
});

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name === TICK) return sync();
  if (alarm.name === FETCH) return refresh();
  const reminder = TBM.parseReminder(alarm.name);
  if (!reminder) return;
  await showReminder(alarm.name, reminder);
  await sync(); // the badge count may have changed
});

chrome.notifications.onClicked.addListener(async notificationId => {
  if (notificationId.startsWith(NEWS_PREFIX)) return openNews(notificationId);
  const reminder = TBM.parseReminder(notificationId);
  if (!reminder) return;
  const { events } = await readState();
  const event = events.find(item => String(item.id) === reminder.eventId);
  const url = event?.url?.startsWith('https://moodle.ncku.edu.tw/') ? event.url : MOODLE_HOME;
  await chrome.tabs.create({ url });
  await chrome.notifications.clear(notificationId);
});
