// Toolbar popup: what is due, from the deadline cache the Moodle tabs keep fresh.
// It never calls Moodle itself; opening any Moodle page refreshes the data, and so does
// the service worker when background updates are on.
(function (TBM) {
  const ext = globalThis.browser ?? chrome;
  const el = TBM.el;
  const MOODLE_HOME = 'https://moodle.ncku.edu.tw/my/';
  const MAX_ITEMS = 5;
  const MAX_NEWS = 3;
  const STALE_MS = 3 * 3600 * 1000;

  const content = document.getElementById('content');
  let state = null;
  let hiddenOpen = false;

  /** Moodle links only, opened in a new tab; the popup closes behind it. */
  function open(url) {
    const safe = String(url ?? '').startsWith('https://moodle.ncku.edu.tw/') ? url : MOODLE_HOME;
    ext.tabs.create({ url: safe });
    window.close();
  }

  function link(url, attrs, ...children) {
    return el('a', {
      ...attrs,
      href: url,
      onclick: event => { event.preventDefault(); open(url); }
    }, ...children);
  }

  function hide(row, on) {
    const { dismissed, ignored, assignments } = state;
    ext.storage.local.set(TBM.hideWork(row, on, { dismissed, ignored, assignments })).catch(console.warn);
  }

  function workRow(row, now, action) {
    const due = row.due ? TBM.formatDue(row.due, now) : '沒有期限';
    return el('li', { class: ['row', row.tone, row.hidden && 'shown'].filter(Boolean).join(' ') },
      link(row.url, { title: [row.title, row.course].filter(Boolean).join('\n') },
        el('span', { class: 'name' }, row.title),
        el('span', { class: 'meta' },
          el('span', { class: 'due' }, due),
          [row.course, row.label !== '尚未繳交' && row.label].filter(Boolean).map(text => ' · ' + text))),
      el('button', { type: 'button', 'aria-label': `${action}：${row.title}`, onclick: () => hide(row, action === '不用理') }, action));
  }

  function workSection(now) {
    const { days } = state.prefs;
    const work = TBM.homeWork(state.events, state.assignments, { now, days, dismissed: state.dismissed, ignored: state.ignored });
    const rows = [...work.late, ...work.due];
    const hidden = work.done.filter(row => row.hidden);
    if (hidden.length === 0) hiddenOpen = false;
    const rest = rows.length - MAX_ITEMS;
    return el('section', { 'aria-label': '要交的作業' },
      el('h2', {}, work.due.length > 0 ? `${days} 天內有 ${work.due.length} 份作業要交`
        : work.late.length > 0 ? `有 ${work.late.length} 份作業逾期，還能交` : `${days} 天內沒有要交的作業`),
      el('ul', {}, rows.slice(0, MAX_ITEMS).map(row => workRow(row, now, '不用理'))),
      (rest > 0 || work.later.length > 0 || hidden.length > 0) && el('p', { class: 'foot muted' },
        rest > 0 && link(MOODLE_HOME, { class: 'plain' }, `還有 ${rest} 份`),
        work.later.length > 0 && link(MOODLE_HOME, { class: 'plain' }, `之後還有 ${work.later.length} 份`),
        hidden.length > 0 && el('button', {
          type: 'button', 'aria-expanded': String(hiddenOpen), onclick: () => { hiddenOpen = !hiddenOpen; render(); }
        }, `已收起 ${hidden.length} 份`)),
      hiddenOpen && el('ul', {}, hidden.map(row => workRow({ ...row, tone: null }, now, '復原'))));
  }

  async function markRead(ids) {
    const { 'cache:news': entry } = await ext.storage.local.get({ 'cache:news': null });
    const value = TBM.markNewsRead(entry?.value, ids);
    if (value) await ext.storage.local.set({ 'cache:news': { ...entry, value } });
  }

  /** Unread announcements first; read ones only fill the remaining rows. */
  function newsSection(now) {
    const recent = TBM.recentNews(state.news, now);
    if (recent.length === 0) return null;
    const unread = recent.filter(item => item.unread);
    const shown = [...unread, ...recent.filter(item => !item.unread)].slice(0, MAX_NEWS);
    return el('section', { 'aria-label': '課程公告' },
      el('h2', {}, unread.length > 0 ? '新公告' : '公告'),
      el('ul', {}, shown.map(item => el('li', { class: item.unread ? 'row unread' : 'row' },
        el('a', {
          href: item.url,
          title: [item.title, [item.course, item.author].filter(Boolean).join(' · '), item.excerpt].filter(Boolean).join('\n'),
          onclick: async event => {
            event.preventDefault();
            await markRead([item.id]).catch(console.warn); // before the popup closes
            open(item.url);
          }
        },
          el('span', { class: 'name' }, item.title),
          el('span', { class: 'meta' }, [item.exam && '考試', item.course, TBM.formatPosted(item.time, now)].filter(Boolean).join(' · ')))))),
      unread.length > 0 && el('p', { class: 'foot muted' },
        unread.length > MAX_NEWS && link(MOODLE_HOME, { class: 'plain' }, `還有 ${unread.length - MAX_NEWS} 則新的`),
        el('button', { type: 'button', onclick: () => markRead(unread.map(item => item.id)).catch(console.warn) }, '全部標為已讀')));
  }

  function coursesSection(now) {
    if (state.courses.length === 0) return null;
    const groups = TBM.groupCourses(state.courses, now);
    const dept = state.prefs.dept || TBM.homeDept(state.courses);
    const parts = TBM.courseSections(groups.current, { dept, overrides: state.overrides });
    if (parts.length === 0) return null;
    return el('section', { class: 'courses', 'aria-label': '本學期課程' },
      el('h2', {}, '課程'),
      parts.map(({ title, courses }) => el('div', { class: parts.length > 1 && 'group' },
        parts.length > 1 && el('h3', {}, title), // a single group needs no label
        el('ul', { 'aria-label': title }, courses.map(course =>
          el('li', {}, link(course.url, { class: 'plain', title: course.fullname }, course.zh)))))));
  }

  function freshness(now) {
    const label = document.getElementById('freshness');
    if (!state.connected && state.status?.error === 'invalidtoken') {
      label.textContent = '背景更新已停止，請到設定重新連結。';
      return;
    }
    if (!state.updated) {
      label.textContent = '還沒有資料：先開一次 Moodle。';
      return;
    }
    const minutes = Math.round((now - state.updated) / 60000);
    const ago = minutes < 1 ? '剛剛' : minutes < 60 ? `${minutes} 分鐘前` : `${Math.round(minutes / 60)} 小時前`;
    label.textContent = `更新於 ${ago}`;
    label.title = now - state.updated > STALE_MS ? '開啟任一個 Moodle 頁面就會更新' : '';
  }

  function render() {
    if (!state) return;
    const now = Date.now();
    content.replaceChildren(...[
      state.updated ? workSection(now) : el('section', {}, el('h2', {}, '還沒有資料'), el('p', { class: 'muted' }, '登入 Moodle 後，這裡會列出要交的作業。')),
      newsSection(now),
      coursesSection(now)
    ].filter(Boolean));
    freshness(now);
  }

  async function load() {
    const data = await ext.storage.local.get({
      'cache:deadlines': null, 'cache:courses2': null, dismissedDeadlines: {}, prefs: null, courseCategory: {},
      'cache:news': null, 'cache:assignments': null, ignoredAssignments: {}, backgroundAccount: null, backgroundStatus: null
    });
    state = {
      events: data['cache:deadlines']?.value ?? [],
      updated: data['cache:deadlines']?.time ?? null,
      courses: data['cache:courses2']?.value ?? [],
      dismissed: TBM.pruneDismissed(data.dismissedDeadlines ?? {}, Date.now()),
      prefs: TBM.readPrefs(data.prefs),
      overrides: data.courseCategory ?? {},
      news: data['cache:news']?.value.items ?? [],
      assignments: data['cache:assignments']?.value ?? [],
      ignored: data.ignoredAssignments ?? {},
      connected: !!data.backgroundAccount,
      status: data.backgroundStatus
    };
    render();
  }

  document.getElementById('open-moodle').addEventListener('click', () => open(MOODLE_HOME));
  document.getElementById('open-settings').addEventListener('click', () => {
    ext.runtime.openOptionsPage();
    window.close();
  });
  const mac = /Mac/i.test(navigator.userAgentData?.platform ?? navigator.platform);
  document.getElementById('shortcut-hint').append('Moodle 上按 ', el('kbd', {}, mac ? '⌘K' : 'Ctrl K'), ' 找課程');

  ext.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && ['cache:deadlines', 'cache:courses2', 'dismissedDeadlines', 'prefs', 'courseCategory', 'cache:news', 'cache:assignments', 'ignoredAssignments', 'backgroundAccount', 'backgroundStatus'].some(key => key in changes)) {
      load().catch(console.warn);
    }
  });
  load().catch(console.warn);
  ext.runtime.sendMessage({ type: 'tbm:refresh' }).catch(() => { /* no reply expected */ });
})(globalThis.TBM ??= {});
