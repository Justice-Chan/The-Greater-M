#!/usr/bin/env python3
"""Minify styles/*.css into src/styles/. Edit the files in styles/, then run: python3 tools/build_css.py"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOKEN = re.compile(r'/\*.*?\*/|"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', re.S)


def squeeze(css):
    """CSS outside strings. Spaces around + - * / and before ':' or '(' can matter, so they stay."""
    css = re.sub(r'\s+', ' ', css)
    css = re.sub(r' ?([{};,>]) ?', r'\1', css)
    return css.replace(': ', ':').replace(' !important', '!important')


def minify(css):
    css = TOKEN.sub(lambda m: ' ' if m[0].startswith('/*') else m[0], css)  # comments first
    out, last = [], 0
    for m in TOKEN.finditer(css):
        out += [squeeze(css[last:m.start()]), m[0]]
        last = m.end()
    out.append(squeeze(css[last:]))
    return ''.join(out).replace(';}', '}').strip() + '\n'


def build():
    before = after = 0
    for source in sorted((ROOT / 'styles').glob('*.css')):
        text = source.read_text(encoding='utf-8')
        small = minify(text)
        (ROOT / 'src/styles' / source.name).write_text(small, encoding='utf-8')
        before, after = before + len(text.encode()), after + len(small.encode())
    print(f'{before:,} -> {after:,} bytes')


if __name__ == '__main__':
    build()
