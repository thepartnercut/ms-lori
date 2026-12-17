/**
 * Ms Lori's Daily Questions: Google Drive backend.
 *
 * Paste this whole file into a new Google Apps Script project (script.google.com),
 * then follow SETUP.md. It runs in YOUR Google account and:
 *   - creates a Drive folder "Ms Lori Recordings" with a "Recordings" subfolder
 *   - saves each answer there as its own audio file + a small .json note beside it
 *   - keeps a small log sheet the app uses to remember her progress (no need to open it)
 * The questions themselves are built into the app.
 */

const APP_FOLDER_NAME = 'Ms Lori Recordings';
const AUDIO_FOLDER_NAME = 'Recordings';
const SHEET_NAME = 'App log (no need to open)';
const LOG_HEADERS = ['Saved at', 'Day', 'Question ID', 'Status', 'Take', 'Seconds',
  'File name', 'File link', 'Topic', 'Question', 'Client ID', 'File ID'];

/** Run this once from the editor (select "setup" and press Run). Safe to run again. */
function setup() {
  const ss = getSpreadsheet_();
  getAudioFolder_();
  Logger.log('All set. Folder: ' + getAppFolder_().getUrl());
  Logger.log('Now deploy: Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone).');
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

  // Sidecar note for the transcription step on the Mac mini.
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
