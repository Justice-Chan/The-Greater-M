// Moodle's mobile web service, for the optional background updates. Loaded only by the
// service worker and the options page, never on a web page.
// The token can do whatever the Moodle app can, so only the read functions below are
// callable, it goes in the request body (never a URL), and it is not in SYNCED_KEYS.
// It is kept in the extension's own IndexedDB: unlike storage.local, scripts running on web
// pages cannot read that. `backgroundAccount` in storage.local only says who is connected.
(function (TBM) {
  const ext = globalThis.browser ?? chrome;
  const ORIGIN = 'https://moodle.ncku.edu.tw';
  const SERVICE = 'moodle_mobile_app';
  const TIMEOUT_MS = 20 * 1000;
  const NEWEST_FIRST = 3; // SORTORDER_CREATED_DESC in Moodle 3.8's mod_forum

  const READ_FUNCTIONS = new Set([
    'core_webservice_get_site_info',
    'core_calendar_get_action_events_by_timesort',
    'core_enrol_get_users_courses',
    'mod_forum_get_forums_by_courses',
    'mod_forum_get_forum_discussions',
    'mod_assign_get_assignments',
    'mod_assign_get_submission_status'
  ]);

  class MoodleError extends Error {
    constructor(code, message) {
      super(message || code);
      this.code = code;
    }
  }

  /** { courseids: [5, 6] } → courseids[0]=5&courseids[1]=6, the way Moodle's REST server reads it. */
  function encodeParams(params) {
    const body = new URLSearchParams();
    const add = (key, value) => {
      if (value !== null && typeof value === 'object') {
        for (const [name, item] of Object.entries(value)) add(`${key}[${name}]`, item);
      } else {
        body.append(key, String(value));
      }
    };
    for (const [key, value] of Object.entries(params)) add(key, value);
    return body;
  }

  async function post(path, params) {
    const response = await fetch(ORIGIN + path, {
      method: 'POST',
      credentials: 'omit', // independent of the browser's own Moodle session
      body: encodeParams(params),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    if (!response.ok) throw new MoodleError('http', `HTTP ${response.status}`);
    const data = await response.json();
    if (data?.errorcode || data?.exception || data?.error) {
      throw new MoodleError(data.errorcode ?? 'unknown', data.message ?? data.error);
    }
    return data;
  }

  async function callWithToken(token, wsfunction, params = {}) {
    if (!READ_FUNCTIONS.has(wsfunction)) throw new Error('Not an allowed function: ' + wsfunction);
    return post('/webservice/rest/server.php', {
      ...params, wstoken: token, wsfunction, moodlewsrestformat: 'json'
    });
  }

  /** Trade the password for a token. The password is used for this one request only. */
  async function connectAccount(username, password) {
    const { token } = await post('/login/token.php', { username, password, service: SERVICE });
    if (!token) throw new MoodleError('unknown', 'No token returned');
    const info = await callWithToken(token, 'core_webservice_get_site_info');
    return { token, userid: info.userid, fullname: TBM.decodeEntities(info.fullname) };
  }

  async function fetchDeadlines(token) {
    const data = await callWithToken(token, 'core_calendar_get_action_events_by_timesort', {
      timesortfrom: Math.floor(Date.now() / 1000), limitnum: 50
    });
    return data.events.map(TBM.simplifyEvent);
  }

  /**
   * This semester's courses [{ id, zh }] and the 公布欄 of each [{ id, courseId, course }];
   * `enrolled` is every course, in the shape of the pages' own course list.
   */
  async function fetchCampus({ token, userid }) {
    const enrolled = await callWithToken(token, 'core_enrol_get_users_courses', { userid });
    const courses = TBM.currentCourses(enrolled, Date.now()).map(({ id, zh }) => ({ id, zh }));
    const all = enrolled.map(TBM.simplifyCourse);
    if (courses.length === 0) return { enrolled: all, courses, forums: [] };
    const names = new Map(courses.map(course => [course.id, course.zh]));
    const forums = await callWithToken(token, 'mod_forum_get_forums_by_courses', { courseids: [...names.keys()] });
    return {
      enrolled: all,
      courses,
      forums: forums
        .filter(forum => forum.type === 'news')
        .map(forum => ({ id: forum.id, courseId: forum.course, course: names.get(forum.course) ?? '' }))
    };
  }

  /** Every assignment of these courses, as Moodle describes them (no submission status). */
  async function fetchAssignments(token, courses) {
    if (courses.length === 0) return [];
    const data = await callWithToken(token, 'mod_assign_get_assignments', { courseids: courses.map(course => course.id) });
    return data.courses.flatMap(course => course.assignments);
  }

  async function fetchAssignmentStatus(token, assignment, course) {
    const status = await callWithToken(token, 'mod_assign_get_submission_status', { assignid: assignment.id });
    return TBM.simplifyAssignment(assignment, status, course, Date.now());
  }

  async function fetchForumNews(token, forum) {
    const data = await callWithToken(token, 'mod_forum_get_forum_discussions', {
      forumid: forum.id, sortorder: NEWEST_FIRST, page: 0, perpage: 10
    });
    return data.discussions.map(discussion => TBM.simplifyNews(discussion, forum));
  }

  // ----- the connected account -----

  /** Run `use(store)` on the token store (connection id → token) and return its request's result. */
  async function tokenStore(mode, use) {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tbm-account', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('tokens');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = db.transaction('tokens', mode);
        const request = use(transaction.objectStore('tokens'));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }

  /** Remember a connected account. Every connection gets its own id, so an old one is recognizable. */
  async function saveAccount({ token, userid, fullname }) {
    const id = crypto.randomUUID();
    await tokenStore('readwrite', store => { store.clear(); return store.put(token, id); });
    await ext.storage.local.set({ backgroundAccount: { id, userid, fullname } });
    return { id, userid, fullname, token };
  }

  async function forgetAccount(id) {
    await ext.storage.local.remove(['backgroundAccount']);
    await tokenStore('readwrite', store => store.delete(id));
  }

  /** The connected account with its token, or null. */
  async function loadAccount() {
    const { backgroundAccount: account } = await ext.storage.local.get({ backgroundAccount: null });
    if (!account) return null;
    if (account.token) return saveAccount(account); // saved by an older version: move it
    const token = await tokenStore('readonly', store => store.get(account.id));
    if (token) return { ...account, token };
    // The browser cleared the token: ask to connect again.
    await forgetAccount(account.id);
    await ext.storage.local.set({ backgroundStatus: { time: Date.now(), okTime: null, error: 'invalidtoken' } });
    return null;
  }

  async function isConnected(id) {
    return (await ext.storage.local.get({ backgroundAccount: null })).backgroundAccount?.id === id;
  }

  Object.assign(TBM, { saveAccount, forgetAccount, loadAccount, isConnected, MoodleError, encodeParams, callWithToken, connectAccount, fetchDeadlines, fetchCampus, fetchForumNews, fetchAssignments, fetchAssignmentStatus });
})(globalThis.TBM ??= {});
