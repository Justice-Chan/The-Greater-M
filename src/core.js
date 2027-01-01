// Pure helpers shared by the feature scripts. No DOM or extension APIs here,
// so tests can load this file in Node (see tests/core.test.js).
(function (TBM) {
  const HOUR = 3600 * 1000;
  const DAY = 24 * HOUR;
  const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
  // CJK ideographs plus CJK/full-width punctuation such as （二） and ：
  const CJK = /[　-〿㐀-鿿豈-﫿＀-￯]/;

  /**
   * Split an NCKU course fullname such as "1151_資訊安全 INFORMATION SECURITY".
   * Returns { semester: '1151' | null, zh, en, role: 'meta' | 'child' | null }.
   */
  function parseCourseName(fullname) {
    let rest = String(fullname ?? '').trim();
    const prefix = rest.match(/^(\d{3}[12])_/);
    const semester = prefix ? prefix[1] : null;
    if (prefix) rest = rest.slice(prefix[0].length);

    let role = null;
    const roleMatch = rest.match(/\s*[(（](母課程|子課程)[)）]\s*$/);
    if (roleMatch) {
      role = roleMatch[1] === '母課程' ? 'meta' : 'child';
      rest = rest.slice(0, roleMatch.index).trim();
    }

    // The English title starts at the first space after which no CJK remains.
    let zh = rest;
    let en = '';
    for (const space of rest.matchAll(/\s+/g)) {
      const head = rest.slice(0, space.index);
      const tail = rest.slice(space.index + space[0].length);
      if (CJK.test(head) && !CJK.test(tail) && /[A-Za-z]/.test(tail)) {
        zh = head;
        en = tail;
        break;
      }
    }
    return { semester, zh: zh.trim(), en: en.trim(), role };
  }

  /** Drop the boilerplate Moodle appends to due-date event names. */
  function cleanEventName(name) {
    return String(name ?? '')
      .replace(/\s*規定繳交截止通知\s*$/, '')
      .replace(/\s+is due\s*$/i, '')
      .trim();
  }

  /** Upcoming, not dismissed, within `days`; soonest first. `timesort` is in seconds. */
  function selectDeadlines(events, { now, days, dismissed = {} }) {
    const end = now + days * DAY;
    return events
      .filter(e => e.timesort * 1000 > now && e.timesort * 1000 <= end && !(e.id in dismissed))
      .sort((a, b) => a.timesort - b.timesort);
  }

  function urgency(timesort, now) {
    const left = timesort * 1000 - now;
    if (left < DAY) return 'urgent';
    if (left < 2 * DAY) return 'soon';
    return 'normal';
  }

  function startOfDay(ms) {
    const d = new Date(ms);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }

  /** "今天 23:59", "明天 09:00", "後天 …", otherwise "11/14（六）23:59". */
  function formatDue(timesort, now) {
    const due = new Date(timesort * 1000);
    const dayDiff = Math.round((startOfDay(due.getTime()) - startOfDay(now)) / DAY);
    const time = String(due.getHours()).padStart(2, '0') + ':' + String(due.getMinutes()).padStart(2, '0');
    // The full-width parentheses already provide spacing before the time.
    const day = ['今天 ', '明天 ', '後天 '][dayDiff]
      ?? `${due.getMonth() + 1}/${due.getDate()}（${WEEKDAYS[due.getDay()]}）`;
    return day + time;
  }

  /** "剩 40 分鐘" / "剩 5 小時" / "剩 3 天". */
  function formatRemaining(timesort, now) {
    const left = Math.max(0, timesort * 1000 - now);
    if (left < HOUR) return `剩 ${Math.max(1, Math.floor(left / 60000))} 分鐘`;
    if (left < DAY) return `剩 ${Math.floor(left / HOUR)} 小時`;
    return `剩 ${Math.floor(left / DAY)} 天`;
  }

  /** Forget dismissals whose deadline has passed. `dismissed` maps id → timesort. */
  function pruneDismissed(dismissed, now) {
    return Object.fromEntries(
      Object.entries(dismissed).filter(([, timesort]) => timesort * 1000 > now)
    );
  }

  /** NCKU department code: the first two characters of a course code, e.g. F7 = 資訊系. */
  const DEPT_CODE = /^[A-Z][A-Z0-9]$/;

  /** User preferences (storage key `prefs`). strip: 'all' reminds on every page; 'home' | 'off' do not. dept: '' detects it. */
  // keepAlive is off by default: it defeats Moodle's idle logout.
  const DEFAULT_PREFS = Object.freeze({ strip: 'all', days: 7, notify: true, dept: '', keepAlive: false });

  function readPrefs(stored) {
    const prefs = { ...DEFAULT_PREFS, ...(stored ?? {}) };
    if (!['all', 'home', 'off'].includes(prefs.strip)) prefs.strip = DEFAULT_PREFS.strip;
    if (![3, 7, 14].includes(prefs.days)) prefs.days = DEFAULT_PREFS.days;
    delete prefs.toast; // older versions
    prefs.notify = prefs.notify !== false;
    prefs.keepAlive = prefs.keepAlive === true;
    prefs.dept = String(prefs.dept ?? '').trim().toUpperCase();
    if (!DEPT_CODE.test(prefs.dept)) prefs.dept = '';
    return prefs;
  }

  // ----- background reminders -----

  const REMINDER_PREFIX = 'tbm:remind:';
  const REMINDER_LEADS_HOURS = [24, 3];

  /** Alarms to schedule: one per event per lead time that is still in the future. */
  function planReminders(events, { now, dismissed = {} }) {
    const plan = [];
    for (const event of events) {
      if (event.id in dismissed) continue;
      for (const hours of REMINDER_LEADS_HOURS) {
        const when = event.timesort * 1000 - hours * HOUR;
        if (when > now) plan.push({ name: `${REMINDER_PREFIX}${event.id}:${hours}`, when, eventId: event.id, hours });
      }
    }
    return plan;
  }

  /** 'tbm:remind:123:24' → { eventId: '123', hours: 24 }; null for other alarms. */
  function parseReminder(name) {
    const match = String(name).match(/^tbm:remind:([^:]+):(\d+)$/);
    return match ? { eventId: match[1], hours: Number(match[2]) } : null;
  }

  /**
   * Whether a fired reminder is still worth showing. A late alarm (the computer
   * was asleep) is skipped when the deadline passed or a closer reminder is due.
   */
  function reminderStillDue(event, hours, now) {
    const due = event.timesort * 1000;
    if (due <= now) return false;
    return !REMINDER_LEADS_HOURS.some(other => other < hours && now >= due - other * HOUR);
  }

  /** Extension icon badge: items due within 48 hours and the most urgent tone. */
  function badgeState(events, { now, dismissed = {} }) {
    const items = selectDeadlines(events, { now, days: 2, dismissed });
    return { count: items.length, tone: items.length ? urgency(items[0].timesort, now) : null };
  }

  /** NCKU semester code for a date: academic year (ROC) + 1 (Aug–Jan) or 2 (Feb–Jul). */
  function currentSemester(now) {
    const date = new Date(now);
    const roc = date.getFullYear() - 1911;
    const month = date.getMonth() + 1;
    if (month >= 8) return `${roc}1`;
    if (month === 1) return `${roc - 1}1`;
    return `${roc - 1}2`;
  }

  /** '1151' → '115 上', '1142' → '114 下'. */
  function formatSemester(code) {
    return code ? `${code.slice(0, 3)} ${code[3] === '1' ? '上' : '下'}` : '其他';
  }

  /**
   * Group parsed courses ({ id, zh, semester, role, favourite, hidden, … }) for display.
   * Drops a 母課程 when its 子課程 with the same name is also enrolled.
   * Current semester: today's code, or the latest one present if none match.
   */
  function groupCourses(courses, now) {
    const keyOf = course => course.semester + '|' + course.zh;
    const taught = new Set(courses.filter(c => c.role !== 'meta').map(keyOf));
    const list = courses.filter(c => !(c.role === 'meta' && taught.has(keyOf(c))));

    const codes = [...new Set(list.map(c => c.semester).filter(Boolean))].sort().reverse();
    let semester = currentSemester(now);
    if (!codes.includes(semester)) semester = codes[0] ?? null;

    const byName = (a, b) => a.zh.localeCompare(b.zh, 'zh-Hant');
    const current = list
      .filter(c => c.semester === semester && !c.hidden)
      .sort((a, b) => (b.favourite - a.favourite) || byName(a, b));
    const past = codes
      .filter(code => code !== semester)
      .map(code => ({ semester: code, courses: list.filter(c => c.semester === code).sort(byName) }));
    const other = list.filter(c => !c.semester).sort(byName);
    return { semester, current, past, other };
  }

  // ----- course categories (必修 / 選修 / 通識) -----

  /** Moodle shortname '1151_F720600_1' or 'META_1151_A93F600' → { code, section }; else null. */
  function parseCourseCode(shortname) {
    const match = String(shortname ?? '').match(/^(?:META_)?\d{3}[12]_([A-Z][A-Z0-9]{6})(?:_([A-Za-z0-9]+))?$/);
    return match ? { code: match[1], section: match[2] ?? '' } : null;
  }

  /** The department most of the student's own courses come from (A* are university-wide). */
  function homeDept(courses) {
    const counts = {};
    for (const course of courses) {
      if (!course.code || course.code[0] === 'A' || course.role === 'meta') continue;
      const dept = course.code.slice(0, 2);
      counts[dept] = (counts[dept] ?? 0) + 1;
    }
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return ranked[0]?.[0] ?? null;
  }

  /** The course categories, in the order they are listed. */
  const COURSE_CATEGORIES = [
    ['required', '必修'], ['elective', '選修'], ['outside', '系外選修'], ['general', '通識'], ['other', '其他']
  ];
  const isCategory = key => COURSE_CATEGORIES.some(([known]) => known === key);

  /**
   * What the course code alone tells. Moodle does not know 必修 from 選修, so a course of the
   * user's own department counts as 'elective' until they mark it 必修.
   */
  function classifyCourse(course, dept) {
    if (!course.code) return 'other';
    if (course.code[0] === 'A') return 'general';
    if (!dept) return 'other';
    return course.code.slice(0, 2) === dept ? 'elective' : 'outside';
  }

  /**
   * Split courses into titled sections in the order of COURSE_CATEGORIES. `overrides`
   * (course id → category) holds the user's own choices. Empty sections are dropped;
   * courses keep their order.
   */
  function courseSections(courses, { dept, overrides = {} }) {
    const category = course => isCategory(overrides[course.id]) ? overrides[course.id] : classifyCourse(course, dept);
    return COURSE_CATEGORIES
      .map(([key, title]) => ({ key, title, courses: courses.filter(course => category(course) === key) }))
      .filter(section => section.courses.length > 0);
  }

  /** Per-course { count, tone, first } for the deadlines shown in the strip. */
  function deadlinesByCourse(items, now) {
    const result = {};
    for (const item of items) {
      if (item.courseId == null) continue;
      // Items are soonest first, so the first one sets the tone and is the one to show.
      const entry = result[item.courseId] ??= { count: 0, tone: TBM.urgency(item.timesort, now), first: item };
      entry.count += 1;
    }
    return result;
  }

  // ----- Moodle responses (shared by the pages and the service worker) -----

  /**
   * One enrolled course, as listed in `cache:courses2`. The app API gives neither the page's
   * address nor the department's name (`unit`), which only the search uses.
   */
  function simplifyCourse(course) {
    const fullname = TBM.decodeEntities(course.fullname);
    const parsed = parseCourseName(fullname);
    const code = parseCourseCode(course.shortname);
    return {
      id: course.id,
      code: code?.code ?? null,
      section: code?.section ?? '',
      // "都計系(Urban Planning)" → "都計系"
      unit: TBM.decodeEntities(course.coursecategory ?? '').replace(/\s*[(（].*$/, ''),
      fullname,
      zh: parsed.zh || parsed.en || fullname,
      en: parsed.en,
      semester: parsed.semester,
      role: parsed.role,
      url: moodleUrl(TBM.decodeEntities(course.viewurl ?? '/course/view.php?id=' + course.id)),
      favourite: !!course.isfavourite,
      hidden: !!course.hidden
    };
  }

  const ORIGIN = 'https://moodle.ncku.edu.tw';
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  /** Only link to Moodle itself; anything else falls back to the dashboard. */
  function moodleUrl(url) {
    try {
      const parsed = new URL(url, ORIGIN);
      if (parsed.origin === ORIGIN) return parsed.href;
    } catch { /* fall through */ }
    return ORIGIN + '/my/';
  }

  /** The entities Moodle's own escaping produces. moodle-api.js replaces this with the browser's parser. */
  function decodeEntities(text) {
    return String(text ?? '').replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? whole;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    });
  }

  /** One timeline event, reduced to what the deadline cache keeps. */
  function simplifyEvent(event) {
    const course = event.course ?? {};
    return {
      id: event.id,
      timesort: event.timesort,
      name: cleanEventName(TBM.decodeEntities(event.name)),
      url: moodleUrl(TBM.decodeEntities(event.url || event.viewurl)),
      courseId: course.id ?? null,
      course: parseCourseName(TBM.decodeEntities(course.fullname)).zh
    };
  }

  // ----- course announcements -----

  const NEWS_DAYS = 14;      // shown
  const NEWS_KEEP_DAYS = 30; // cached

  /** This semester's courses, 母課程 included: its 公布欄 may be the one in use. */
  function currentCourses(enrolled, now) {
    const courses = enrolled.map(course => {
      const { semester, zh, en } = parseCourseName(TBM.decodeEntities(course.fullname));
      return { id: course.id, semester, zh: zh || en };
    });
    const codes = [...new Set(courses.map(c => c.semester).filter(Boolean))].sort();
    const wanted = codes.includes(currentSemester(now)) ? currentSemester(now) : codes.at(-1);
    return courses.filter(c => c.semester && c.semester === wanted);
  }

  // Same words as EXAM in apps-script/Code.gs. Not "final": that is mostly final projects.
  const EXAM = /考試|期中考|期末考|小考|段考|測驗|座位表|\b(quiz|exam|midterm)\b/i;
  const EXCERPT_LENGTH = 160;

  /** The text of a post on one line, without its markup. For display as text only. */
  function plainText(html) {
    const text = String(html ?? '')
      .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|td|th|h[1-6])>/gi, ' ')
      .replace(/<[^>]*>/g, '');
    return decodeEntities(text).replace(/\s+/g, ' ').trim();
  }

  /** One discussion of a course's 公布欄. `discussion.id` is the post; `.discussion` is the thread. */
  function simplifyNews(discussion, forum) {
    const title = TBM.decodeEntities(discussion.name);
    const text = plainText(discussion.message);
    return {
      id: discussion.discussion,
      courseId: forum.courseId,
      course: forum.course,
      title,
      author: TBM.decodeEntities(discussion.userfullname).trim(),
      excerpt: text.length > EXCERPT_LENGTH ? text.slice(0, EXCERPT_LENGTH) + '…' : text,
      exam: EXAM.test(title + ' ' + text),
      time: Math.max(discussion.created, discussion.timestart || 0),
      url: moodleUrl('/mod/forum/discuss.php?d=' + discussion.discussion)
    };
  }

  /**
   * Merge freshly fetched announcements into the cached { items, forums }.
   * `fetched` is [{ forumId, items }] for the forums that answered; the others keep what they had.
   * A forum's first fetch is only a baseline, so old announcements never count as new.
   * Returns { value, added }, where `added` is what to notify about.
   */
  function mergeNews(previous, fetched, { forumIds, now }) {
    const before = previous ?? { items: [], forums: [] };
    const known = new Map(before.items.map(item => [item.id, item]));
    const oldest = now / 1000 - NEWS_KEEP_DAYS * DAY / 1000;
    const added = [];
    const items = [];
    const answered = new Set(fetched.map(result => result.forumId));
    for (const { forumId, items: list } of fetched) {
      const baseline = !before.forums.includes(forumId);
      for (const item of list) {
        if (item.time < oldest) continue;
        const old = known.get(item.id);
        const entry = { ...item, forumId, unread: old ? old.unread : !baseline, ...(old?.hidden && { hidden: true }) };
        items.push(entry);
        if (!old && !baseline) added.push(entry);
      }
    }
    items.push(...before.items.filter(item =>
      !answered.has(item.forumId) && forumIds.includes(item.forumId) && item.time >= oldest));
    items.sort((a, b) => b.time - a.time);
    const forums = forumIds.filter(id => answered.has(id) || before.forums.includes(id));
    return { value: { items, forums }, added };
  }

  /** The announcements to list, or with `hidden` the recent ones the user has hidden. */
  function recentNews(items, now, { hidden = false } = {}) {
    return items.filter(item => item.time * 1000 > now - NEWS_DAYS * DAY && !!item.hidden === hidden);
  }

  /** The cached value with `ids` hidden or brought back. */
  function hideNews(value, ids, hidden) {
    return { ...value, items: value.items.map(item => ids.includes(item.id) ? { ...item, hidden } : item) };
  }

  /** The cached value with `ids` read, or null when that changes nothing. */
  function markNewsRead(value, ids) {
    if (!value?.items.some(item => item.unread && ids.includes(item.id))) return null;
    return { ...value, items: value.items.map(item => ids.includes(item.id) ? { ...item, unread: false } : item) };
  }

  // ----- assignment submission status -----

  /**
   * One assignment with the student's own status. `id` is the course module id, as in its URL.
   * state: 'submitted' | 'draft' | 'reopened' | 'none' (nothing handed in) |
   * 'offline' (not handed in through Moodle) | 'unknown'. `open`: still accepts work.
   */
  function simplifyAssignment(assignment, { lastattempt }, course, now) {
    // Group assignments count by the group's submission.
    const submission = (assignment.teamsubmission && lastattempt?.teamsubmission) || lastattempt?.submission;
    const online = !assignment.nosubmissions && !!lastattempt?.submissionsenabled;
    let state = 'unknown';
    if (lastattempt) {
      if (!online) state = 'offline';
      else state = ['submitted', 'draft', 'reopened'].includes(submission?.status) ? submission.status : 'none';
    }
    return {
      id: assignment.cmid,
      // What a later re-check of this one assignment needs.
      source: {
        id: assignment.id, cmid: assignment.cmid, name: assignment.name, course: assignment.course,
        duedate: assignment.duedate, nosubmissions: assignment.nosubmissions, teamsubmission: assignment.teamsubmission
      },
      courseId: assignment.course,
      course,
      title: TBM.decodeEntities(assignment.name).trim(),
      due: assignment.duedate || 0,
      state,
      graded: !!lastattempt?.graded,
      open: online && !!lastattempt.caneditowner,
      url: moodleUrl('/mod/assign/view.php?id=' + assignment.cmid),
      checked: now
    };
  }

  /** Nothing more is expected to change: handed in and graded, or closed. Re-checked once a day. */
  function assignmentSettled(item, assignment, now) {
    if (!item || item.due !== (assignment.duedate || 0) || now - item.checked > DAY) return false;
    return (item.state === 'submitted' && item.graded) || (item.due > 0 && item.due * 1000 < now && !item.open);
  }

  /**
   * late: overdue but still accepted. todo: not handed in yet, soonest first, undated last.
   * rest: handed in, closed, offline or ignored; newest first.
   */
  function assignmentGroups(items, { now, ignored = {} }) {
    const late = [];
    const todo = [];
    const rest = [];
    for (const item of items) {
      const missing = ['none', 'draft', 'reopened'].includes(item.state) && !(item.id in ignored);
      const overdue = item.due > 0 && item.due * 1000 <= now;
      if (missing && !overdue) todo.push(item);
      // Graded without a submission: handled some other way (a demo, another group's slot).
      else if (missing && item.open && !(item.state === 'none' && item.graded)) late.push(item);
      else rest.push(item);
    }
    late.sort((a, b) => b.due - a.due);
    todo.sort((a, b) => (a.due || Infinity) - (b.due || Infinity));
    rest.sort((a, b) => b.due - a.due);
    return { late, todo, rest };
  }

  /** The tag in front of an assignment's title; '' when there is nothing to add. */
  function assignmentLabel(item, now, ignored = {}) {
    if (item.id in ignored) return '不用理';
    if (item.state === 'submitted') return item.graded ? '已繳交 · 已評分' : '已繳交';
    if (item.state === 'offline') return item.graded ? '不用線上交 · 已評分' : '不用線上交';
    if (item.state === 'unknown') return '查不到狀態';
    const overdue = item.due > 0 && item.due * 1000 <= now;
    if (overdue && item.state === 'none' && item.graded) return '沒線上交 · 已評分';
    if (overdue && !item.open) return '沒交，已截止';
    if (item.state === 'draft') return '草稿還沒送出';
    if (item.state === 'reopened') return '退回，要重交';
    return overdue ? '逾期，還能交' : '';
  }

  /** The course module id in an assignment's address, or null for anything else. */
  function assignmentId(url) {
    const match = String(url ?? '').match(/\/mod\/assign\/view\.php\?(?:.*&)?id=(\d+)/);
    return match ? Number(match[1]) : null;
  }

  /**
   * The home page's one list of work, from Moodle's timeline (`events`) and, when background
   * updates are on, the submission status (`assignments`). The same assignment appears once.
   * late: overdue but still accepted. due: within `days`. later: after that, undated last.
   * done: handed in, closed, or hidden by the user (`hidden` rows can be brought back).
   */
  function homeWork(events, assignments, { now, days, dismissed = {}, ignored = {} }) {
    const byId = new Map(assignments.map(item => [item.id, item]));
    const listed = new Set();
    const end = now + days * DAY;
    const due = [];
    const later = [];
    const hidden = [];

    const fromEvent = (event, item) => ({
      key: 'event-' + event.id, title: event.name, course: event.course, due: event.timesort, url: event.url,
      tone: urgency(event.timesort, now), label: item ? statusLabel(item, now) : '', event, item
    });
    const fromItem = (item, tone) => ({
      key: 'item-' + item.id, title: item.title, course: item.course, due: item.due, url: item.url,
      tone, label: statusLabel(item, now), item
    });

    for (const event of events) {
      if (event.timesort * 1000 <= now) continue;
      const item = byId.get(assignmentId(event.url));
      if (item) listed.add(item.id);
      const row = fromEvent(event, item);
      if (event.id in dismissed || (item && item.id in ignored)) hidden.push({ ...row, hidden: true, label: '不用理' });
      else (event.timesort * 1000 <= end ? due : later).push(row);
    }

    const groups = assignmentGroups(assignments, { now, ignored });
    const late = groups.late.map(item => fromItem(item, 'urgent'));
    for (const item of groups.todo) {
      if (listed.has(item.id)) continue;
      const soon = item.due > 0 && item.due * 1000 <= end;
      (soon ? due : later).push(fromItem(item, item.due ? urgency(item.due, now) : 'normal'));
    }
    const done = groups.rest.filter(item => !listed.has(item.id)).map(item => item.id in ignored
      ? { ...fromItem(item, null), hidden: true, label: '不用理' }
      : fromItem(item, null));

    const soonest = (a, b) => (a.due || Infinity) - (b.due || Infinity);
    return { late, due: due.sort(soonest), later: later.sort(soonest), done: [...hidden.sort(soonest), ...done] };
  }

  function statusLabel(item, now) {
    if (item.state === 'none' && !(item.due > 0 && item.due * 1000 <= now)) return '尚未繳交';
    return assignmentLabel(item, now);
  }

  /**
   * What to store when a row is hidden (不用理) or brought back: a timeline event and the
   * assignment behind it go together.
   */
  function hideWork(row, on, { dismissed, ignored, assignments }) {
    const next = { dismissedDeadlines: { ...dismissed }, ignoredAssignments: ignored };
    if (row.event) {
      if (on) next.dismissedDeadlines[row.event.id] = row.event.timesort;
      else delete next.dismissedDeadlines[row.event.id];
    }
    if (row.item) next.ignoredAssignments = toggleIgnored(ignored, row.item.id, on, assignments);
    return next;
  }

  /** `ignored` (id → true) with one id added or removed; ids no longer listed are dropped. */
  function toggleIgnored(ignored, id, on, items) {
    const listed = new Set(items.map(item => String(item.id)));
    const next = Object.fromEntries(Object.entries(ignored).filter(([key]) => listed.has(key) && key !== String(id)));
    if (on) next[id] = true;
    return next;
  }

  /** "今天 09:00", "昨天 18:30", otherwise "12/14（一）". */
  function formatPosted(time, now) {
    const date = new Date(time * 1000);
    const age = Math.round((startOfDay(now) - startOfDay(date.getTime())) / DAY);
    const clock = String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
    if (age === 0) return '今天 ' + clock;
    if (age === 1) return '昨天 ' + clock;
    return `${date.getMonth() + 1}/${date.getDate()}（${WEEKDAYS[date.getDay()]}）`;
  }

  Object.assign(TBM, {
    moodleUrl, decodeEntities, simplifyEvent,
    NEWS_DAYS, currentCourses, simplifyNews, mergeNews, recentNews, markNewsRead, hideNews, formatPosted,
    simplifyAssignment, assignmentSettled, assignmentGroups, assignmentLabel, toggleIgnored,
    parseCourseName, cleanEventName, selectDeadlines, urgency, assignmentId,
    formatDue, formatRemaining, pruneDismissed, homeWork, hideWork,
    currentSemester, formatSemester, groupCourses, deadlinesByCourse,
    parseCourseCode, simplifyCourse, homeDept, COURSE_CATEGORIES, classifyCourse, courseSections,
    DEFAULT_PREFS, readPrefs,
    planReminders, parseReminder, reminderStillDue, badgeState
  });
})(globalThis.TBM ??= {});
