/**
 * Moodle → Google Sheet, twice a day, for an agent (or you) to read.
 *
 * The script only reads from Moodle: READ_FUNCTIONS is the whole list of what it can call.
 * Grades are never fetched into the sheet. What to do with the list is up to the reader.
 */

const ORIGIN = 'https://moodle.ncku.edu.tw';
const STATUS_SHEET = '狀態';
const LATE_DAYS = 14;      // overdue assignments stay listed this long
const NEWS_DAYS = 14;      // announcements stay listed this long
const EXCERPT_LENGTH = 1000; // enough for the reader to find a date in it
const SYNC_HOURS = [8, 17]; // Google runs these some time within the hour
const BATCH = 5;           // requests sent at the same time: quicker, without flooding Moodle

// Two tabs, so a reader can skip the long texts: 內文 comes last and is only needed for some rows.
const TASKS = { name: '作業', headers: ['ID', '類型', '課程', '標題', '期限', '狀態', '連結'] };
const NEWS = { name: '公告', headers: ['ID', '類型', '課程', '標題', '日期', '連結', '內文'] };
const DATE = 4; // 期限 or 日期: the column both tabs are sorted by

const READ_FUNCTIONS = [
  'core_webservice_get_site_info',
  'core_calendar_get_action_events_by_timesort',
  'core_enrol_get_users_courses',
  'mod_forum_get_forums_by_courses',
  'mod_forum_get_forum_discussions',
  'mod_assign_get_assignments',
  'mod_assign_get_submission_status'
];

// Same words as EXAM in src/core.js.
const EXAM = /考試|期中考|期末考|小考|段考|測驗|座位表|\b(quiz|exam|midterm)\b/i;

// ----- menu -----

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Moodle')
    .addItem('連結 Moodle 並開始', 'connect')
    .addItem('立即更新', 'sync')
    .addSeparator()
    .addItem('停止並刪除 token', 'disconnect')
    .addToUi();
}

function connect() {
  const ui = SpreadsheetApp.getUi();
  const answer = ui.prompt('連結 Moodle', '貼上 token（取得方式見 README）。不要貼密碼。', ui.ButtonSet.OK_CANCEL);
  if (answer.getSelectedButton() !== ui.Button.OK) return;
  const token = answer.getResponseText().trim();
  if (!/^[0-9a-f]{32}$/i.test(token)) return ui.alert('這不是 token：應該是 32 個英文數字。');
  let info;
  try {
    info = moodle_('core_webservice_get_site_info', {}, token);
  } catch (error) {
    return ui.alert('連結失敗：' + error.message);
  }
  // User properties: people you share the sheet with cannot read them, nor can the agents.
  PropertiesService.getUserProperties().setProperties({ MOODLE_TOKEN: token, MOODLE_USER: String(info.userid) });
  prepareSheets_();
  removeTriggers_();
  SYNC_HOURS.forEach(hour => ScriptApp.newTrigger('sync').timeBased().everyDays(1).atHour(hour).create());
  sync();
  ui.alert('完成。請看「作業」和「公告」分頁，之後每天會自動更新兩次。');
}

function disconnect() {
  removeTriggers_();
  PropertiesService.getUserProperties().deleteProperty('MOODLE_TOKEN').deleteProperty('MOODLE_USER');
  SpreadsheetApp.getUi().alert('已停止，這裡的 token 已刪除。\n\nMoodle 仍然接受那個 token，要完全失效請到 Moodle「偏好設定 → 安全金鑰」重設。試算表的內容會保留。');
}

function removeTriggers_() {
  ScriptApp.getProjectTriggers().forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

// ----- Moodle -----

/** { courseids: [5, 6] } → { 'courseids[0]': '5', 'courseids[1]': '6' }, as Moodle's REST server reads it. */
function flatten_(params) {
  const flat = {};
  const add = (key, value) => {
    if (value !== null && typeof value === 'object') Object.keys(value).forEach(name => add(`${key}[${name}]`, value[name]));
    else flat[key] = String(value);
  };
  Object.keys(params).forEach(key => add(key, params[key]));
  return flat;
}

function request_(name, params, token) {
  if (!READ_FUNCTIONS.includes(name)) throw new Error('Not an allowed function: ' + name);
  return {
    url: ORIGIN + '/webservice/rest/server.php',
    method: 'post',
    payload: { ...flatten_(params), wstoken: token, wsfunction: name, moodlewsrestformat: 'json' },
    followRedirects: false,
    muteHttpExceptions: true
  };
}

function moodle_(name, params, token) {
  return moodleAll_([[name, params]], token)[0]();
}

/**
 * Make several calls [name, params], BATCH at a time. Returns one function per call, in order:
 * it returns that call's data or throws its error, so one failure does not hide the others.
 */
function moodleAll_(calls, token) {
  const results = [];
  for (let start = 0; start < calls.length; start += BATCH) {
    const requests = calls.slice(start, start + BATCH).map(([name, params]) => request_(name, params, token));
    try {
      results.push(...UrlFetchApp.fetchAll(requests).map(response => () => answer_(response)));
    } catch (error) { // one lost connection fails the whole batch: ask for each on its own
      results.push(...requests.map(request => () => answer_(UrlFetchApp.fetchAll([request])[0])));
    }
  }
  return results;
}

function answer_(response) {
  if (response.getResponseCode() !== 200) throw new Error('Moodle 回應 HTTP ' + response.getResponseCode());
  let data;
  try {
    data = JSON.parse(response.getContentText());
  } catch (error) {
    throw new Error('Moodle 的回應不是 JSON（可能在維護）');
  }
  if (data && (data.exception || data.errorcode)) {
    const failure = new Error(data.errorcode === 'invalidtoken' ? 'token 已失效，請重新連結' : data.message || data.errorcode);
    failure.fatal = data.errorcode === 'invalidtoken';
    throw failure;
  }
  return data;
}

/** Rows for the TASKS and NEWS tabs. `failed`: kinds not read completely. */
function collect_(token, userid, now) {
  const tasks = [];
  const news = [];
  const failed = new Set();
  const attempt = (kind, read) => {
    try {
      return read();
    } catch (error) {
      if (error.fatal) throw error;
      failed.add(kind);
      console.warn(kind, error.message);
      return null;
    }
  };

  const courses = currentCourses_(moodle_('core_enrol_get_users_courses', { userid }, token), now);
  const names = new Map(courses.map(course => [course.id, course.name]));
  const courseids = [...names.keys()];
  const [readEvents, readAssignments, readForums] = moodleAll_([
    ['core_calendar_get_action_events_by_timesort', { timesortfrom: Math.floor(now / 1000), limitnum: 50 }],
    ...(courseids.length > 0 ? [
      ['mod_assign_get_assignments', { courseids }],
      ['mod_forum_get_forums_by_courses', { courseids }]
    ] : [])
  ], token);

  if (courseids.length > 0) {
    const oldest = now / 1000 - LATE_DAYS * 86400;
    // Long overdue: not worth a request each (an extension on one this old is missed).
    const assignments = readAssignments().courses.flatMap(course => course.assignments)
      .filter(assignment => !assignment.duedate || assignment.duedate >= oldest);
    const forums = (attempt('news', readForums) || []).filter(item => item.type === 'news');
    const details = moodleAll_([
      ...assignments.map(assignment => ['mod_assign_get_submission_status', { assignid: assignment.id }]),
      ...forums.map(forum => ['mod_forum_get_forum_discussions',
        { forumid: forum.id, sortorder: 3, page: 0, perpage: 10 }]) // 3: newest first
    ], token);

    for (const assignment of assignments) {
      const status = attempt('status', details.shift());
      const attempted = status && status.lastattempt;
      const due = Math.max(assignment.duedate || 0, (attempted && attempted.extensionduedate) || 0);
      tasks.push(['assign:' + assignment.cmid, '作業', names.get(assignment.course) || '', text_(assignment.name),
        due ? stamp_(due) : '', submissionState_(assignment, attempted, due, now),
        ORIGIN + '/mod/assign/view.php?id=' + assignment.cmid]);
    }

    for (const forum of forums) {
      const found = attempt('news', details.shift());
      for (const post of (found && found.discussions) || []) {
        const posted = Math.max(post.created, post.timestart || 0);
        if (posted < now / 1000 - NEWS_DAYS * 86400) continue;
        const title = text_(post.name);
        const body = text_(post.message);
        news.push(['news:' + post.discussion, EXAM.test(title + ' ' + body) ? '考試公告' : '公告', names.get(forum.course) || '', title,
          stamp_(posted).slice(0, 10), ORIGIN + '/mod/forum/discuss.php?d=' + post.discussion,
          body.length > EXCERPT_LENGTH ? body.slice(0, EXCERPT_LENGTH) + '…' : body]);
      }
    }
  }

  // Quizzes and other activities with a deadline. Assignments are listed above, with their status.
  const upcoming = attempt('event', readEvents);
  for (const event of (upcoming && upcoming.events) || []) {
    if (event.modulename === 'assign') continue;
    const url = String(event.url || '');
    tasks.push(['event:' + event.id, '活動', event.course ? courseName_(event.course.fullname).name : '', text_(event.name),
      stamp_(event.timesort), '還沒完成', url.startsWith(ORIGIN + '/') ? url : ORIGIN + '/my/']);
  }
  return { tasks, news, failed };
}

function submissionState_(assignment, attempt, due, now) {
  if (!attempt) return '查不到狀態';
  if (assignment.nosubmissions || !attempt.submissionsenabled) return '不用線上交';
  const submission = (assignment.teamsubmission && attempt.teamsubmission) || attempt.submission;
  const status = submission && submission.status;
  if (status === 'submitted') return '已繳交';
  const late = due > 0 && due * 1000 <= now;
  if (late && !attempt.caneditowner) return '沒交，已截止';
  const state = status === 'draft' ? '草稿還沒送出' : status === 'reopened' ? '退回，要重交' : '還沒交';
  return late ? state + '（逾期，還能交）' : state;
}

/** "1151_資訊安全 INFORMATION SECURITY" → { semester: '1151', name: '資訊安全' }. Same rules as src/core.js. */
function courseName_(fullname) {
  const match = text_(fullname).match(/^(?:(\d{3}[12])_)?(.*)$/);
  const words = match[2].replace(/\s*[(（](母課程|子課程)[)）]\s*$/, '').split(' ');
  // The English title starts at the first word after which no Chinese remains.
  const chinese = /[\u3000-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef]/;
  const start = words.findIndex((word, index) => {
    const rest = words.slice(index).join(' ');
    return index > 0 && chinese.test(words.slice(0, index).join(' ')) && !chinese.test(rest) && /[A-Za-z]/.test(rest);
  });
  return { semester: match[1] || null, name: (start > 0 ? words.slice(0, start) : words).join(' ') };
}

/** This semester's courses, or the latest semester's when this one has none yet. */
function currentCourses_(enrolled, now) {
  const courses = enrolled.map(course => ({ id: course.id, ...courseName_(course.fullname) })).filter(course => course.semester);
  const date = new Date(now);
  const year = date.getFullYear() - 1911;
  const month = date.getMonth() + 1;
  const today = month >= 8 ? `${year}1` : month === 1 ? `${year - 1}1` : `${year - 1}2`;
  const semesters = courses.map(course => course.semester).sort();
  const wanted = semesters.includes(today) ? today : semesters[semesters.length - 1];
  return courses.filter(course => course.semester === wanted);
}

/**
 * Moodle text as one plain line. A first character that Sheets would read as the start of a
 * formula becomes its full-width twin, so a title like "=IMPORTDATA(…)" stays a title.
 */
function text_(html) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(html == null ? '' : html)
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|td|th|h[1-6])>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec, hex, name) => {
      if (name) return entities[name.toLowerCase()] || whole;
      const code = dec ? Number(dec) : parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    })
    .replace(/\s+/g, ' ').trim()
    .replace(/^[=+\-@']/, first => String.fromCharCode(first.charCodeAt(0) + 0xfee0));
}

function stamp_(seconds) {
  return Utilities.formatDate(new Date(seconds * 1000), 'Asia/Taipei', 'yyyy-MM-dd HH:mm');
}

// ----- sheet -----

function prepareSheets_() {
  const book = SpreadsheetApp.getActive();
  if (!book.getSheetByName(STATUS_SHEET)) book.insertSheet(STATUS_SHEET);
  [TASKS, NEWS].forEach(({ name, headers }, index) => {
    if (book.getSheetByName(name)) return;
    const sheet = book.insertSheet(name, index);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  });
}

function report_(error) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(STATUS_SHEET);
  if (!sheet) return;
  const now = stamp_(Date.now() / 1000);
  const last = error ? sheet.getRange(1, 2).getDisplayValue() : now;
  sheet.getRange(1, 1, 3, 2).setNumberFormat('@')
    .setValues([['上次成功更新', last], ['上次嘗試', now], ['錯誤', error ? text_(error.message) : '無']]);
}

/** Read Moodle and replace both lists. */
function sync() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30 * 1000)) return; // the other run does the work
  try {
    const { MOODLE_TOKEN: token, MOODLE_USER: userid } = PropertiesService.getUserProperties().getProperties();
    if (!token) throw new Error('還沒有連結 Moodle');
    const { tasks, news, failed } = collect_(token, userid, Date.now());
    // Soonest deadline first, those without one last; newest announcement first.
    write_(TASKS, tasks, failed, (a, b) => (a || '9999').localeCompare(b || '9999'));
    write_(NEWS, news, failed, (a, b) => b.localeCompare(a));
    report_(failed.size > 0 ? new Error('部分資料沒有更新：' + [...failed].join('、')) : null);
  } catch (error) {
    report_(error);
    throw error; // Google mails you about failed runs
  } finally {
    lock.releaseLock();
  }
}

/** Replace a tab's rows. Kinds that could not be read keep their old ones. */
function write_({ name, headers }, rows, failed, compareDates) {
  const sheet = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sheet) throw new Error(`找不到「${name}」分頁，請重新連結`);
  const count = Math.max(sheet.getLastRow() - 1, 0);
  const old = count > 0 ? sheet.getRange(2, 1, count, headers.length).getValues() : [];
  const ids = new Set(rows.map(row => row[0]));
  const list = [...rows, ...old.filter(row => failed.has(String(row[0]).split(':')[0]) && !ids.has(row[0]))];
  list.sort((a, b) => compareDates(String(a[DATE]), String(b[DATE])));
  while (list.length < count) list.push(headers.map(() => '')); // blank out leftovers in the same write
  if (list.length === 0) return;
  const missing = list.length + 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), missing);
  sheet.getRange(2, 1, list.length, headers.length).setNumberFormat('@').setValues(list);
}
