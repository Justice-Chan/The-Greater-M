<div align="center">

# The Greater M

**讓成大 Moodle 更好找課、不漏作業的 Chrome 擴充功能。**

從 [RogerH0711/TheGreatM](https://github.com/RogerH0711/TheGreatM) 改出來的版本，最初的原專案是 [jackaopen/TheBetterM](https://github.com/jackaopen/TheBetterM)。個人化首頁只留要交的作業、最新公告和本學期課程；學校連結、行事曆等其他內容放在首頁。

**[下載最新版](https://github.com/Justice-Chan/The-Greater-M/releases/latest)**

</div>

## 功能

- **個人化首頁**：只留要交的作業、公告和本學期課程。快到期的作業標紅色；不用理的作業和看過的公告可以隱藏，之後都能找回。
- **首頁**：學校連結、行事曆、課程總覽、過去學期的課程等，要看再展開。
- **截止提醒**：截止前 24 小時和 3 小時跳系統通知，擴充功能圖示上顯示 48 小時內截止的作業數。
- **小視窗**：點擴充功能圖示，不開 Moodle 也能看作業、公告和課程。
- **快速跳轉**：按 `⌘K`（Windows 是 `Ctrl+K`），輸入課名、課號或作業名稱就能跳過去。
- **課程頁**：上方有章節目錄，點了直接跳到那一章。
- **課程分類**：分成必修、選修、系外選修、通識、其他。Moodle 沒有必選修的資料，必修要自己在個人化首頁的「更多 → 調整課程分類與順序」標出來。
- **登入**：自動填入 Moodle 和其他成大網站的驗證碼，目前沒有開關。「保持登入」可以避免閒置 2 小時被登出，預設關閉。
- **深色模式**：預設關閉。

### 背景更新（選用）

在「設定 → 功能 → 背景更新」用 Moodle 帳密連結一次，會多出下面的功能。沒連結的話，提醒和小視窗用的是你上次開 Moodle 時的資料。

- 公告列表和新公告通知。
- 作業的繳交狀態，也會列出過期但還能補交的。
- 沒開 Moodle 也會每 2 小時更新一次（Chrome 要開著）。

### 讓 AI agent 讀 Moodle（選用）

[`apps-script/`](./apps-script/README.md) 每天兩次把作業和公告寫進你自己的 Google 試算表。它跟擴充功能各自獨立，要另外安裝。

## 安裝

只支援電腦版 Chrome。

1. 到 [Releases](https://github.com/Justice-Chan/The-Greater-M/releases/latest) 下載 `The-Greater-M-<版本>.zip` 並解壓縮，把 `The-Greater-M` 資料夾放到不會刪掉的地方。
2. 打開 `chrome://extensions`，開啟右上角的「開發人員模式」。
3. 按「載入未封裝項目」，選 `The-Greater-M` 資料夾，再重新整理 Moodle 頁面。

裝過 TheBetterM、The Great M 或 NCKU Moodle Keeper 的話，請先停用。

**更新**：不會自動更新。下載新版，用新的資料夾取代舊的，在 `chrome://extensions` 按重新整理，再重新整理 Moodle 頁面。設定會保留。

**沒有跳通知**：macOS 要在「系統設定 → 通知 → Google Chrome」允許通知。

**加退選後課程沒更新**：在設定頁的「課程」按「重新抓取」。

## 資料與權限

- 擴充功能只跟 `moodle.ncku.edu.tw` 連線，資料存在你自己的瀏覽器。
- 如果 Chrome 有開同步，設定、課程分類和隱藏的作業會同步到你的其他電腦。課程、作業、公告和 token 不會。
- 驗證碼在你的電腦上辨識，只在 `ncku.edu.tw` 的登入頁填入，不讀取其他內容。
- 背景更新的密碼只用來跟 Moodle 換一次 token，不會儲存。**token 的權限等同你的 Moodle 帳號**，而且沒有加密，共用電腦請不要連結。程式只會用它讀取資料。
- 「中斷連結」只刪掉這台電腦上的 token。要完全失效，請到 Moodle「偏好設定 → 安全金鑰」重設，手機的 Moodle App 也會一起登出。

## 開發

clone 之後，在「載入未封裝項目」選 [`src`](./src)。大部分檔案開頭都有說明。

- 樣式改 `styles/`，再執行 `python3 tools/build_css.py` 產生 `src/styles/`。
- `python3 tools/package.py` 會打包出 `dist/The-Greater-M-<版本>.zip`。
- 解析課名和判斷考試的規則，`src/core.js` 和 `apps-script/Code.gs` 各有一份，要一起改。
- 存下來測試用的 Moodle 頁面含有個人資料，請放在 `fixtures/`，git 會忽略它。
- 測試通知：在 `chrome://extensions` 點「Service Worker」，在 Console 執行 `await tbmDebug.test()`。

## 致謝與授權

授權是 [GPL-3.0](./LICENSE)。

- [jackaopen/TheBetterM](https://github.com/jackaopen/TheBetterM)：最初的原專案，介面樣式、驗證碼辨識和整體架構都來自這裡。
- [RogerH0711/TheGreatM](https://github.com/RogerH0711/TheGreatM)：這個版本的直接來源，首頁資料、提醒和背景更新等大部分功能都來自這裡。
- [BigBlueW/ncku-moodle-keeper](https://github.com/BigBlueW/ncku-moodle-keeper)（[MIT](./src/vendor/keeper/LICENSE)）：保持登入，以及其他成大網站的驗證碼辨識。

這個版本的修改：

- 3.0.0（2026-12-31）：改名，重新設計首頁、內頁、小視窗、設定頁和圖示，預設改為淺色；拿掉日期尺、登入提醒卡片、分類顏色和側欄的「我的課程」分頁。
- 2.0.1（2026-12-31）：減少請求、加快慢速頁面的顯示、token 改存 IndexedDB、精簡 CSS、重寫 `apps-script/`。
