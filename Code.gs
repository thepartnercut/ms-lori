/**
 * Ms Lori's Daily Questions: Google Drive backend.
 *
 * Paste this whole file into the Google Apps Script project (script.google.com),
 * then follow SETUP.md. It runs in YOUR Google account and:
 *   - creates a Drive folder "Ms Lori Recordings" with a "Recordings" subfolder
 *   - saves each answer there as its own audio file + a small .json note beside it
 *   - keeps a small log sheet the app uses to remember her progress (no need to open it)
 *   - turns each answer into a text transcript (.txt) beside the audio, using Google's
 *     Gemini AI, once you paste a Gemini key below and run "setup"
 * The questions themselves are built into the app.
 */

// ===================================================================================
// PASTE YOUR GEMINI KEY BETWEEN THE TWO QUOTES ON THE NEXT LINE, then run "setup".
const GEMINI_API_KEY = '';
// ===================================================================================

const APP_FOLDER_NAME = 'Ms Lori Recordings';
const AUDIO_FOLDER_NAME = 'Recordings';
const SHEET_NAME = 'App log (no need to open)';
const LOG_HEADERS = ['Saved at', 'Day', 'Question ID', 'Status', 'Take', 'Seconds',
  'File name', 'File link', 'Topic', 'Question', 'Client ID', 'File ID'];

/**
 * Run this from the editor (pick "setup" next to the Run button and press Run).
 * Safe to run again, any number of times.
 */
function setup() {
  getSpreadsheet_();
  getAudioFolder_();
  Logger.log('Recordings: all set. Folder: ' + getAppFolder_().getUrl());

  const key = saveGeminiKey_();
  if (!key) {
    removeTranscribeTrigger_();
    Logger.log('Transcripts are OFF: no Gemini key yet. Paste it between the quotes near the top ' +
      '(the line that starts with const GEMINI_API_KEY), click Save, then Run setup again.');
    return;
  }
  installTranscribeTrigger_();
  PropertiesService.getScriptProperties().deleteProperty('TRANSCRIBE_RUNNING');
  const r = transcribeRecordings_(true);
  Logger.log(r.message);
}

// ---------- web endpoints ----------

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'state') return json_(getState_());
    if (p.action === 'audio') return json_(getAudio_(p.id));
    return json_({ ok: true, app: 'ms-lori', hint: 'The app talks to this address. Nothing to see here.' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'bad request' });
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (body.action === 'upload') return json_(saveRecording_(body));
    if (body.action === 'skip') return json_(saveSkip_(body));
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// ---------- actions ----------

function getState_() {
  const ss = getSpreadsheet_();
  const lSheet = ss.getSheetByName('Log');
  const lRows = lSheet.getLastRow() > 1
    ? lSheet.getRange(2, 1, lSheet.getLastRow() - 1, LOG_HEADERS.length).getValues() : [];
  const log = lRows.map(r => ({
    at: r[0] instanceof Date ? r[0].toISOString() : String(r[0]),
    day: r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[1]),
    qid: String(r[2]),
    status: String(r[3]),
    take: Number(r[4]) || 1,
    seconds: Number(r[5]) || 0,
    file: String(r[6]),
    url: String(r[7]),
    cid: String(r[10]),
    fileId: String(r[11])
  }));

  return { ok: true, log: log, folderUrl: getAppFolder_().getUrl() };
}

function saveRecording_(b) {
  if (!b.qid || !b.data || !b.day) throw new Error('missing fields');
  const ss = getSpreadsheet_();
  const existing = findByClientId_(ss, b.cid);
  if (existing) return { ok: true, duplicate: true, url: existing.url };

  const ext = /^[a-z0-9]{2,5}$/.test(b.ext || '') ? b.ext : 'm4a';
  const take = Math.max(1, Number(b.take) || 1);
  const base = [clean_(b.day), clean_(b.qid), slug_(b.topic || 'answer'), 't' + take].join('_');
  const bytes = Utilities.base64Decode(b.data);
  const folder = getAudioFolder_();
  const file = folder.createFile(Utilities.newBlob(bytes, b.mime || 'audio/mp4', base + '.' + ext));
  file.setDescription(String(b.question || '').slice(0, 900));

  // Sidecar note with the full question, for the later drafting steps.
  const note = {
    audio_file: base + '.' + ext,
    question_id: b.qid,
    topic: b.topic || '',
    grades: b.grades || '',
    question: b.question || '',
    day: b.day,
    take: take,
    seconds: Number(b.seconds) || 0,
    recorded_at: b.recordedAt || new Date().toISOString()
  };
  folder.createFile(Utilities.newBlob(JSON.stringify(note, null, 2), 'application/json', base + '.json'));

  ss.getSheetByName('Log').appendRow([
    new Date(), b.day, b.qid, 'recorded', take, Number(b.seconds) || 0,
    file.getName(), file.getUrl(), b.topic || '', b.question || '', b.cid || '', file.getId()
  ]);
  return { ok: true, url: file.getUrl(), name: file.getName() };
}

function saveSkip_(b) {
  if (!b.qid || !b.day) throw new Error('missing fields');
  const ss = getSpreadsheet_();
  if (findByClientId_(ss, b.cid)) return { ok: true, duplicate: true };
  ss.getSheetByName('Log').appendRow([
    new Date(), b.day, b.qid, 'skipped', '', '', '', '', b.topic || '', b.question || '', b.cid || '', ''
  ]);
  return { ok: true };
}

/** Admin playback: returns the audio as base64 (only files inside the Recordings folder). */
function getAudio_(id) {
  if (!id) throw new Error('missing id');
  const file = DriveApp.getFileById(id);
  const folderId = getAudioFolder_().getId();
  const parents = file.getParents();
  let inside = false;
  while (parents.hasNext()) if (parents.next().getId() === folderId) inside = true;
  if (!inside) throw new Error('not a recording');
  const blob = file.getBlob();
  return { ok: true, mime: blob.getContentType(), data: Utilities.base64Encode(blob.getBytes()) };
}

// ---------- helpers ----------

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean_(s) { return String(s).replace(/[^0-9A-Za-z-]/g, '').slice(0, 20); }
function slug_(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'answer';
}

function findByClientId_(ss, cid) {
  if (!cid) return null;
  const sh = ss.getSheetByName('Log');
  if (sh.getLastRow() < 2) return null;
  const found = sh.getRange(2, 11, sh.getLastRow() - 1, 1).createTextFinder(String(cid)).matchEntireCell(true).findNext();
  if (!found) return null;
  return { url: sh.getRange(found.getRow(), 8).getValue() };
}

function getAppFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('APP_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = DriveApp.createFolder(APP_FOLDER_NAME);
  props.setProperty('APP_FOLDER_ID', f.getId());
  return f;
}

function getAudioFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('AUDIO_FOLDER_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  const f = getAppFolder_().createFolder(AUDIO_FOLDER_NAME);
  props.setProperty('AUDIO_FOLDER_ID', f.getId());
  return f;
}

function getSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }

  const ss = SpreadsheetApp.create(SHEET_NAME);
  DriveApp.getFileById(ss.getId()).moveTo(getAppFolder_());

  const l = ss.getSheets()[0].setName('Log');
  l.getRange(1, 1, 1, LOG_HEADERS.length).setValues([LOG_HEADERS]).setFontWeight('bold');
  l.setFrozenRows(1);
  l.getRange('B:B').setNumberFormat('@'); // keep days as plain text like 2026-12-17

  props.setProperty('SHEET_ID', ss.getId());
  return ss;
}

// ---------- transcripts (Gemini) ----------
// Every 5 minutes a timer (installed by setup) looks for recordings that have no transcript yet,
// sends each one to Gemini, and saves the text as a .txt file with the same name beside the audio.
// Progress is kept in two extra columns of the log sheet, so nothing is ever transcribed twice.

const GEMINI_BASE = 'https://generativelanguage.googleapis.com';
// Tried in order until one works for this key; the one that works is remembered.
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'];
const TRANSCRIPT_COL = 13;       // M: link to the transcript, or "failed: ..."
const TRANSCRIPT_NOTE_COL = 14;  // N: tries so far / last problem
const MAX_TRIES = 4;
const INLINE_LIMIT = 13 * 1024 * 1024; // bigger recordings (about 27+ minutes) go through Gemini's upload service
const RUN_BUDGET_MS = 4 * 60 * 1000;   // Apps Script stops a run at 6 minutes; stay well under

/** The timer runs this. You can also run it by hand to transcribe right away. */
function transcribeNow() {
  const r = transcribeRecordings_(false);
  Logger.log(r.message);
}

function transcribeRecordings_(fromSetup) {
  const started = Date.now();
  const props = PropertiesService.getScriptProperties();
  const key = props.getProperty('GEMINI_API_KEY');
  if (!key) return { done: 0, message: 'No Gemini key saved yet. Paste it near the top and run setup.' };

  // Don't let two timer runs work at once. (Not LockService: the app's uploads use the script
  // lock, and a long transcription must never make an upload wait.)
  const running = Number(props.getProperty('TRANSCRIBE_RUNNING') || 0);
  if (running && Date.now() - running < 6 * 60 * 1000) return { done: 0, message: 'Another transcription run is still going.' };
  props.setProperty('TRANSCRIBE_RUNNING', String(Date.now()));

  const done = [], failed = [];
  let waiting = 0, stopNote = '';
  try {
    const sh = getSpreadsheet_().getSheetByName('Log');
    if (sh.getRange(1, TRANSCRIPT_COL).getValue() !== 'Transcript') {
      sh.getRange(1, TRANSCRIPT_COL, 1, 2).setValues([['Transcript', 'Transcript notes']]).setFontWeight('bold');
    }
    const last = sh.getLastRow();
    const rows = last > 1 ? sh.getRange(2, 1, last - 1, TRANSCRIPT_NOTE_COL).getValues() : [];
    const todo = [];
    rows.forEach((r, i) => {
      if (String(r[3]) !== 'recorded' || !r[11] || String(r[TRANSCRIPT_COL - 1])) return;
      todo.push({ row: i + 2, r: r });
    });
    waiting = todo.length;

    for (const t of todo) {
      if (Date.now() - started > RUN_BUDGET_MS) { stopNote = 'Ran out of time for this run; the rest will be done in the next one.'; break; }
      const r = t.r;
      try {
        const res = transcribeOne_(key, {
          fileId: String(r[11]), qid: String(r[2]), topic: String(r[8]), question: String(r[9]),
          day: r[1] instanceof Date ? Utilities.formatDate(r[1], Session.getScriptTimeZone(), 'yyyy-MM-dd') : String(r[1]),
          take: Number(r[4]) || 1, seconds: Number(r[5]) || 0
        });
        sh.getRange(t.row, TRANSCRIPT_COL, 1, 2).setValues([[res.url, 'done ' + new Date().toISOString().slice(0, 16) + ' (' + res.model + ')']]);
        done.push({ name: String(r[6]), text: res.text });
        waiting--;
      } catch (err) {
        const msg = String(err && err.message || err);
        if (err && err.fatal) { stopNote = msg; break; }           // bad key etc: nothing else will work either
        if (err && err.later) { stopNote = msg; break; }           // Gemini busy or daily limit: try next run
        const tries = (parseInt(String(r[TRANSCRIPT_NOTE_COL - 1]), 10) || 0) + 1;
        if (tries >= MAX_TRIES) {
          sh.getRange(t.row, TRANSCRIPT_COL, 1, 2).setValues([['failed: ' + msg.slice(0, 200), tries + ' tries']]);
          failed.push(String(r[6]) + ': ' + msg);
          waiting--;
        } else {
          sh.getRange(t.row, TRANSCRIPT_NOTE_COL).setValue(tries + ' tries, last problem: ' + msg.slice(0, 200));
        }
      }
    }
  } finally {
    props.deleteProperty('TRANSCRIBE_RUNNING');
  }

  const lines = [];
  if (done.length) {
    lines.push('Transcription works. Transcribed ' + done.length + ' recording' + (done.length > 1 ? 's' : '') + '.');
    lines.push('The first one, ' + done[0].name + ', starts: "' + done[0].text.slice(0, 160).replace(/\s+/g, ' ') + (done[0].text.length > 160 ? '..."' : '"'));
  } else if (!stopNote && !failed.length && waiting === 0) {
    lines.push(fromSetup ? 'Transcripts are ON. There are no recordings waiting right now.' : 'Nothing new to transcribe.');
  }
  if (failed.length) lines.push('Could not transcribe: ' + failed.join(' | '));
  if (stopNote) lines.push((fromSetup && !done.length ? 'Transcripts are NOT working yet: ' : 'Stopped: ') + stopNote);
  if (waiting > 0 && !(stopNote && !done.length && fromSetup)) lines.push(waiting + ' recording(s) still waiting; the timer will keep going every 5 minutes.');
  if (fromSetup && (done.length || (!stopNote && !failed.length))) {
    lines.push('From now on, each new answer gets its .txt transcript within about 5 minutes. You can close this page.');
  }
  return { done: done.length, failed: failed.length, message: lines.join('\n') };
}

/** Transcribes one recording and saves the .txt next to it. Returns { url, text, model }. */
function transcribeOne_(key, rec) {
  const file = DriveApp.getFileById(rec.fileId);
  const blob = file.getBlob();
  const bytes = blob.getBytes();
  const name = file.getName();
  const base = name.replace(/\.[^.]+$/, '');
  const ext = (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();

  const prompt = [
    'This is a recording of Ms Lori, a teacher with about 50 years of experience in early childhood and',
    'elementary education (pre-K to grade 6), answering this interview question:',
    '"' + rec.question + '"',
    '',
    'Write out everything she says, in her own words. Leave out filler sounds (um, uh) and words she repeats',
    'by accident, but do not shorten, summarize, reword or correct anything else. Start a new paragraph when',
    'she moves on to a new idea. Reply with the transcript only: no title, no notes, no speaker labels.',
    'If nobody speaks in the recording, reply with exactly: [no speech]'
  ].join('\n');

  let text = null, model = null, upload = null;
  try {
    const mimes = mimeCandidates_(ext, blob.getContentType());
    if (bytes.length > INLINE_LIMIT) upload = geminiUpload_(key, bytes, mimes[0], base);
    let lastErr = null;
    for (const mime of mimes) {
      const audioPart = upload
        ? { fileData: { mimeType: mime, fileUri: upload.uri } }
        : { inlineData: { mimeType: mime, data: Utilities.base64Encode(bytes) } };
      try {
        const r = geminiGenerate_(key, { contents: [{ role: 'user', parts: [{ text: prompt }, audioPart] }] });
        text = r.text; model = r.model; break;
      } catch (err) {
        lastErr = err;
        if (!(err && err.badAudioType)) throw err; // only retry when Gemini rejects the audio type
      }
    }
    if (text === null) throw lastErr;
  } finally {
    if (upload) geminiDeleteFile_(key, upload.name);
  }

  text = text.trim();
  const noSpeech = !text || /^\[?no speech\]?\.?$/i.test(text);
  const mins = rec.seconds ? Math.max(1, Math.round(rec.seconds / 60)) : 0;
  const content = [
    'Question ' + rec.qid + (rec.topic ? ' (' + rec.topic + ')' : '') + ':',
    rec.question,
    '',
    'Recorded ' + rec.day + ', take ' + rec.take + (mins ? ', about ' + mins + ' minute' + (mins > 1 ? 's' : '') : '') + '.',
    'Audio file: ' + name,
    '',
    "Ms Lori's answer:",
    '',
    noSpeech ? '(No speech was heard in this recording.)' : text,
    ''
  ].join('\n');

  const folder = getAudioFolder_();
  const txt = folder.createFile(Utilities.newBlob(content, 'text/plain', base + '.txt'));
  return { url: txt.getUrl(), text: noSpeech ? '(no speech)' : text, model: model };
}

function mimeCandidates_(ext, contentType) {
  if (ext === 'm4a' || ext === 'mp4' || ext === 'aac' || /mp4|m4a|aac/.test(contentType || '')) return ['audio/m4a', 'audio/mp4', 'audio/aac'];
  if (ext === 'webm') return ['audio/webm'];
  if (ext === 'ogg') return ['audio/ogg'];
  if (ext === 'wav') return ['audio/wav'];
  if (ext === 'mp3') return ['audio/mp3'];
  return [contentType || 'audio/m4a'];
}

/** Calls generateContent, trying models until one is available for this key. */
function geminiGenerate_(key, body) {
  const props = PropertiesService.getScriptProperties();
  const saved = props.getProperty('GEMINI_MODEL');
  const models = saved ? [saved].concat(GEMINI_MODELS.filter(m => m !== saved)) : GEMINI_MODELS.slice();
  const unavailable = [];
  for (const model of models) {
    const res = geminiFetch_(key, GEMINI_BASE + '/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body)
    });
    if (res.code === 200) {
      const j = res.json || {};
      const c = (j.candidates || [])[0];
      if (!c) {
        const why = j.promptFeedback && j.promptFeedback.blockReason;
        throw new Error('Gemini returned no transcript' + (why ? ' (blocked: ' + why + ')' : ''));
      }
      const parts = (c.content && c.content.parts) || [];
      let text = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
      if (!text.trim() && c.finishReason && c.finishReason !== 'STOP') {
        throw new Error('Gemini stopped early (' + c.finishReason + ')');
      }
      if (c.finishReason === 'MAX_TOKENS') text += '\n\n(The transcript may be cut off here: the answer was very long.)';
      if (saved !== model) props.setProperty('GEMINI_MODEL', model);
      return { text: text, model: model };
    }
    const err = classifyGeminiError_(res);
    if (err.modelUnavailable) { unavailable.push(model + ' (' + res.code + ')'); continue; }
    throw err;
  }
  const e = new Error('None of the Gemini models are available to this key: ' + unavailable.join(', ') +
    '. Tell Claude this message.');
  e.fatal = true;
  throw e;
}

function geminiFetch_(key, url, opts) {
  opts = Object.assign({ muteHttpExceptions: true }, opts);
  opts.headers = Object.assign({ 'x-goog-api-key': key }, opts.headers || {});
  let resp;
  try {
    resp = UrlFetchApp.fetch(url, opts);
  } catch (err) {
    // Network trouble or Apps Script's ~60 second limit on one request.
    throw new Error('Could not reach Gemini (' + String(err && err.message || err).slice(0, 120) + ')');
  }
  const text = resp.getContentText();
  let json = null;
  try { json = JSON.parse(text); } catch (e) {}
  const headers = {};
  const h = resp.getAllHeaders ? resp.getAllHeaders() : resp.getHeaders();
  Object.keys(h || {}).forEach(k => headers[k.toLowerCase()] = h[k]);
  return { code: resp.getResponseCode(), json: json, text: text, headers: headers };
}

function classifyGeminiError_(res) {
  const e = (res.json && res.json.error) || {};
  const msg = String(e.message || res.text || '').slice(0, 300);
  const reasons = (e.details || []).map(d => d.reason).filter(Boolean).join(' ');
  const err = new Error('Gemini said ' + res.code + ': ' + msg);
  if (/API_KEY_INVALID|API_KEY_EXPIRED/.test(reasons) || /api key/i.test(msg) && (res.code === 400 || res.code === 401 || res.code === 403)) {
    err.message = 'Gemini did not accept the key (' + msg + '). Copy the key again from aistudio.google.com/apikey, ' +
      'paste it between the quotes near the top, click Save, and run setup again.';
    err.fatal = true;
  } else if (/SERVICE_DISABLED|ACCESS_TOKEN_SCOPE|CONSUMER_SUSPENDED/.test(reasons)) {
    err.fatal = true;
  } else if (res.code === 404 || (res.code === 429 && /limit: ?0\b/.test(msg)) ||
      (res.code === 400 && /model|not supported for generateContent/i.test(msg) && !/mime|audio/i.test(msg)) ||
      (res.code === 403 && /model/i.test(msg))) {
    err.modelUnavailable = true;
  } else if (res.code === 400 && /mime|unsupported.*(audio|file|type)|audio.*(format|type)/i.test(msg)) {
    err.badAudioType = true;
  } else if (res.code === 429 || res.code >= 500) {
    err.message = 'Gemini is busy or today\'s free limit is used up (' + res.code + '). It will try again on its own.';
    err.later = true;
  }
  return err;
}

/** Gemini's upload service, for recordings too big to send directly. Returns { uri, name }. */
function geminiUpload_(key, bytes, mime, displayName) {
  const start = geminiFetch_(key, GEMINI_BASE + '/upload/v1beta/files', {
    method: 'post', contentType: 'application/json',
    headers: {
      'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(bytes.length), 'X-Goog-Upload-Header-Content-Type': mime
    },
    payload: JSON.stringify({ file: { display_name: displayName } })
  });
  const url = start.headers['x-goog-upload-url'];
  if (start.code !== 200 || !url) throw classifyGeminiError_(start);
  const up = geminiFetch_(key, url, {
    method: 'post', contentType: mime,
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' },
    payload: bytes
  });
  if (up.code !== 200 || !up.json || !up.json.file) throw classifyGeminiError_(up);
  let f = up.json.file;
  for (let i = 0; i < 20 && f.state === 'PROCESSING'; i++) {
    Utilities.sleep(3000);
    const g = geminiFetch_(key, GEMINI_BASE + '/v1beta/' + f.name, { method: 'get' });
    if (g.code !== 200 || !g.json) throw classifyGeminiError_(g);
    f = g.json.file || g.json;
  }
  if (f.state && f.state !== 'ACTIVE') throw new Error('Gemini could not process the upload (state ' + f.state + ')');
  return { uri: f.uri, name: f.name };
}

function geminiDeleteFile_(key, name) {
  try { geminiFetch_(key, GEMINI_BASE + '/v1beta/' + name, { method: 'delete' }); } catch (e) {} // Gemini also deletes it after 2 days
}

function saveGeminiKey_() {
  const props = PropertiesService.getScriptProperties();
  const pasted = String(GEMINI_API_KEY || '').trim();
  if (pasted) {
    if (pasted !== props.getProperty('GEMINI_API_KEY')) props.deleteProperty('GEMINI_MODEL');
    props.setProperty('GEMINI_API_KEY', pasted);
  }
  return props.getProperty('GEMINI_API_KEY');
}

function installTranscribeTrigger_() {
  const has = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'transcribeNow');
  if (!has) ScriptApp.newTrigger('transcribeNow').timeBased().everyMinutes(5).create();
}

function removeTranscribeTrigger_() {
  ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'transcribeNow') ScriptApp.deleteTrigger(t); });
}
