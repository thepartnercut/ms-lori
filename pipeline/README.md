# Ms Lori nightly pipeline

A scheduled Claude cloud session runs this every night. Nothing runs on anyone's computer.

1. **Collect**: reads the recording list and audio through the recording app's own Apps Script
   web app (`action=state`, `action=audio`). The address comes from Mom's link, saved in
   `/mnt/project-files/ms-lori-library/.exec_url`.
2. **Transcribe**: Whisper (`faster-whisper`, model `small.en`, CPU, int8). Model files are saved in
   `/mnt/project-files/ms-lori-library/.models`, so they download only once.
3. **Library**: `transcripts/*.txt` (one per answer), `index.json` (done/failed), `library.md`
   (all answers by topic). Drafts, the checker and the approval queue build on this.
4. **Go back**: `go_back.py` lists the new answers; the Claude run writes up to 4 go-back questions about the thin
   ones, `voice_clips.py` cuts and checks their clips, and they are published to her app (see below).

Run by hand:

    pip install -r pipeline/requirements.txt
    python3 pipeline/nightly.py            # uses the saved address
    python3 pipeline/test_nightly.py       # offline test with the mock backend
    python3 pipeline/test_go_back.py       # offline test of the go-back step

Hosts the cloud environment must allow: script.google.com, script.googleusercontent.com, and,
for the first model download only, huggingface.co and us.aws.cdn.hf.co.

## Go-back questions (every night, after transcribing)

1. `python3 pipeline/go_back.py review` prints each unreviewed answer and how many questions may be added.
   Nothing to review: stop. 0 allowed: stop without running `done`, so the answers are looked at another night.
2. Pick the answers that would hold up a product (a blank recording always counts): no exact words, no named objects, books or word lists, a part of the
   question left out, or a cut-off ending. Write one question for each gap and save them as `/tmp/new.json`,
   a list of `{"about": "q002", "text": "..."}`. If every answer is already specific, add nothing.
   - One ask per question, 30 words or fewer, in plain spoken English, starting from something she said.
   - Set a scene she can act out ("Pretend I'm four, and I just pulled a ball out of your bag. What do you say to me?")
     or ask for a countable list ("Name five things..."). Avoid "how do you teach..." and "describe...".
   - Never suggest the answer or a teaching method. The content has to be hers (TPT's AI rules).
   - This repository is public. Never put a child's, parent's or school's name, a diagnosis tied to one child, or
     anything else private in a question.
   - Don't ask for songs set to well-known tunes that are under copyright.
3. `python3 pipeline/go_back.py add /tmp/new.json` checks them and puts them in `index.html`.
4. `python3 pipeline/voice_clips.py script /tmp/go_back_lines.json` prints the text for ONE HeyGen
   `create_speech_without_player` call (1 credit): voiceId `4270665fc47f44aa989c093bb3dc2b99` (Janet), language `en`, speed 0.95,
   expressivenessBoost 0.8, mp3 44100 Hz 128000 bps, projectId `7eec074c-bc88-45e8-8f81-880ced003d67`. With fewer than 40 credits
   left, skip the call: the app then reads the question in the phone's own voice.
5. Download the audio, then `python3 pipeline/voice_clips.py split /tmp/go_back_lines.json take.mp3 audio/`.
   Delete any clip it says does not match (the phone's voice covers it). Do not make a second call.
6. Run `test_go_back.py` and `test_nightly.py`; both must pass. Commit only `index.html` and the new clips and push to `main`,
   which puts them live. The user approved this for question updates on 2026-12-29 ("Yes do it!"); any other app change
   goes through a pull request. Then check that the live page contains the new ids.
7. `python3 pipeline/go_back.py done`.

An answered question never changes its wording or clip: new wording gets a new id.
