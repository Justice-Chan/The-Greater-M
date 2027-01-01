// Upcoming deadlines: keeps the cache fresh on every page, and shows one line above the
// page header when something is due within 48 hours. The dashboard lists everything (assignments.js).
// Data: Moodle's timeline API, which already omits assignments the user has submitted.
(function (TBM) {
  const ext = TBM.ext;
  const el = TBM.el;

  const CACHE_TTL_MS = 5 * 60 * 1000;
  const HOME_URL = 'https://moodle.ncku.edu.tw/my/';
  const SOURCES = ['prefs', 'dismissedDeadlines', 'ignoredAssignments', 'cache:deadlines', 'cache:assignments'];

  let state = {};
  let notice = null;
  let ready = false;

  async function fetchEvents() {
    const data = await TBM.call('core_calendar_get_action_events_by_timesort', {
      timesortfrom: Math.floor(Date.now() / 1000),
      limitnum: 50
    });
    return data.events.map(TBM.simplifyEvent);
  }

  function refresh(force = false) {
    return TBM.load({ key: 'deadlines', ttlMs: CACHE_TTL_MS, fetcher: fetchEvents, force, render: () => { /* read from storage */ } });
  }

  function render() {
    if (!notice) return;
    const now = Date.now();
    const wanted = TBM.readPrefs(state.prefs).strip === 'all';
    const work = TBM.homeWork(state['cache:deadlines']?.value ?? [], state['cache:assignments']?.value ?? [], {
      now, days: 2, dismissed: state.dismissedDeadlines ?? {}, ignored: state.ignoredAssignments ?? {}
    });
    // Not the assignment this page is about.
    const here = TBM.assignmentId(location.href);
    const due = work.due.filter(row => !here || TBM.assignmentId(row.url) !== here);
    notice.host.hidden = !ready || !wanted || due.length === 0;
    if (due.length === 0) return;
    const [first] = due;
    TBM.redraw(notice, el('p', { class: 'notice', 'aria-label': '即將截止的作業' },
      el('strong', { class: first.tone }, TBM.formatDue(first.due, now)),
      el('a', { href: first.url, 'data-key': 'first', title: [first.title, first.course].filter(Boolean).join('\n') }, first.title),
      first.course && el('span', { class: 'course' }, first.course),
      due.length > 1 && el('a', { class: 'rest', href: HOME_URL, 'data-key': 'rest' }, `還有 ${due.length - 1} 份`)));
  }

  function mount() {
    notice = TBM.createShadowHost('notice');
    const header = document.getElementById('page-header');
    if (header) header.before(notice.host);
    else (document.getElementById('page') ?? document.body).prepend(notice.host);
    notice.ready.then(() => { ready = true; render(); });
  }

  TBM.onReady(async () => {
    if (!TBM.isMainPage() || !TBM.getSesskey()) return;

    state = await ext.storage.local.get(SOURCES);
    const dismissed = TBM.pruneDismissed(state.dismissedDeadlines ?? {}, Date.now());
    if (Object.keys(dismissed).length !== Object.keys(state.dismissedDeadlines ?? {}).length) {
      ext.storage.local.set({ dismissedDeadlines: dismissed }).catch(console.warn);
    }

    if (!TBM.isDashboard()) {
      mount();
      ext.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !SOURCES.some(key => key in changes)) return;
        for (const key of SOURCES) if (key in changes) state[key] = changes[key].newValue;
        render();
      });
      // 明天 becomes 今天 while the page stays open; stops once the extension is reloaded.
      const timer = setInterval(() => {
        if (!TBM.alive()) return clearInterval(timer);
        render();
      }, 60 * 1000);
    }

    // Submitting lands back on the assignment page, so refetch there.
    refresh(document.body.id.startsWith('page-mod-assign'));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh();
    });
  });
})(globalThis.TBM ??= {});
