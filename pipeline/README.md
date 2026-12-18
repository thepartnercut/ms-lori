# Ms Lori nightly pipeline

A scheduled Claude cloud session runs this every night. Nothing runs on anyone's computer.

1. **Collect**: reads the recording list and audio through the recording app's own Apps Script
   web app (`action=state`, `action=audio`). The address comes from Mom's link, saved in
   `/mnt/project-files/ms-lori-library/.exec_url`.
2. **Transcribe**: Whisper (`faster-whisper`, model `small.en`, CPU, int8). Model files are saved in
   `/mnt/project-files/ms-lori-library/.models`, so they download only once.
3. **Library**: `transcripts/*.txt` (one per answer), `index.json` (done/failed), `library.md`
   (all answers by topic). Steps 3 to 6 of the plan (tagging, drafts, checker, approval queue) build on this.

Run by hand:

    pip install -r pipeline/requirements.txt
    python3 pipeline/nightly.py            # uses the saved address
    python3 pipeline/test_nightly.py       # offline test with the mock backend

Hosts the cloud environment must allow: script.google.com, script.googleusercontent.com, and,
for the first model download only, huggingface.co and us.aws.cdn.hf.co.
