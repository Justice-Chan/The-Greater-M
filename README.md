<div align="center">

# The Greater M

**讓成大 Moodle 更好找課、不漏作業的 Chrome 擴充功能。**

從 [RogerH0711/TheGreatM](https://github.com/RogerH0711/TheGreatM) 改出來的版本，最初的原專案是 [jackaopen/TheBetterM](https://github.com/jackaopen/TheBetterM)。個人化首頁只留要交的作業、最新公告和本學期課程；學校連結、行事曆等其他內容放在首頁。

</div>

---

## 功能

### 個人化首頁

登入後看自己課業的頁面，只有三塊：

- **要交的作業**：7 天內截止的作業依時間排列，24 小時內到期和逾期還能交的時間標紅色，其他都不上色。更晚截止的和沒有期限的收在「之後還有 n 份」。滑鼠移到某一列會出現「不用理」，按了就收起來，可以馬上復原，也可以之後在「更多 → 已繳交與其他」復原。
- **公告**：最新 3 則，未讀的是粗體，點開就算已讀。滑鼠移到看過的公告上會出現「隱藏」，也可以一次「隱藏已讀」，之後都能找回。要先在「設定 → 功能 → 背景更新」連結帳號；沒連結時會顯示一行提示，可以關掉。
- **課程**：本學期的課，依必修、選修、系外選修、通識、其他分段，並寫出最近一項作業的截止時間。滑鼠移到課程上，會換成「作業」「成績」「公布欄」捷徑。

最下面的 **更多** 預設收合，裡面是調整課程分類與順序、已繳交與其他。

### 首頁

學校的 Moodle 首頁不重複放作業、公告和課程，只依序列出可以展開的區塊：學校連結（預設展開）、行事曆與時間軸、Moodle 原本的課程總覽、過去學期的課程、校務資訊、網站公告與討論區、課程類別與搜尋。

行事曆和課程總覽只存在於個人化首頁，所以展開時才會載入。其他區塊會記住上次有沒有展開。

### 截止提醒

- **個人化首頁以外的頁面**：只有 48 小時內有作業截止時，頂端才會出現一行提醒，可以在設定關掉。
- **系統通知**：截止前 24 小時和 3 小時各通知一次，沒開 Moodle 也會跳。
- **圖示數字**：擴充功能圖示上會顯示 48 小時內截止的作業數。
- **工具列小視窗**：點擴充功能圖示會列出要交的作業、公告和本學期課程，不在 Moodle 也能看。資料是 Moodle 分頁上次抓到的，開任一個 Moodle 頁面就會更新（有連結帳號的話，背景更新也會抓）。

### 背景更新、公告與繳交狀態（選用，預設關閉）

在設定頁用 Moodle 帳密連結一次之後：

- **沒開 Moodle 也會更新**：Chrome 開著時，每 2 小時更新一次作業和繳交狀態。
- **新公告通知**：檢查本學期每門課的公布欄，有新公告就跳系統通知；一次超過 3 則會合併成一則。
- **公告列表**：個人化首頁和工具列小視窗會列出最近 14 天的公告，內容提到考試的會標「考試」（關鍵字比對，可能誤判）。
- **作業繳交狀態**：個人化首頁的作業會寫出尚未繳交、草稿還沒送出、被退回要重交，也會列出**過了期限但還能補交的**。小組作業看小組有沒有交。
- 打開某一份作業的頁面時，會馬上重新確認那一份，所以交完就會更新。

第一次連結時，已經存在的公告不會當成新公告。沒有連結的話，其他功能都照原本的方式運作。

### 讓 agent 讀 Moodle（選用，另外安裝）

[`apps-script/`](./apps-script) 是一支在 Google 雲端執行的 Apps Script，每天兩次把待辦、繳交狀態和公告寫進你自己的 Google 試算表，讓 agent 讀取並自己判斷，電腦不用開機。它跟擴充功能各自獨立，設定步驟見 [`apps-script/README.md`](./apps-script/README.md)。

### 課程導覽

- **快速跳轉**：在 Moodle 任一頁按 `⌘K`（Windows 是 `Ctrl+K`），或點左上角的「找課程」，輸入幾個字就能跳到課程（包含過去學期）、作業或常用頁面（成績總覽、行事曆等）。課名、英文名、課號、開課單位都能搜，`⌘/Ctrl+Enter` 在新分頁開。
- **課程頁**：標題改成只顯示中文課名，英文名和學期放在副標；各週主題的間距縮小。上方有一排章節目錄，捲動時會停在頂端並標出目前所在的章節，點了直接跳過去。

#### 必修、選修、通識怎麼分

- 課號 A 開頭的（通識中心、體育室、大學國文、外語）歸「通識」。
- 課號前兩碼是系所代碼。你修最多課的系所當作本系，也可以在設定裡自己填；其他系所的課是「系外選修」。
- Moodle 沒有必選修的資料，本系的課會先算成「選修」。到個人化首頁最下面的「更多 → 調整課程分類與順序」標出必修；其他課分錯了也在這裡改。
- 沒有課號、判斷不出來的歸「其他」。
- 合開的母課程只有一個課號，從別的系選進去時也用同一個選單改。

### 登入

- **保持登入**（預設關閉）：只要有 Moodle 分頁開著，閒置每 45 分鐘跟 Moodle 連線一次，避免閒置 2 小時被登出。
- **驗證碼自動填入**：Moodle 以及選課系統、成績查詢等成大網站的登入頁。全部在本機辨識。

這兩項的做法來自 [NCKU Moodle Keeper](https://github.com/BigBlueW/ncku-moodle-keeper)，裝了這個版本就不用再裝它。

### 原專案保留的功能

- 重新設計的 Moodle 頁面與深色模式（3.0.0 換成新的配色，預設淺色）。
- Moodle 登入頁的四位數驗證碼辨識。
- 課綱連結改在新分頁開啟。

---

## 安裝

只支援桌面版 Chrome，需要用「載入未封裝項目」安裝。

1. 到 [Releases](https://github.com/Justice-Chan/The-Greater-M/releases/latest) 下載 `The-Greater-M-<版本>.zip` 並解壓縮，把 `The-Greater-M` 資料夾放到不會刪掉的地方。Chrome 每次都從這裡讀取，刪掉或搬走就會失效。
2. 打開 `chrome://extensions`，開啟右上角的「開發人員模式」。
3. 按「載入未封裝項目」，選 `The-Greater-M` 資料夾，再重新整理 Moodle 頁面。
4. 如果之前裝過 TheBetterM、The Great M 或 NCKU Moodle Keeper，請先停用，不然會重複套用。

**更新**：不會自動更新。下載新版的 zip，用新的資料夾取代舊的，在 `chrome://extensions` 按擴充功能卡片上的重新整理，再重新整理 Moodle 頁面。設定會保留。

想改程式的話，clone 這個 repo，第 3 步改選 [`src`](./src) 資料夾。

> [!NOTE]
> macOS 要在「系統設定 → 通知 → Google Chrome」允許通知，系統通知才會出現。

---

## 設定

點工具列上的 The Greater M 圖示，再按小視窗右上角的「設定」。「設定」分頁是截止提醒和課程，「功能」分頁是深色模式、保持登入、標題連結和背景更新。滑鼠移到標題旁的 ⓘ 會顯示說明。所有設定改了就直接生效，不用按儲存。

| 設定 | 選項 | 預設 |
| --- | --- | --- |
| 其他頁面頂端提醒 | 開、關（開啟時，48 小時內有作業截止才顯示一行） | 開 |
| 個人化首頁列出的作業 | 3、7、14 天 | 7 天 |
| 系統通知 | 開、關 | 開 |
| 本系代碼 | 留空自動判斷，或填兩碼（例如 F7） | 自動 |
| 深色模式 | 開、關 | 關 |
| 保持登入 | 開、關 | 關 |
| 點標題回個人化首頁 | 開、關 | 開 |
| 背景更新 | 連結 Moodle 帳號、中斷連結 | 未連結 |

在每台電腦登入同一個 Chrome 帳號並開啟同步，設定、課程分類和按過「不用理」的作業就會自動一致。

「設定」分頁另外還有兩個按鈕：

- **全部找回**：把按過「不用理」而從清單消失的作業全部找回來。
- **重新抓取課程與作業**：加退選之後課程列表沒有更新時使用。

---

## 資料與權限

- 資料存在你自己的瀏覽器（`chrome.storage.local`）。設定、課程分類和標成「不用理」的作業另外會透過 Chrome 的同步功能（`chrome.storage.sync`）同步到你登入同一個 Google 帳號的其他電腦；課程、作業、繳交狀態和公告的快取，以及背景更新用的 token 都不會同步。
- 目前是淺色還是深色，另外在 Moodle 網站的 `localStorage` 記一份（只有 `light` 或 `dark`），頁面一開始就能用對的顏色。
- 擴充功能只會跟 `moodle.ncku.edu.tw` 連線，不會把資料傳到其他地方。（另外安裝的 `apps-script/` 會把資料寫進你自己的 Google 試算表。）
- 驗證碼辨識會在 `ncku.edu.tw` 底下的網站執行，但只在登入頁找驗證碼圖片並填入，不讀取也不送出其他內容。
- 沒有開啟背景更新時，背景程式完全不連 Moodle。通知用的是你上次開 Moodle 時存下的作業資料，所以要開過 Moodle，資料才會更新。
- 開啟背景更新時，密碼只會送到 Moodle 換一次 token，不會儲存。這是 Moodle App 用的 token，**權限等同你的 Moodle 帳號**，存在擴充功能自己的 IndexedDB（網頁上的程式讀不到），沒有加密，共用電腦請不要連結。程式只允許呼叫 7 個讀取用的 function（列在 `src/token-api.js`）。
- 「中斷連結」只會刪掉這台電腦上的 token。要讓 token 完全失效，請到 Moodle 的「偏好設定 → 安全金鑰」重設，手機的 Moodle App 也會一起登出。
- 權限：`storage`（存設定和快取）、`alarms`（排定提醒和更新時間）、`notifications`（系統通知），以及連線到 `moodle.ncku.edu.tw`（背景更新）。

---

## 開發

| 檔案 | 負責 |
| --- | --- |
| `src/core.js` | 不碰 DOM 的純邏輯：課名解析、學期判斷、課程分類、截止排序、提醒排程 |
| `src/moodle-api.js` | 取得 sesskey、呼叫 Moodle AJAX API、快取 |
| `src/token-api.js` | 背景更新用的 Moodle App web service：換 token、抓作業、繳交狀態與公告 |
| `src/news.js` | 個人化首頁的課程公告 |
| `src/assignments.js` | 個人化首頁要交的作業、已繳交的作業 |
| `src/ui.js` | 建立 Shadow DOM 元件的小工具 |
| `src/deadlines.js` | 更新截止資料、其他頁面頂端的一行提醒 |
| `src/courses.js` | 個人化首頁的課程列表、調整分類，以及首頁的過去學期 |
| `src/frontpage.js` | 首頁的 Moodle 原有區塊，包含從個人化首頁載入的行事曆與課程總覽 |
| `src/coursepage.js` | 課程頁標題、章節目錄 |
| `src/switcher.js` | `⌘/Ctrl+K` 快速跳轉 |
| `src/popup.html`、`src/popup.js` | 工具列小視窗 |
| `src/background.js` | Service worker：圖示數字、系統通知、背景更新 |
| `src/keepalive.js` | 保持登入 |
| `src/vendor/keeper/` | 其他成大網站的驗證碼辨識（來自 NCKU Moodle Keeper，MIT） |
| `src/options.html`、`src/options.js` | 設定頁 |
| `src/options-account.js` | 設定頁的背景更新：連結與中斷帳號 |
| `apps-script/` | 把 Moodle 資料放進試算表的 Google Apps Script，不會包進擴充功能。解析課名、判斷考試的規則跟 `src/core.js` 各有一份，改的時候兩邊都要改 |
| `src/setting.js` | 套用深淺模式、標記頁面分組（`tbm-p-*`）、決定頁面何時顯示 |
| `src/captsolver.js` | 驗證碼辨識（原專案） |
| `styles/` | 樣式的原始檔，改這裡。原專案的主題樣式；`features.css` 與 `components.css` 是新功能的樣式，`tokens.css` 是兩邊、小視窗和設定頁共用的顏色與字體，`dark.css` 只在深色模式載入 |
| `src/styles/` | 由 `python3 tools/build_css.py` 產生的壓縮版，不要直接改 |
| `tools/package.py` | `python3 tools/package.py` 會重新產生樣式，再把 `src/`、授權和安裝說明打包成 `dist/The-Greater-M-<版本>.zip` |

新元件放在 Shadow DOM 裡，因為原本的深色模式 CSS 寫在 `@layer` 裡又加了 `!important`，從外面蓋不過去。

除錯時可以存 Moodle 頁面的 HTML 和 API 回應來測試，放在 `fixtures/` 底下，這個資料夾已經在 `.gitignore` 裡，因為裡面會有個人資料。

如果系統通知沒有跳出來，可以到 `chrome://extensions` 點這個擴充功能的「Service Worker」，在 Console 執行 `await tbmDebug.test()`，會印出原因並發一則測試通知。

---

## 致謝與授權

- 這個版本的來源：[RogerH0711/TheGreatM](https://github.com/RogerH0711/TheGreatM)。首頁資料、提醒、背景更新等大部分功能都來自這裡。
- 最初的原專案：[jackaopen/TheBetterM](https://github.com/jackaopen/TheBetterM)。介面樣式、驗證碼辨識和整體架構都來自原專案。
- The Great M 修改過原專案：只保留 Chrome 版本，拿掉自訂背景和 header 圖片，並加上大部分的新功能。
- 3.0.0（2026-12-31）的修改：改名為 The Greater M，重新設計首頁、內頁、小視窗、設定頁和圖示，預設改為淺色；拿掉日期尺、登入提醒卡片、分類顏色和側欄的「我的課程」分頁。
- 2.0.1（2026-12-31）的修改：減少驗證碼與保持登入的請求、加快慢速頁面的顯示、token 改存 IndexedDB、精簡並壓縮 CSS、重寫 `apps-script/`。
- 保持登入和其他成大網站的驗證碼辨識：[BigBlueW/ncku-moodle-keeper](https://github.com/BigBlueW/ncku-moodle-keeper)（MIT，授權全文在 `src/vendor/keeper/LICENSE`）。
- 授權：[GPL-3.0](./LICENSE)，跟原專案相同。
