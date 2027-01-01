// Quick switcher: Ctrl/⌘+K on any Moodle page finds a course, a deadline or a common page.
// It searches the course and deadline caches, so typing never waits for Moodle.
(function (TBM) {
  const ext = TBM.ext;
  const el = TBM.el;
  const ORIGIN = 'https://moodle.ncku.edu.tw';
  const MAX_RESULTS = 12;
  const MAC = /Mac/i.test(navigator.userAgentData?.platform ?? navigator.platform);

  // Moodle pages worth jumping to; `keys` are extra words that find them.
  const PAGES = [
    ['個人化首頁', '/my/', 'dashboard home 首頁'],
    ['網站首頁', '/?redirect=0', 'home 首頁 公告'],
    ['即將到來的活動', '/calendar/view.php?view=upcoming', 'calendar 行事曆 作業 deadline'],
    ['行事曆', '/calendar/view.php?view=month', 'calendar 月曆'],
    ['成績總覽', '/grade/report/overview/index.php', 'grades 分數'],
    ['私人檔案', '/user/files.php', 'files 檔案'],
    ['訊息', '/message/index.php', 'messages 私訊'],
    ['個人資料', '/user/profile.php', 'profile']
  ].map(([title, path, keys]) => ({ kind: 'page', title, sub: '頁面', url: ORIGIN + path, text: `${title} ${keys}` }));

  let host = null;
  let input = null;
  let list = null;
  let entries = [];
  let results = [];
  let active = 0;
  let lastFocus = null;

  // ----- data -----

  async function loadEntries() {
    const data = await ext.storage.local.get({
      'cache:courses2': null, 'cache:deadlines': null, dismissedDeadlines: {}, prefs: null, courseCategory: {}
    });
    const now = Date.now();
    const prefs = TBM.readPrefs(data.prefs);
    const courses = data['cache:courses2']?.value ?? [];
    const groups = TBM.groupCourses(courses, now);
    const dept = prefs.dept || TBM.homeDept(courses);

    const current = TBM.courseSections(groups.current, { dept, overrides: data.courseCategory ?? {} })
      .flatMap(section => section.courses.map(course => ({
        kind: 'course', current: true, title: course.zh, sub: section.title, url: course.url,
        text: [course.zh, course.en, course.fullname, course.code, course.unit, section.title].join(' ')
      })));
    const past = [...groups.past.flatMap(group => group.courses), ...groups.other].map(course => ({
      kind: 'course', current: false, title: course.zh, sub: TBM.formatSemester(course.semester), url: course.url,
      text: [course.zh, course.en, course.fullname, course.code, course.unit, TBM.formatSemester(course.semester)].join(' ')
    }));
    const deadlines = TBM.selectDeadlines(data['cache:deadlines']?.value ?? [], { now, days: 60, dismissed: data.dismissedDeadlines ?? {} })
      .map(event => ({
        kind: 'deadline', tone: TBM.urgency(event.timesort, now), title: event.name,
        sub: [TBM.formatDue(event.timesort, now), event.course].filter(Boolean).join(' · '), url: event.url,
        text: [event.name, event.course, '作業 deadline'].join(' ')
      }));
    return { current, deadlines, past, pages: PAGES };
  }

  /** Every word must appear; titles that start with the query come first. */
  function search(query) {
    const { current, deadlines, past, pages } = entries;
    const q = query.trim().toLowerCase();
    if (!q) return [...current, ...deadlines.slice(0, 5), ...pages.slice(0, 3)];
    const words = q.split(/\s+/);
    const score = entry => {
      const title = entry.title.toLowerCase();
      if (title.startsWith(q)) return 0;
      if (words.every(word => title.includes(word))) return 1;
      return 2;
    };
    // A title match beats a match on the department or English name, whatever the group;
    // within the same rank, this semester's courses come first, then deadlines, past courses, pages.
    return [current, deadlines, past, pages]
      .flatMap((group, groupIndex) => group
        .filter(entry => words.every(word => entry.text.toLowerCase().includes(word)))
        .map((entry, index) => ({ entry, rank: Math.min(score(entry), 2), groupIndex, index })))
      .sort((a, b) => a.rank - b.rank || a.groupIndex - b.groupIndex || a.index - b.index)
      .slice(0, MAX_RESULTS)
      .map(({ entry }) => entry);
  }

  // ----- dialog -----

  const KIND_LABELS = { course: '課程', deadline: '作業', page: '頁面' };

  function renderResults() {
    results = search(input.value);
    active = Math.min(active, Math.max(0, results.length - 1));
    // Headings only for the default list; search results are ordered by relevance, and
    // each row's right-hand label (category, semester or due time) says what it is.
    const grouped = !input.value.trim();
    let lastGroup = null;
    list.replaceChildren(...results.flatMap((entry, index) => {
      const group = entry.kind === 'course' && !entry.current ? '過去學期' : KIND_LABELS[entry.kind];
      const heading = grouped && group !== lastGroup && el('li', { class: 'group', role: 'presentation' }, group);
      lastGroup = group;
      return [heading, el('li', {
        id: 'tbm-result-' + index,
        role: 'option',
        class: ['result', entry.kind, entry.tone].filter(Boolean).join(' '),
        'aria-selected': String(index === active),
        onmousemove: () => { if (active !== index) { active = index; highlight(); } },
        onclick: event => go(entry, event.metaKey || event.ctrlKey)
      },
        el('span', { class: 'title' }, entry.title),
        el('span', { class: 'sub' }, entry.sub))].filter(Boolean);
    }));
    if (results.length === 0) list.append(el('li', { class: 'none' }, '找不到符合的課程或作業'));
    highlight();
  }

  function highlight() {
    for (const option of list.querySelectorAll('[role="option"]')) {
      const selected = option.id === 'tbm-result-' + active;
      option.setAttribute('aria-selected', String(selected));
      if (selected) option.scrollIntoView({ block: 'nearest' });
    }
    input.setAttribute('aria-activedescendant', results.length ? 'tbm-result-' + active : '');
  }

  function go(entry, newTab) {
    if (!entry) return;
    close();
    if (newTab) window.open(entry.url, '_blank', 'noopener');
    else location.href = entry.url;
  }

  function onKey(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) return;
      active = (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      highlight();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(results[active], event.metaKey || event.ctrlKey);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
    }
  }

  function build() {
    host = TBM.createShadowHost('switcher');
    input = el('input', {
      type: 'search', class: 'query', placeholder: '找課程、作業或頁面…', autocomplete: 'off', spellcheck: 'false',
      role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'tbm-results', 'aria-label': '搜尋課程、作業或頁面'
    });
    input.addEventListener('input', () => { active = 0; renderResults(); });
    input.addEventListener('keydown', onKey);
    list = el('ul', { id: 'tbm-results', class: 'results', role: 'listbox', 'aria-label': '搜尋結果' });
    host.content.append(
      el('div', { class: 'backdrop', onclick: close }),
      el('div', { class: 'panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': '快速跳轉' },
        input, list,
        el('p', { class: 'keys' }, '↑↓ 選擇　Enter 開啟　', MAC ? '⌘' : 'Ctrl', '+Enter 新分頁　Esc 關閉')));
    document.body.append(host.host);
  }

  async function show() {
    if (!TBM.alive()) return;
    if (!host) build();
    lastFocus = document.activeElement;
    entries = await loadEntries();
    input.value = '';
    active = 0;
    renderResults();
    await host.ready;
    host.host.hidden = false;
    input.focus();
  }

  function close() {
    if (!host || host.host.hidden) return;
    host.host.hidden = true;
    lastFocus?.focus?.();
  }

  function toggle() {
    if (host && !host.host.hidden) close();
    else show().catch(error => console.warn('[The Greater M] switcher failed:', error));
  }

  /** A navbar button, so the switcher can be found without knowing the shortcut. */
  function mountButton() {
    const brand = document.querySelector('.navbar a.navbar-brand');
    if (!brand || document.querySelector('.tbm-switcher-button')) return;
    brand.after(el('button', { type: 'button', class: 'tbm-switcher-button', title: '快速跳轉', onclick: toggle },
      el('span', { class: 'tbm-switcher-label' }, '找課程'),
      el('kbd', {}, MAC ? '⌘K' : 'Ctrl K')));
  }

  TBM.onReady(() => {
    if (!TBM.isMainPage() || !TBM.getSesskey()) return;
    mountButton();
    window.addEventListener('keydown', event => {
      if (event.key?.toLowerCase() !== 'k' || event.shiftKey || event.altKey) return;
      if (!(MAC ? event.metaKey : event.ctrlKey)) return;
      // Moodle's text editors use the same shortcut to insert a link.
      if (event.target?.isContentEditable || event.target?.closest?.('.editor_atto_wrap, .tox-tinymce')) return;
      event.preventDefault();
      event.stopPropagation();
      toggle();
    }, true);
  });
})(globalThis.TBM ??= {});
