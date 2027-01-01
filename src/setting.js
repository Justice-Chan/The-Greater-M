// Applies the light/dark mode on Moodle pages and the options page.
// The options page's controls live in options.js.
// The page stays hidden until `appearance-ready`, so this is also where the first paint is
// prepared: what the feature scripts are about to replace starts out hidden, not flashing.
// That happens once the content is there, without waiting for Moodle's scripts after it.
(function () {
  const extension = globalThis.browser ?? chrome;

  const DEFAULT_MODE = 'light';
  const REVEAL_AFTER_MS = 1500;
  const LAST_MODE = 'tbm-mode'; // in localStorage, which can be read before the page is laid out
  const html = document.documentElement;
  const onMoodle = location.hostname === 'moodle.ncku.edu.tw';
  let darkSheet = null;

  function applyMode(mode) {
    if (html.dataset.bgtheme !== mode) html.dataset.bgtheme = mode;
    if (mode !== 'dark' || !onMoodle || darkSheet) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = extension.runtime.getURL('styles/dark.css');
    darkSheet = new Promise(done => { link.onload = link.onerror = done; });
    html.append(link);
  }

  function useSettings(settings) {
    const mode = settings?.mode === 'dark' ? 'dark' : DEFAULT_MODE;
    applyMode(mode);
    try {
      localStorage.setItem(LAST_MODE, mode);
    } catch { /* blocked: the mode is then applied a little later */ }
  }

  function lastMode() {
    try {
      const mode = localStorage.getItem(LAST_MODE);
      return ['light', 'dark'].includes(mode) ? mode : null;
    } catch {
      return null;
    }
  }

  /** What `find` returns, as soon as it finds something; whatever it returns once the page is parsed. */
  function until(find) {
    return new Promise(resolve => {
      const observer = new MutationObserver(check);
      function check() {
        const found = find();
        if (!found && document.readyState === 'loading') return;
        observer.disconnect();
        resolve(found);
      }
      observer.observe(document, { childList: true, subtree: true });
      document.addEventListener('DOMContentLoaded', check, { once: true });
      check();
    });
  }

  /** `tbm-pending`: the home pages wait until they are rearranged; dropped after a while if they never come. */
  function prepareFirstPaint() {
    const loggedIn = !!document.querySelector('a[href*="logout.php?sesskey="]');
    if (!loggedIn || !onMoodle) return;
    if (!['page-site-index', 'page-my-index'].includes(document.body.id)) return;
    if (html.classList.contains('tbm-home-ready')) return; // the front page is often done before this
    html.classList.add('tbm-pending');
    setTimeout(() => html.classList.remove('tbm-pending'), 3000);
  }

  /**
   * Pages that share styles. The stylesheets used to repeat these id lists in every selector;
   * now the body gets one class per group. In the CSS, `:is(.tbm-p-read, #_)` keeps the weight
   * of an id selector (nothing has the id "_"), so which rule wins is unchanged.
   */
  const PAGE_GROUPS = {
    'tbm-p-read': `site-index my-index message-index my-courses course-index course-index-category
      course-search calendar-view mod-forum-index mod-forum-view mod-forum-discuss mod-assign-view
      grade-report-user-index grade-report-overview-index user-profile user-view mod-page-view
      mod-book-view mod-resource-view mod-folder-view mod-url-view course-view-topics
      course-view-weeks search-index mod-forum-search user-index course-view-participants
      course-info course-recent mod-assign-index mod-book-index mod-page-index mod-resource-index
      mod-folder-index mod-url-index mod-glossary-index mod-data-index mod-wiki-index
      mod-glossary-view mod-glossary-showentry mod-data-view mod-wiki-view`,
    'tbm-p-user': `user-profile user-view user-index user-preferences user-edit user-editadvanced user-forum
      user-editor user-language user-calendar`,
    'tbm-p-tools': `mod-questionnaire-view mod-questionnaire-index mod-attendance-view mod-attendance-index
      mod-choice-view mod-choice-index mod-quiz-view mod-quiz-index mod-lightboxgallery-view
      mod-forum-user mod-forum-post`,
    'tbm-p-account': `user-course user-portfolio user-portfoliologs user-calendar user-editor user-index
      user-profile user-edit user-preferences user-forum user-language user-view course-user
      course-resources`
  };

  /**
   * What the page contains, as classes on <body> for the stylesheets. They used to ask with
   * `body:has(…)`, and then nearly every change to a page made the browser restyle all of it.
   * `html body form#_._` in those selectors matches nothing; it keeps their old specificity.
   */
  const CONTENTS = {
    'tbm-form': `form.mform:not(body#page-search-index form), .editor_atto_wrap, .tox-tinymce,
      [contenteditable="true"], .filemanager`,
    'tbm-notices': '#region-main [data-region="notification-content-item-container"]',
    'tbm-own-navbar': 'body > .navbar.navbar-custom'
  };

  function markContents(body) {
    const update = () => {
      for (const [name, selector] of Object.entries(CONTENTS)) body.classList.toggle(name, !!body.querySelector(selector));
    };
    update();
    new MutationObserver(update).observe(body, { childList: true, subtree: true });
  }

  /** The classes our theme needs on <body>; also used for the framed dashboard (frontpage.js). */
  function markBody(body = document.body) {
    const { classList, id } = body;
    classList.add('moodle-ncku-edu-tw');
    for (const [name, pages] of Object.entries(PAGE_GROUPS)) {
      if (pages.split(/\s+/).some(page => id === 'page-' + page)) classList.add(name);
    }
    if (id.startsWith('page-course-view-')) classList.add('tbm-p-read'); // one per course format
    markContents(body);
  }

  function reveal() {
    if (!html.dataset.bgtheme) applyMode(DEFAULT_MODE);
    html.classList.add('appearance-ready');
  }

  async function start() {
    await contentParsed;
    if (!html.dataset.bgtheme) await settings;
    await darkSheet;
    // Shown already (a slow page): hiding parts of it again would only flicker.
    if (!html.classList.contains('appearance-ready')) prepareFirstPaint();
    reveal();
  }

  // Read the settings while the page is still loading; they are ready before it is.
  const settings = extension.storage.local.get('themeSettings').catch(error => {
    console.warn(error);
    return {};
  });
  const last = lastMode();
  if (last) applyMode(last);
  settings.then(({ themeSettings }) => useSettings(themeSettings));
  extension.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && 'themeSettings' in changes) useSettings(changes.themeSettings.newValue);
  });
  // Moodle's footer, and the scripts inside it, come after everything else.
  const contentParsed = until(() => document.getElementById('page-footer'));
  Object.assign(globalThis.TBM ??= {}, { markBody, contentParsed });
  until(() => document.body).then(() => markBody());
  // Whatever happens above, never keep the page hidden for longer than this.
  setTimeout(reveal, REVEAL_AFTER_MS);

  start().catch(console.warn);
})();
