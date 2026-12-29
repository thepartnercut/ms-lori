#!/usr/bin/env python3
"""Nightly step 3: turn thin answers into go-back questions in Ms Lori's app.

A Claude run does the reading and writing; this script does everything that must not go wrong.

  python3 pipeline/go_back.py review            answers not reviewed yet, and how many questions may be added
  python3 pipeline/go_back.py add new.json      checks the questions, puts them in index.html, writes the clip lines
  python3 pipeline/go_back.py done              after publishing: marks the answers from the last review as reviewed

new.json is a list of {"about": "q002", "text": "..."}: "about" is the main question the thin answer belongs to.
"""
import argparse, json, re
from pathlib import Path
import nightly

HTML = nightly.REPO / 'index.html'
MAX_WAITING, MAX_PER_NIGHT, MAX_WORDS = 24, 4, 40


def state_path(lib): return lib / 'go_back.json'
def load_state(lib): return json.loads(state_path(lib).read_text()) if state_path(lib).exists() else {'reviewed': [], 'last_review': []}


def room(questions, log):
    """How many go-back questions may be added tonight, so she is never buried in them."""
    seen = {r['qid'] for r in log if r.get('status') in ('recorded', 'skipped')}
    waiting = [i for i in questions if re.fullmatch(r'd\d+', i) and i not in seen]
    return max(0, min(MAX_PER_NIGHT, MAX_WAITING - len(waiting))), len(waiting)


def review(lib, log):
    idx, st, qs = nightly.load_index(lib), load_state(lib), nightly.load_questions()
    todo = sorted((d for d in idx['done'].values() if d['transcript'] not in st['reviewed'] and d['qid'] != 'consent01'), key=nightly.sort_key)
    st['last_review'] = [d['transcript'] for d in todo]
    state_path(lib).write_text(json.dumps(st, indent=1))
    n, waiting = room(qs, log)
    out = ['%d answers to review. %d go-back questions are still waiting for her, so add at most %d tonight.' % (len(todo), waiting, n)]
    for d in todo:
        body = (lib / 'transcripts' / d['transcript']).read_text().split("Ms Lori's answer:\n\n", 1)[-1].strip()
        about = d.get('about') or d['qid'].split('-f')[0]
        out += ['', '## %s (about %s, %s), %s seconds' % (d['qid'], about, d['topic'], d.get('seconds', '?')), 'Asked: ' + d['question'], 'She said: ' + body]
    return '\n'.join(out)


def check(new, questions, allowed):
    if not isinstance(new, list) or not new: raise SystemExit('No questions to add.')
    if len(new) > allowed: raise SystemExit('Only %d may be added tonight, got %d.' % (allowed, len(new)))
    have = {q['text'].strip().lower() for q in questions.values()}
    for q in new:
        t = q.get('text', '').strip()
        if not re.fullmatch(r'q\d{3}', q.get('about', '')) or q['about'] not in questions: raise SystemExit('Unknown "about": %r' % q)
        if not 5 <= len(t.split()) <= MAX_WORDS: raise SystemExit('Must be 5 to %d words: %r' % (MAX_WORDS, t))
        if re.search(r'[<>`\\]|https?:|</', t): raise SystemExit('Plain words only: %r' % t)
        if t.lower() in have: raise SystemExit('Already asked: %r' % t)
        have.add(t.lower())


def add(new, questions, allowed, html_path=HTML):
    check(new, questions, allowed)
    html = html_path.read_text(encoding='utf-8')
    n = max([int(i[1:]) for i in questions if re.fullmatch(r'd\d+', i)] or [0])
    rows = []
    for k, q in enumerate(new, 1):
        about = questions[q['about']]
        rows.append({'id': 'd%03d' % (n + k), 'about': q['about'], 'grades': about['grades'], 'topic': about['topic'], 'text': q['text'].strip()})
    end = html.index('\n];', html.index('const GO_BACK = ['))
    html = html[:end] + ''.join(',\n  ' + json.dumps(r, ensure_ascii=False) for r in rows) + html[end:]
    html_path.write_text(html, encoding='utf-8')
    return [{'id': r['id'], 'text': r['text']} for r in rows]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['review', 'add', 'done']); ap.add_argument('file', nargs='?')
    ap.add_argument('--library', default=nightly.DEFAULT_LIBRARY); ap.add_argument('--lines', default='/tmp/go_back_lines.json')
    a = ap.parse_args(); lib = Path(a.library)
    if a.cmd == 'done':
        st = load_state(lib); st['reviewed'] = sorted(set(st['reviewed']) | set(st['last_review'])); st['last_review'] = []
        state_path(lib).write_text(json.dumps(st, indent=1)); print('%d answers reviewed so far.' % len(st['reviewed'])); return
    log = nightly.get_json(nightly.exec_url_from((lib / '.exec_url').read_text()), {'action': 'state'})['log']
    if a.cmd == 'review': print(review(lib, log)); return
    qs = nightly.load_questions()
    lines = add(json.loads(Path(a.file).read_text()), qs, room(qs, log)[0])
    Path(a.lines).write_text(json.dumps(lines, indent=1)); print('Added ' + ', '.join(l['id'] for l in lines) + '. Clip lines: ' + a.lines)


if __name__ == '__main__':
    main()
