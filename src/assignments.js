// Home pages: the one list of what has to be handed in (TBM.homeWork).
// Moodle's timeline gives the deadlines; with background updates on (options page) the service
// worker adds the submission status and overdue assignments that still accept work.
(function (TBM) {
  const ext = TBM.ext;
  const el = TBM.el;

  const MAX_ROWS = 8;
  const UNDO_MS = 8000;
  const GIVE_UP_MS = 8000;
  const SOURCES = ['prefs', 'dismissedDeadlines', 'ignoredAssignments', 'cache:deadlines', 'cache:assignments'];

  let state = {};
  let view = null;      // the list
  let doneView = null;  // 更多 → 已繳交與其他
  let ready = false;
  let gaveUp = false;   // no deadlines arrived: say so instead of waiting forever
  let allOpen = false;
  let laterOpen = false;
  let undo = null;      // the row just hidden, offered back for UNDO_MS
  let undoTimer = 0;

  const assignments = () => state['cache:assignments']?.value ?? [];

  function hide(row, on) {
    const next = TBM.hideWork(row, on, {
      dismissed: state.dismissedDeadlines ?? {}, ignored: state.ignoredAssignments ?? {}, assignments: assignments()
    });
    Object.assign(state, next);
    clearTimeout(undoTimer);
    undo = on ? row : null;
    if (on) undoTimer = setTimeout(() => { undo = null; render(); }, UNDO_MS);
    render();
    if (TBM.alive()) ext.storage.local.set(next).catch(console.warn);
  }

  function rowNode(row, now, action) {
    return el('li', { class: row.tone },
      el('span', { class: 'when' }, row.due ? TBM.formatDue(row.due, now) : '沒有期限'),
      el('a', { href: row.url, 'data-key': 'open:' + row.key, title: [row.title, row.course].filter(Boolean).join('\n') },
        el('span', { class: 'name' }, row.title),
        el('span', { class: 'course' }, row.course)),
      el('span', { class: 'status' }, row.label),
      action && el('button', {
        type: 'button', class: 'quiet', 'data-key': action[0] + row.key, 'aria-label': `${action[0]}：${row.title}`, onclick: action[1]
      }, action[0]));
  }

  function headline({ late, due, later }, now, days) {
    if (due.length > 0) {
      const next = `最近的一份在${TBM.formatDue(due[0].due, now)} 截止，${TBM.formatRemaining(due[0].due, now)}。`;
      return [`${days} 天內有 ${due.length} 份作業要交`, next + (late.length > 0 ? `另有 ${late.length} 份逾期，還能交。` : '')];
    }
    if (late.length > 0) return [`有 ${late.length} 份作業逾期，還能交`, `${days} 天內沒有其他要交的作業。`];
    return [`${days} 天內沒有要交的作業`, later.length > 0 ? '' : '之後也沒有排定的作業。'];
  }

  function render() {
    if (!view) return;
    view.host.hidden = !ready;
    if (!state['cache:deadlines']) {
      TBM.redraw(view, el('section', { class: 'work' },
        el('h2', {}, gaveUp ? '讀不到 Moodle 的作業' : '正在讀取作業…'),
        gaveUp && el('p', { class: 'lead' }, '請重新整理頁面再試一次。')));
      return;
    }
    const now = Date.now();
    const { days } = TBM.readPrefs(state.prefs);
    const work = TBM.homeWork(state['cache:deadlines'].value ?? [], assignments(), {
      now, days, dismissed: state.dismissedDeadlines ?? {}, ignored: state.ignoredAssignments ?? {}
    });
    const [title, lead] = headline(work, now, days);
    const rows = [...work.late, ...work.due];
    const shown = allOpen ? rows : rows.slice(0, MAX_ROWS);
    const ignore = row => ['不用理', () => hide(row, true)];

    TBM.redraw(view, el('section', { class: 'work', 'aria-label': '要交的作業' },
      el('h2', {}, title),
      lead && el('p', { class: 'lead' }, lead),
      shown.length > 0 && el('ul', { class: 'rows' }, shown.map(row => rowNode(row, now, ignore(row)))),
      undo && el('p', { class: 'undo', role: 'status' }, `已收起「${undo.title}」`,
        el('button', { type: 'button', class: 'quiet', 'data-key': 'undo', onclick: () => hide(undo, false) }, '復原')),
      rows.length > shown.length && el('button', {
        type: 'button', class: 'quiet more', 'data-key': 'all', onclick: () => { allOpen = true; render(); }
      }, `還有 ${rows.length - shown.length} 份`),
      work.later.length > 0 && el('button', {
        type: 'button', class: 'quiet more', 'data-key': 'later', 'aria-expanded': String(laterOpen),
        onclick: () => { laterOpen = !laterOpen; render(); }
      }, laterOpen ? '收合之後的作業' : `之後還有 ${work.later.length} 份`),
      laterOpen && work.later.length > 0 && el('ul', { class: 'rows' }, work.later.map(row => rowNode(row, now, ignore(row))))));

    renderDone(work.done, now);
  }

  function renderDone(done, now) {
    if (done.length === 0 && !doneView) return;
    const fold = TBM.homeFold('done', `已繳交與其他（${done.length}）`);
    if (!fold) return;
    if (!doneView) {
      doneView = TBM.createShadowHost('done');
      doneView.ready.then(() => { doneView.host.hidden = false; });
    }
    if (!fold.contains(doneView.host)) fold.append(doneView.host);
    fold.hidden = done.length === 0;
    TBM.redraw(doneView, el('ul', { class: 'rows' },
      done.map(row => rowNode({ ...row, tone: null }, now, row.hidden && ['復原', () => hide(row, false)]))));
  }

  TBM.onReady(async () => {
    if (!TBM.isMainPage() || !TBM.getSesskey()) return;
    // Handing in lands back on the assignment page: have just this one checked again.
    if (location.pathname === '/mod/assign/view.php') {
      const id = Number(new URLSearchParams(location.search).get('id'));
      if (id && TBM.alive()) ext.runtime.sendMessage({ type: 'tbm:assignment', id }).catch(() => { /* no reply expected */ });
      return;
    }
    view = TBM.homeView('work');
    if (!view) return;
    view.ready.then(() => { ready = true; render(); });

    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !SOURCES.some(key => key in changes)) return;
      for (const key of SOURCES) if (key in changes) state[key] = changes[key].newValue;
      render();
    });
    state = await ext.storage.local.get(SOURCES);
    render();
    setTimeout(() => { gaveUp = true; if (!state['cache:deadlines']) render(); }, GIVE_UP_MS);
    // Countdowns and urgency; stops once the extension is reloaded.
    const timer = setInterval(() => {
      if (!TBM.alive()) return clearInterval(timer);
      render();
    }, 60 * 1000);
  });
})(globalThis.TBM ??= {});
