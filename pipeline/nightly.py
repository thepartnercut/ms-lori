#!/usr/bin/env python3
"""Ms Lori nightly pipeline, step 1 and 2: collect new answers and transcribe them with Whisper.

Runs in a Claude cloud session (no Mac, no keys). It reads recordings through the same Google
Apps Script web app her recording app uses (action=state lists them, action=audio returns one),
transcribes each new one locally with faster-whisper, and files the text in the library:

  <library>/transcripts/<same name as the audio>.txt   one per answer (question + her words)
  <library>/index.json                                  what has been done, so nothing repeats
  <library>/library.md                                  every answer so far, grouped by topic

Usage:
  python3 pipeline/nightly.py --exec-url https://script.google.com/macros/s/<id>/exec \
      [--library /mnt/project-files/ms-lori-library] [--model small.en] [--limit N]
The exec URL can also come from the MS_LORI_EXEC_URL environment variable or
<library>/.exec_url (one line). Whisper model files are cached in <library>/.models so they are
downloaded only once.
"""
import argparse, base64, datetime as dt, json, os, re, sys, tempfile, time, urllib.parse, urllib.request
from pathlib import Path

os.environ.setdefault('HF_HUB_DISABLE_XET', '1')  # plain HTTPS download (the Xet client needs extra hosts)

REPO = Path(__file__).resolve().parent.parent
DEFAULT_LIBRARY = '/mnt/project-files/ms-lori-library'
# Helps Whisper spell classroom words correctly (e.g. it heard "uni-fix" and "one and one correspondence").
TEACHING_TERMS = ('Unifix cubes, one-to-one correspondence, manipulatives, phonemic awareness, phonics, '
                  'CVC words, sight words, Elkonin boxes, ten frames, circle time, centers, rhyming.')


def load_questions():
    """The questions live in index.html: QUESTIONS (one JSON object per line) and FOLLOWUPS
    ("qNNN": [follow-up texts], ids qNNN-f1, qNNN-f2, ...)."""
    html = (REPO / 'index.html').read_text(encoding='utf-8')
    block = html[html.index('const QUESTIONS = ['):]
    block = block[:block.index('\n];')]
    qs = {}
    for line in block.splitlines():
        line = line.strip().rstrip(',')
        if line.startswith('{"id"'):
            q = json.loads(line)
            qs[q['id']] = q
    if 'const FOLLOWUPS = {' in html:
        fb = html[html.index('const FOLLOWUPS = {') + len('const FOLLOWUPS = '):]
        fb = fb[:fb.index('\n};') + 2]
        for pid, texts in json.loads(fb).items():
            p = qs[pid]
            for i, t in enumerate(texts, 1):
                qs['%s-f%d' % (pid, i)] = {'id': '%s-f%d' % (pid, i), 'parent': pid, 'topic': p['topic'],
                                            'grades': p['grades'], 'text': t, 'main_question': p['text']}
    if 'const GO_BACK = [' in html:  # questions about an earlier answer that came out short ("about" = that question)
        gb = html[html.index('const GO_BACK = ['):]
        for line in gb[:gb.index('\n];')].splitlines():
            line = line.strip().rstrip(',')
            if line.startswith('{"id"'):
                q = json.loads(line)
                qs[q['id']] = dict(q, about_question=qs[q['about']]['text'])
    qs['consent01'] = {'id': 'consent01', 'topic': 'Voice permission', 'grades': 'n/a',
                       'text': "I'm Lori, and I agree to have my voice cloned with HeyGen for my Learn with Ms. Lori videos."}
    return qs


def exec_url_from(value):
    """Accepts the /exec URL, a bare deployment id, or the admin/Mom link (…#s=<id>&admin)."""
    value = (value or '').strip()
    m = re.search(r'[#&?]s=([A-Za-z0-9_-]{20,})', value) or re.fullmatch(r'([A-Za-z0-9_-]{20,})', value)
    if m:
        return 'https://script.google.com/macros/s/%s/exec' % m.group(1)
    if re.match(r'^https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec$', value):
        return value
    raise SystemExit('Could not find the Apps Script address in: %r' % value[:80])


def get_json(url, params, tries=4, timeout=120):
    full = url + ('&' if '?' in url else '?') + urllib.parse.urlencode(params)
    last = None
    for i in range(tries):
        try:
            with urllib.request.urlopen(full, timeout=timeout) as r:  # follows Google's redirect
                data = json.loads(r.read().decode('utf-8'))
            if not data.get('ok'):
                raise RuntimeError('Apps Script said: %s' % data.get('error'))
            return data
        except Exception as e:  # network blips, Google 5xx
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError('Could not reach the recording backend: %s' % last)


def load_index(lib):
    p = lib / 'index.json'
    return json.loads(p.read_text()) if p.exists() else {'done': {}, 'failed': {}}


def save_index(lib, idx):
    p = lib / 'index.json'
    tmp = p.with_suffix('.tmp')
    tmp.write_text(json.dumps(idx, indent=1, sort_keys=True))
    tmp.replace(p)


def transcript_text(rec, q, words):
    mins = round((rec.get('seconds') or 0) / 60)
    head = [
        'Question %s (%s, grades %s):' % (rec['qid'], q.get('topic', ''), q.get('grades', '')) if q else 'Question %s:' % rec['qid'],
        ('(Follow-up %s to: %s)\n' % (rec['qid'].split('-f')[1], q['main_question']) if q.get('parent') else
         '(Go-back question about: %s)\n' % q['about_question'] if q.get('about') else '') + q.get('text', '') if q else '',
        '',
        'Recorded %s, take %s%s.' % (rec['day'], rec.get('take', 1), ', about %d minute%s' % (mins, '' if mins == 1 else 's') if mins else ''),
        'Audio file: %s' % rec['file'],
        '',
        "Ms Lori's answer:",
        '',
    ]
    return '\n'.join(head) + '\n' + (words.strip() or '(No speech was heard in this recording.)') + '\n'


def paragraphs(segments, gap=1.5):
    """Join Whisper segments into paragraphs, breaking where she pauses."""
    out, cur, last_end = [], [], None
    for s in segments:
        t = s.text.strip()
        if not t:
            continue
        if cur and last_end is not None and s.start - last_end > gap:
            out.append(' '.join(cur)); cur = []
        cur.append(t); last_end = s.end
    if cur:
        out.append(' '.join(cur))
    return '\n\n'.join(out)


class Transcriber:
    def __init__(self, model_name, cache_dir):
        if any(Path(cache_dir).glob('models--*/snapshots/*/model.bin')):
            os.environ['HF_HUB_OFFLINE'] = '1'  # model already saved in the project: no download needed
        from faster_whisper import WhisperModel
        self.model = WhisperModel(model_name, device='cpu', compute_type='int8', download_root=str(cache_dir),
                                  cpu_threads=os.cpu_count() or 4)
        self.name = model_name

    def __call__(self, audio_path, prompt):
        segments, info = self.model.transcribe(
            str(audio_path), language='en', beam_size=5, vad_filter=True,
            initial_prompt=prompt[-800:], condition_on_previous_text=True)
        return paragraphs(list(segments))


def sort_key(d):
    """Main answer first, then its follow-ups, then go-back answers about it."""
    base, _, f = d['qid'].partition('-f')
    return (d.get('about') or base, 1 if d.get('about') else 0, base, int(f or 0), d['day'], d['take'])


def rebuild_library_md(lib, idx, questions):
    by_topic = {}
    for fid, d in idx['done'].items():
        by_topic.setdefault((d.get('topic') or 'Other', d.get('grades') or ''), []).append(d)
    lines = ['# Learn with Ms. Lori: answer library', '',
             '%d answers transcribed. Updated %s.' % (len(idx['done']), dt.datetime.now().strftime('%Y-%m-%d %H:%M')), '']
    for (topic, grades), items in sorted(by_topic.items(), key=lambda kv: min(sort_key(i) for i in kv[1])):
        lines += ['## %s (%s)' % (topic, grades), '']
        for d in sorted(items, key=sort_key):
            body = (lib / 'transcripts' / d['transcript']).read_text().split("Ms Lori's answer:\n\n", 1)[-1].strip()
            lines += ['### %s, %s, take %s' % (d['qid'], d['day'], d['take']), '', '> ' + d['question'], '', body, '']
    (lib / 'library.md').write_text('\n'.join(lines))


def run(exec_url, lib, model_name='small.en', limit=None, transcriber=None, log=print):
    lib.mkdir(parents=True, exist_ok=True)
    (lib / 'transcripts').mkdir(exist_ok=True)
    questions = load_questions()
    idx = load_index(lib)
    state = get_json(exec_url, {'action': 'state'})
    recs = [r for r in state['log'] if r.get('status') == 'recorded' and r.get('fileId')]
    todo = [r for r in recs if r['fileId'] not in idx['done'] and idx['failed'].get(r['fileId'], {}).get('tries', 0) < 3]
    log('%d recordings in Drive, %d already transcribed, %d to do.' % (len(recs), len(recs) - len(todo), len(todo)))
    if limit:
        todo = todo[:limit]
    done_now = []
    if todo and transcriber is None:
        transcriber = Transcriber(model_name, lib / '.models')
    for r in todo:
        q = questions.get(r['qid'], {})
        name = re.sub(r'\.[^.]+$', '', r['file'] or (r['fileId'] + '.m4a'))
        try:
            audio = get_json(exec_url, {'action': 'audio', 'id': r['fileId']}, timeout=300)
            ext = (re.search(r'\.([a-z0-9]+)$', r['file'] or '') or [None, 'm4a'])[1]
            with tempfile.NamedTemporaryFile(suffix='.' + ext) as f:
                f.write(base64.b64decode(audio['data'])); f.flush()
                started = time.time()
                prompt = ('Ms Lori, a veteran early childhood teacher, answers: ' + q.get('main_question', '') + ' ' + q.get('text', '') +
                          ' Terms she may use: ' + TEACHING_TERMS)
                words = transcriber(f.name, prompt)
            (lib / 'transcripts' / (name + '.txt')).write_text(transcript_text(r, q, words))
            idx['done'][r['fileId']] = {
                'transcript': name + '.txt', 'qid': r['qid'], 'day': r['day'], 'take': r.get('take', 1),
                'seconds': r.get('seconds', 0), 'about': q.get('about', ''), 'topic': q.get('topic', ''), 'grades': q.get('grades', ''),
                'question': q.get('text', ''), 'audio_url': r.get('url', ''),
                'transcribed_at': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                'model': getattr(transcriber, 'name', 'test'), 'took_s': round(time.time() - started, 1)}
            idx['failed'].pop(r['fileId'], None)
            done_now.append(name)
            log('  transcribed %s (%ss of audio in %ss)' % (name, r.get('seconds', '?'), idx['done'][r['fileId']]['took_s']))
        except Exception as e:
            f_ = idx['failed'].setdefault(r['fileId'], {'tries': 0})
            f_['tries'] += 1; f_['error'] = str(e)[:300]; f_['file'] = r.get('file')
            log('  could not transcribe %s: %s' % (name, e))
        save_index(lib, idx)
    rebuild_library_md(lib, idx, questions)
    return {'new': done_now, 'total': len(idx['done']), 'failed': {k: v for k, v in idx['failed'].items()}}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--exec-url'); ap.add_argument('--library', default=DEFAULT_LIBRARY)
    ap.add_argument('--model', default='small.en'); ap.add_argument('--limit', type=int)
    a = ap.parse_args()
    lib = Path(a.library)
    src = a.exec_url or os.environ.get('MS_LORI_EXEC_URL') or ((lib / '.exec_url').read_text() if (lib / '.exec_url').exists() else '')
    res = run(exec_url_from(src), lib, a.model, a.limit)
    print(json.dumps({'new': len(res['new']), 'total': res['total'], 'failed': len(res['failed'])}))


if __name__ == '__main__':
    main()
