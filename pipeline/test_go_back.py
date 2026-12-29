"""Offline test of go_back.py. Run: python3 pipeline/test_go_back.py"""
import json, shutil, sys, tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
import go_back, nightly, voice_clips

qs = nightly.load_questions()
digs = [i for i in qs if i.startswith('d')]
assert go_back.room(qs, [])[0] == max(0, min(4, go_back.MAX_WAITING - len(digs)))
assert go_back.room(qs, [{'qid': i, 'status': 'recorded'} for i in digs]) == (4, 0)
def refused(new, allowed=4):
    try: go_back.check(new, qs, allowed)
    except SystemExit: return True
ok = {'about': 'q002', 'text': 'Name five things that start with M in your mystery bag.'}
assert not refused([ok])
assert refused([]) and refused([ok, ok]) and refused([ok], 0) and refused([dict(ok, about='q999')]) and refused([dict(ok, about='q002-f1')])
assert refused([dict(ok, text='Why?')]) and refused([dict(ok, text='Say this <b>word</b> to me now please')]) and refused([dict(ok, text=qs['q002']['text'])])
tmp = Path(tempfile.mkdtemp()) / 'index.html'; shutil.copy(go_back.HTML, tmp)
lines = go_back.add([ok, dict(ok, text='Say "ball" the way you’d say it to a four-year-old.')], qs, 4, tmp)
nxt = max(int(i[1:]) for i in digs) + 1
assert [l['id'] for l in lines] == ['d%03d' % nxt, 'd%03d' % (nxt + 1)]
nightly.REPO = tmp.parent
new = nightly.load_questions(); assert len(new) == len(qs) + 2 and new['d%03d' % nxt]['topic'] == 'First letters'
assert voice_clips.match('5 take away 2', 'five takeaway two') == 1 and voice_clips.match('something else', 'five take away two') < .95
# review and done
lib = Path(tempfile.mkdtemp()); (lib / 'transcripts').mkdir(); (lib / 'transcripts/a.txt').write_text("Q\n\nMs Lori's answer:\n\nI use a bag.\n")
nightly.save_index(lib, {'done': {'f1': {'transcript': 'a.txt', 'qid': 'q002-f1', 'day': 'x', 'take': 1, 'topic': 'First letters', 'question': 'Bag?', 'seconds': 9}}, 'failed': {}})
r = go_back.review(lib, []); assert '1 answers to review' in r and 'I use a bag.' in r and 'about q002' in r
sys.argv = ['go_back.py', 'done', '--library', str(lib)]; go_back.main()
assert '0 answers to review' in go_back.review(lib, [])
print('all go_back tests passed')
