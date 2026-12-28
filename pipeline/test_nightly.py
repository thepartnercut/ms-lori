"""Offline test: mock Apps Script backend (test/mockgas.js) + a fake transcriber. Run: python3 pipeline/test_nightly.py"""
import base64, json, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import nightly

REPO = Path(__file__).resolve().parent.parent
srv = subprocess.Popen(['node', str(REPO / 'test/mockgas.js'), str(REPO), '8791'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
try:
    time.sleep(1.5)
    URL = 'http://localhost:8791/exec'
    def post(b):
        req = urllib.request.Request(URL, data=json.dumps(b).encode(), headers={'Content-Type': 'text/plain'})
        return json.loads(urllib.request.urlopen(req).read())
    m4a = Path(tempfile.mkdtemp()) / 't.m4a'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'aac', str(m4a)], check=True)
    data = base64.b64encode(m4a.read_bytes()).decode()
    for i, qid in enumerate(['q002', 'q014']):
        assert post({'action': 'upload', 'qid': qid, 'day': '2026-12-18', 'topic': 'x', 'take': 1, 'seconds': 125, 'cid': 'c%d' % i, 'mime': 'audio/mp4', 'ext': 'm4a', 'data': data})['ok']
    post({'action': 'skip', 'qid': 'q003', 'day': '2026-12-18', 'cid': 's1'})

    seen = []
    def fake(path, prompt):
        b = Path(path).read_bytes(); assert b == m4a.read_bytes(), 'audio bytes round-trip'
        seen.append(prompt); return 'First I sing the sound.\n\nThen we trace it in sand.'
    lib = Path(tempfile.mkdtemp())
    r = nightly.run(URL, lib, transcriber=fake)
    assert len(r['new']) == 2 and r['total'] == 2, r
    t = (lib / 'transcripts' / '2026-12-18_q002_x_t1.txt').read_text()
    assert 'Question q002 (First letters, grades PreK-K):' in t and 'How do you teach a four-year-old' in t, t
    assert 'about 2 minutes' in t and "Ms Lori's answer:\n\nFirst I sing" in t
    assert 'four-year-old' in seen[0]
    md = (lib / 'library.md').read_text(); assert '## First letters (PreK-K)' in md and '2 answers transcribed' in md
    # second run: nothing repeats
    r2 = nightly.run(URL, lib, transcriber=lambda *a: (_ for _ in ()).throw(AssertionError('should not run')))
    assert r2['new'] == [] and r2['total'] == 2
    # failures: retried up to 3 times then left alone
    post({'action': 'upload', 'qid': 'q005', 'day': '2026-12-19', 'topic': 'y', 'take': 1, 'seconds': 5, 'cid': 'c9', 'mime': 'audio/mp4', 'ext': 'm4a', 'data': data})
    def boom(*a): raise ValueError('bad audio')
    for _ in range(3): nightly.run(URL, lib, transcriber=boom)
    r3 = nightly.run(URL, lib, transcriber=boom)
    assert r3['new'] == [] and list(r3['failed'].values())[0]['tries'] == 3
    # link parsing
    sid = 'AKfycbx' + 'A' * 50
    for v in ['https://thepartnercut.github.io/ms-lori/#s=%s&admin' % sid, sid, 'https://script.google.com/macros/s/%s/exec' % sid]:
        assert nightly.exec_url_from(v) == 'https://script.google.com/macros/s/%s/exec' % sid
    qs = nightly.load_questions(); assert len([k for k in qs if k.startswith('q') and '-f' not in k]) == 118 and 'consent01' in qs and qs['q002-f1']['topic'] == 'First letters' and len([k for k in qs if '-f' in k]) == 246 and qs['q101-f1']['parent'] == 'q101'
    # go-back questions are filed under the topic they are about
    post({'action': 'upload', 'qid': 'd003', 'day': '2026-12-20', 'topic': 'z', 'take': 1, 'seconds': 40, 'cid': 'c10', 'mime': 'audio/mp4', 'ext': 'm4a', 'data': data})
    nightly.run(URL, lib, transcriber=lambda *a: 'A ball, a bell and a button.')
    t = (lib / 'transcripts' / '2026-12-20_d003_z_t1.txt').read_text(); assert '(Go-back question about: How do you teach a four-year-old' in t, t
    md = (lib / 'library.md').read_text(); assert md.count('## First letters (PreK-K)') == 1 and md.index('### q002,') < md.index('### d003,') < md.index('## Shapes'), md
    # real decoding path: faster-whisper's decoder reads the iPhone-style m4a
    from faster_whisper.audio import decode_audio
    a = decode_audio(str(m4a)); assert 30000 < len(a) < 34000, len(a)
    print('all nightly tests passed')
finally:
    srv.terminate()
