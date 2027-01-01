// This semester's courses on the home pages, and under 更多 the past semesters and the
// 必修 / 選修 / 通識 choices (they order the list here, in the switcher and in the popup).
(function (TBM) {
  const ext = TBM.ext;
  const el = TBM.el;

  const CACHE_TTL_MS = 6 * 3600 * 1000;

  let courses = null;
  let groups = null;
  let overrides = {}; // course id → category the user picked by hand
  let prefs = TBM.readPrefs(); // `days` matches the assignment list's window
  let deadlineEvents = [];
  let dismissed = {};
  let view = null;
  let ready = false;
  let pastView = null;
  let sortView = null;

  async function fetchCourses() {
    const data = await TBM.call('core_course_get_enrolled_courses_by_timeline_classification', {
      classification: 'all', limit: 0, offset: 0, sort: 'fullname'
    });
    return data.courses.map(TBM.simplifyCourse);
  }

  function deadlines() {
    const now = Date.now();
    return TBM.deadlinesByCourse(TBM.selectDeadlines(deadlineEvents, { now, days: prefs.days, dismissed }), now);
  }

  const dept = () => prefs.dept || TBM.homeDept(courses ?? []);

  function sections() {
    return TBM.courseSections(groups.current, { dept: dept(), overrides });
  }

  // ----- shortcuts beside each course -----

  const SHORTCUTS = [
    ['作業', '/mod/assign/index.php?id='],
    ['成績', '/grade/report/user/index.php?id=']
  ];

  // 公布欄 is the course's news forum, whose id differs per course and is not in the
  // course list. The first click reads it from the course page (the first forum in the
  // top section) and remembers it; later clicks, and the link's href, use it directly.
  let newsForums = {}; // course id → forum URL (storage key `newsForum`)

  async function findNewsForum(course) {
    const response = await fetch(course.url, { credentials: 'same-origin' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const selector = '.modtype_forum a[href*="/mod/forum/view.php"]';
    const link = page.querySelector(`#section-0 ${selector}`) ?? page.querySelector(selector);
    if (!link) return null;
    const url = TBM.moodleUrl(link.getAttribute('href'));
    newsForums = { ...newsForums, [course.id]: url };
    if (TBM.alive()) ext.storage.local.set({ newsForum: newsForums }).catch(console.warn);
    return url;
  }

  function newsLink(course) {
    const known = newsForums[course.id];
    return el('a', {
      href: known ?? course.url + '#section-0',
      onclick: async event => {
        // Modified clicks open the href in a new tab: the forum once known, else the course page.
        if (known || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        let url = null;
        try {
          url = await findNewsForum(course);
        } catch (error) {
          console.warn('[The Greater M] finding 公布欄 failed:', error);
        }
        location.href = url ?? course.url;
      }
    }, '公布欄');
  }

  // ----- the lists -----

  function courseRow(course, deadline) {
    return el('li', {},
      el('a', { class: 'course-link', href: course.url, title: course.fullname, 'data-key': 'course:' + course.id }, course.zh),
      deadline && el('span', { class: 'due ' + deadline.tone, title: deadline.first.name },
        TBM.formatDue(deadline.first.timesort, Date.now())),
      // After the course, so Tab reaches it first and its shortcuts next.
      el('nav', { 'aria-label': `${course.zh}：捷徑` },
        SHORTCUTS.map(([label, path]) => el('a', { href: TBM.moodleUrl(path + course.id) }, label)),
        newsLink(course)));
  }

  function renderCourses(counts) {
    const parts = sections();
    TBM.redraw(view, el('section', { class: 'courses', 'aria-label': '本學期課程' },
      el('h3', {}, '課程'),
      parts.map(({ title, courses }) => el('div', { class: parts.length > 1 && 'group' },
        parts.length > 1 && el('h4', {}, title), // a single group needs no label
        el('ul', { 'aria-label': title }, courses.map(course => courseRow(course, counts[course.id])))))));
    view.host.hidden = !ready || parts.length === 0;
    if (!ready) return;
    // Our list replaces Moodle's 我的課程 block; hide that only once ours is shown.
    document.documentElement.classList.toggle('tbm-courses-ready', parts.length > 0);
    document.documentElement.classList.remove('tbm-pending'); // see setting.js
  }

  function foldView(name) {
    const fold = TBM.createShadowHost(name);
    fold.ready.then(() => { fold.host.hidden = false; });
    return fold;
  }

  function renderPast() {
    const past = [...groups.past, { semester: null, courses: groups.other }].filter(group => group.courses.length > 0);
    if (past.length === 0) return;
    const count = past.reduce((sum, group) => sum + group.courses.length, 0);
    const fold = TBM.homeFold('past', `過去學期的課程（${count}）`);
    if (!fold) return;
    pastView ??= foldView('past');
    if (!fold.contains(pastView.host)) fold.append(pastView.host);
    TBM.redraw(pastView, past.map(group => el('section', { class: 'past group' },
      el('h4', {}, TBM.formatSemester(group.semester)),
      el('ul', {}, group.courses.map(course => el('li', {}, el('a', { href: course.url, title: course.fullname }, course.zh)))))));
  }

  /** Moodle does not know 必修 from 選修; whoever wants the list ordered by it says so here. */
  function renderSorting() {
    if (groups.current.length === 0) return;
    const fold = TBM.homeFold('sorting', '調整課程分類與順序');
    if (!fold) return;
    sortView ??= foldView('sorting');
    if (!fold.contains(sortView.host)) fold.append(sortView.host);
    TBM.redraw(sortView, el('section', { class: 'sorting' },
      el('p', {}, 'Moodle 沒有必修的資料，本系的課會先算成選修，請在這裡標出必修。'),
      el('ul', {}, sections().flatMap(section => section.courses.map(course => {
        const current = overrides[course.id] ?? '';
        const auto = TBM.classifyCourse(course, dept());
        const select = el('select', { 'aria-label': `${course.zh} 的分類`, 'data-key': 'sort:' + course.id },
          [['', `自動（${TBM.COURSE_CATEGORIES.find(([key]) => key === auto)[1]}）`], ...TBM.COURSE_CATEGORIES]
            .map(([value, label]) => el('option', { value, selected: value === current }, label)));
        select.addEventListener('change', () => {
          const next = { ...overrides };
          if (select.value) next[course.id] = select.value;
          else delete next[course.id];
          overrides = next;
          render();
          if (TBM.alive()) ext.storage.local.set({ courseCategory: overrides }).catch(console.warn);
        });
        return el('li', {}, el('span', {}, course.zh), select);
      })))));
  }

  // ----- start -----

  let shownSignature = '';

  /** What the deadlines show; the minute tick redraws only when it changes. */
  function signature(counts) {
    const now = Date.now();
    return JSON.stringify(Object.entries(counts).map(([id, entry]) =>
      [id, entry.tone, TBM.formatDue(entry.first.timesort, now)]));
  }

  function render({ lists = true } = {}) {
    if (!groups || !view) return;
    const counts = deadlines();
    shownSignature = signature(counts);
    renderCourses(counts);
    if (!lists) return; // redrawing would close an open select
    renderPast();
    renderSorting();
  }

  function setCourses(list) {
    if (!list) return;
    courses = list;
    groups = TBM.groupCourses(courses, Date.now());
    render();
  }

  TBM.onReady(async () => {
    if (!TBM.isMainPage() || !TBM.getSesskey()) return;
    view = TBM.homeView('courses');
    view?.ready.then(() => { ready = true; render(); });

    const stored = await ext.storage.local.get({
      courseCategory: {}, newsForum: {}, prefs: null, dismissedDeadlines: {}, 'cache:deadlines': null
    });
    overrides = stored.courseCategory ?? {};
    newsForums = stored.newsForum ?? {};
    prefs = TBM.readPrefs(stored.prefs);
    dismissed = stored.dismissedDeadlines;
    deadlineEvents = stored['cache:deadlines']?.value ?? [];

    ext.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if ('cache:deadlines' in changes) deadlineEvents = changes['cache:deadlines'].newValue?.value ?? [];
      if ('dismissedDeadlines' in changes) dismissed = changes.dismissedDeadlines.newValue ?? {};
      if ('prefs' in changes) prefs = TBM.readPrefs(changes.prefs.newValue);
      if ('courseCategory' in changes) overrides = changes.courseCategory.newValue ?? {};
      if ('newsForum' in changes) newsForums = changes.newsForum.newValue ?? {};
      if ('cache:courses2' in changes) setCourses(changes['cache:courses2'].newValue?.value);
      else if ('prefs' in changes || 'courseCategory' in changes) render();
      else if ('cache:deadlines' in changes || 'dismissedDeadlines' in changes) render({ lists: false });
    });

    // Deadlines move from 明天 to 今天 and turn urgent while the page stays open.
    const timer = setInterval(() => {
      if (!TBM.alive()) return clearInterval(timer);
      if (groups && signature(deadlines()) !== shownSignature) render({ lists: false });
    }, 60 * 1000);

    // The dashboard is where enrolments are most likely to be checked; refresh there.
    // The key changed when course codes were added, so older caches are not reused.
    TBM.load({
      key: 'courses2',
      ttlMs: CACHE_TTL_MS,
      fetcher: fetchCourses,
      force: document.body.id === 'page-my-index',
      render: setCourses
    });
  });
})(globalThis.TBM ??= {});
