#!/usr/bin/env python3
"""Pack src/ into dist/The-Greater-M-<version>.zip, ready to unzip and load in Chrome: python3 tools/package.py"""
import json
import zipfile
from pathlib import Path

import build_css

ROOT = Path(__file__).resolve().parent.parent
FOLDER = 'The-Greater-M'  # the same for every version, so an update can replace the old folder
REPO = 'https://github.com/Justice-Chan/The-Greater-M'

INSTALL = f"""The Greater M {{version}}：成大 Moodle 的 Chrome 擴充功能

安裝
1. 把 {FOLDER} 資料夾放到不會刪掉的地方，例如「文件」。Chrome 每次都從這裡讀取，刪掉或搬走就會失效。
2. 用電腦版 Chrome 打開 chrome://extensions，開啟右上角的「開發人員模式」。
3. 按「載入未封裝項目」，選 {FOLDER} 資料夾。
4. 重新整理 Moodle 頁面。

裝過 TheBetterM、The Great M 或 NCKU Moodle Keeper 的話，請先停用，不然會重複套用。

更新（不會自動更新）
1. 下載新版：{REPO}/releases/latest
2. 用新的 {FOLDER} 資料夾取代舊的。
3. 在 chrome://extensions 按這個擴充功能的重新整理，再重新整理 Moodle 頁面。設定會保留。

功能說明、資料與權限、原始碼：{REPO}
授權：GPL-3.0（見 LICENSE）
"""


def files(version):
    """(path in the folder, bytes) of everything that goes into the zip."""
    for path in sorted((ROOT / 'src').rglob('*')):
        if path.is_file() and not path.name.startswith('.'):
            yield path.relative_to(ROOT / 'src').as_posix(), path.read_bytes()
    yield 'LICENSE', (ROOT / 'LICENSE').read_bytes()
    # BOM and CRLF: readable in any Windows Notepad.
    yield 'INSTALL.txt', INSTALL.format(version=version).replace('\n', '\r\n').encode('utf-8-sig')


if __name__ == '__main__':
    build_css.build()
    version = json.loads((ROOT / 'src/manifest.json').read_text(encoding='utf-8'))['version']
    target = ROOT / 'dist' / f'The-Greater-M-{version}.zip'
    target.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in files(version):
            # A fixed date: the same files always give the same zip.
            info = zipfile.ZipInfo(f'{FOLDER}/{name}', (2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, data)
    print(f'{target.relative_to(ROOT)}: {target.stat().st_size:,} bytes')
