#!/usr/bin/env python3
"""Cut one long HeyGen recording into the app's voice clips and check every clip word for word.

HeyGen charges 1 credit per call, however many lines the call holds (measured 2026-12-28: a 3-minute call
with 35 lines cost 1 credit). So all new lines go in ONE create_speech call, separated by "[pause] [pause]".

  python3 pipeline/voice_clips.py script lines.json              prints the text for that one call
  python3 pipeline/voice_clips.py split lines.json take.mp3 audio/   writes audio/<id>.mp3 for each line

lines.json is a list of {"id": "d013", "text": "..."} in spoken order. Voice settings are in README.md.
Exits with an error, and names the clips, if any clip does not say its line.
"""
import difflib, json, os, re, subprocess, sys
from pathlib import Path

LIBRARY_MODELS = '/mnt/project-files/ms-lori-library/.models'
SEP = ' [pause] [pause]\n'
NUM = 'zero one two three four five six seven eight nine ten'.split()
SAME = {'okay': 'ok', 'mum': 'mom', 'colour': 'color', 'favourite': 'favorite', 'gray': 'grey', 'centre': 'center'}


def norm(s):
    s = s.lower().replace('’', "'").replace('-', ' ')
    out = []
    for w in re.sub(r"[^a-z0-9 ]", '', s).split():
        if w.isdigit():
            out += [NUM[int(w)]] if int(w) <= 10 else [w]
        else:
            out.append(SAME.get(w, w))
    return out


def match(heard, text):
    """Compared as letters, so 'takeaway' equals 'take away'."""
    return difflib.SequenceMatcher(None, ''.join(norm(heard)), ''.join(norm(text)), autojunk=False).ratio()


def edges_ok(heard, text):
    """The first and last words must be there: a bad cut loses exactly those."""
    h, t = ''.join(norm(heard)), ''.join(norm(text))
    return h[:4] == t[:4] and h[-4:] == t[-4:]


def quiet_spans(src, floor_db=-45, hop=0.01):
    """(start, end) of every stretch of silence, in seconds."""
    import numpy as np
    from faster_whisper.audio import decode_audio
    a = decode_audio(src); n = int(16000 * hop)
    rms = np.sqrt(np.mean(a[:len(a) // n * n].reshape(-1, n) ** 2, axis=1))
    q = np.concatenate([[False], rms < 10 ** (floor_db / 20), [False]]).astype(int)
    d = np.diff(q)
    return [(s * hop, e * hop) for s, e in zip(np.where(d == 1)[0], np.where(d == -1)[0])]


def cut_points(prev, nxt, quiet):
    """Places to cut between two lines, best first. Always inside a silence. Whisper's word times can be off, so the
    silences just around the gap are kept as second choices."""
    mid = lambda w: (w.start + w.end) / 2
    gap = (prev.end + nxt.start) / 2
    real = [(s, e) for s, e in quiet if e - s >= 0.12 and e > prev.start - 1.5 and s < nxt.end + 1.5]
    inside = sorted((x for x in real if x[1] > mid(prev) and x[0] < mid(nxt)), key=lambda x: x[0] - x[1])
    others = sorted((x for x in real if x not in inside), key=lambda x: abs((x[0] + x[1]) / 2 - gap))
    return [(s + e) / 2 for s, e in inside + others][:5] or [gap]


def load_model():
    if any(Path(LIBRARY_MODELS).glob('models--*/snapshots/*/model.bin')):
        os.environ['HF_HUB_OFFLINE'] = '1'
    from faster_whisper import WhisperModel
    return WhisperModel('small.en', device='cpu', compute_type='int8', download_root=LIBRARY_MODELS, cpu_threads=int(os.environ.get('CLIP_THREADS', 0)) or os.cpu_count() or 4)


def split(model, lines, src, outdir, log=print):
    import numpy as np
    from faster_whisper.audio import decode_audio
    texts = [l['text'] for l in lines]
    dur = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]))
    segs, _ = model.transcribe(src, language='en', word_timestamps=True, condition_on_previous_text=False)
    words = [w for s in segs for w in s.words]
    heard = [(t, i) for i, w in enumerate(words) for t in norm(w.word)]
    exp, starts = [], []
    for t in texts:
        starts.append(len(exp)); exp += norm(t)
    starts.append(len(exp))
    where = {}
    for a, b, n in difflib.SequenceMatcher(None, [h[0] for h in heard], exp, autojunk=False).get_matching_blocks():
        for k in range(n):
            where[b + k] = heard[a + k][1]
    quiet, options = quiet_spans(src), [[0.0]]
    for k in range(1, len(texts)):
        nxt = next(where[j] for j in range(starts[k], len(exp)) if j in where)
        prv = max(where[j] for j in range(starts[k - 1], starts[k]) if j in where)
        options.append(cut_points(words[prv], words[nxt], quiet))
    trim = 'silenceremove=start_periods=1:start_threshold=-45dB'

    def cut(a, b, dst):
        # atrim has to come first in the chain: -ss/-to would act after silenceremove, which shifts every cut
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', src, '-af',
                        'atrim=%.3f:%.3f,asetpts=PTS-STARTPTS,%s,areverse,%s,areverse,apad=pad_dur=0.3' % (a, b, trim, trim), '-c:a', 'libmp3lame', '-b:a', '96k', dst], check=True)
        audio = np.concatenate([np.zeros(8000, dtype=np.float32), decode_audio(dst)])  # Whisper can miss a word at time 0
        return ' '.join(s.text.strip() for s in model.transcribe(audio, language='en')[0])

    bad, a = [], 0.0
    for k, line in enumerate(lines):
        dst, best = str(Path(outdir) / (line['id'] + '.mp3')), None
        for b in (options[k + 1] if k + 1 < len(lines) else [dur]):
            if b <= a:
                continue
            got = cut(a, b, dst)
            score = (edges_ok(got, line['text']), match(got, line['text']))
            if best is None or score > best[0]:
                best = (score, b, got)
            if score[0] and score[1] >= 0.95:
                break
        (edges, r), b, got = best
        if b != dur and not (edges and r >= 0.95):
            cut(a, b, dst)
        ok = edges and r >= 0.95
        log('%s %.1fs match=%.2f%s' % (line['id'], b - a, r, '' if ok else '  <-- heard: %s | wanted: %s' % (got, line['text'])))
        if not ok:
            bad.append(line['id'])
        a = b
    return bad


def main():
    cmd, lines = sys.argv[1], json.loads(Path(sys.argv[2]).read_text())
    if cmd == 'script':
        print(SEP.join(l['text'] for l in lines)); return
    bad = split(load_model(), lines, sys.argv[3], sys.argv[4])
    print('ALL CLIPS MATCH' if not bad else 'CHECK THESE: ' + ' '.join(bad))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
