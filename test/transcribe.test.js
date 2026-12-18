// Tests the transcription part of Code.gs against in-memory Apps Script services and a strict
// fake of the Gemini REST API (request shapes as documented; error bodies copied from real responses).
// Run: node test/transcribe.test.js
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8');
const GOOD_KEY = 'AIzaGOODKEY123';
let failures = 0;
function test(name, fn) {
  try { fn(); console.log('ok   ' + name); }
  catch (e) { failures++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join('\n     ')); }
}

function makeWorld(opts = {}) {
  let nid = 1; const files = new Map(), folders = new Map(), logs = [];
  class Blob { constructor(bytes, type, name) { this.bytes = typeof bytes === 'string' ? Buffer.from(bytes) : Buffer.from(bytes); this.type = type; this.name = name }
    getContentType() { return this.type } getBytes() { return this.bytes } getDataAsString() { return this.bytes.toString('utf8') } }
  class Folder { constructor(name, parent) { this.id = 'fo' + nid++; this.name = name; this.parent = parent; folders.set(this.id, this) }
    getId() { return this.id } getUrl() { return 'https://drive/folder/' + this.id } createFolder(n) { return new Folder(n, this) }
    createFile(blob) { return new File(blob, this) } }
  class File { constructor(blob, parent) { this.id = 'fi' + nid++; this.blob = blob; this.parent = parent; files.set(this.id, this) }
    getId() { return this.id } getName() { return this.blob.name } getUrl() { return 'https://drive/file/' + this.id }
    setDescription(d) { this.desc = d } getBlob() { return this.blob }
    getParents() { const a = [this.parent]; let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] } } moveTo(f) { this.parent = f } }
  class Range { constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }) }
    getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push((this.sh.rows[this.r - 1 + i] || [])[this.c - 1 + j] ?? ''); o.push(row) } return o }
    getValue() { return this.getValues()[0][0] }
    setValues(v) { assert.strictEqual(v.length, this.nr, 'setValues rows'); v.forEach((row, i) => { assert.strictEqual(row.length, this.nc, 'setValues cols'); const R = this.sh.rows[this.r - 1 + i] ||= []; row.forEach((x, j) => R[this.c - 1 + j] = x) }); return this }
    setValue(x) { return this.setValues([[x]]) }
    setFontWeight() { return this } setNumberFormat() { return this }
    createTextFinder(t) { const self = this; return { matchEntireCell() { return this }, findNext() {
      for (let i = 0; i < self.nr; i++) if (String((self.sh.rows[self.r - 1 + i] || [])[self.c - 1]) === t) return { getRow: () => self.r + i }; return null } } } }
  class Sheet { constructor(name) { this.name = name; this.rows = [] }
    setName(n) { this.name = n; return this } getRange(a, b, c, d) { if (typeof a === 'string') return new Range(this, 1, 1, 1, 1); return new Range(this, a, b, c || 1, d || 1) }
    getLastRow() { return this.rows.length } appendRow(r) { this.rows.push(r.slice()) } setFrozenRows() {} }
  class SS { constructor() { this.id = 'ss' + nid++; this.sheets = [new Sheet('Sheet1')]; files.set(this.id, { moveTo() {} }) }
    getId() { return this.id } getSheets() { return this.sheets } getSheetByName(n) { return this.sheets.find(s => s.name === n) } }
  let theSS = null; const props = {}; const triggers = [];

  // ---- fake Gemini ----
  const g = Object.assign({
    unavailableModels: [],        // models that answer 404
    rejectMimes: [],              // mime types answered with "Unsupported MIME type"
    queue: [],                    // forced responses for generateContent: {code, body} or 'timeout'
    transcript: 'Well, the first thing I do with little ones is sing the letter sounds.',
    calls: [], uploads: new Map(), deleted: []
  }, opts.gemini || {});
  const realKeyError = { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT',
    details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID', domain: 'googleapis.com' }] } };
  function resp(code, body, headers = {}) {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return { getResponseCode: () => code, getContentText: () => text, getAllHeaders: () => headers, getHeaders: () => headers };
  }
  const SUPPORTED = ['audio/wav', 'audio/mp3', 'audio/aiff', 'audio/aac', 'audio/ogg', 'audio/flac', 'audio/mpeg', 'audio/m4a', 'audio/l16', 'audio/opus', 'audio/alaw', 'audio/mulaw', 'audio/webm', 'audio/mp4'];
  function fetch(url, o) {
    assert.strictEqual(o.muteHttpExceptions, true, 'muteHttpExceptions must be on');
    const h = o.headers || {};
    g.calls.push({ url, method: o.method, headers: h });
    assert.ok(!/[?&]key=/.test(url), 'key must not be in the URL');
    if (h['x-goog-api-key'] !== GOOD_KEY) return resp(400, realKeyError);
    let m;
    if ((m = url.match(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/([a-z0-9.\-]+):generateContent$/))) {
      assert.strictEqual(o.method, 'post'); assert.strictEqual(o.contentType, 'application/json');
      if (g.unavailableModels.includes(m[1])) return resp(404, { error: { code: 404, message: `models/${m[1]} is not found for API version v1beta, or is not supported for generateContent.`, status: 'NOT_FOUND' } });
      const body = JSON.parse(o.payload);
      const parts = body.contents[0].parts;
      assert.strictEqual(parts.length, 2); assert.ok(parts[0].text.includes('Ms Lori'), 'prompt present');
      const a = parts[1].inlineData || parts[1].fileData;
      assert.ok(a && a.mimeType, 'audio part with mimeType');
      if (parts[1].inlineData) assert.ok(g.lastAudio === undefined || Buffer.from(a.data, 'base64').equals(g.lastAudio), 'inline audio bytes intact');
      if (parts[1].fileData) assert.ok(g.uploads.has(a.fileUri), 'fileUri from an upload');
      g.lastPart = parts[1]; g.lastModel = m[1];
      if (!SUPPORTED.includes(a.mimeType) || g.rejectMimes.includes(a.mimeType)) return resp(400, { error: { code: 400, message: `Unsupported MIME type: ${a.mimeType}`, status: 'INVALID_ARGUMENT' } });
      const q = g.queue.shift();
      if (q === 'timeout') throw new Error('Timeout: ' + url);
      if (q) return resp(q.code, q.body);
      return resp(200, { candidates: [{ content: { role: 'model', parts: [{ text: g.transcript }] }, finishReason: 'STOP' }], usageMetadata: {} });
    }
    if (url === 'https://generativelanguage.googleapis.com/upload/v1beta/files') {
      assert.strictEqual(h['X-Goog-Upload-Protocol'], 'resumable'); assert.strictEqual(h['X-Goog-Upload-Command'], 'start');
      assert.ok(+h['X-Goog-Upload-Header-Content-Length'] > 0); assert.ok(h['X-Goog-Upload-Header-Content-Type']);
      g.expectLen = +h['X-Goog-Upload-Header-Content-Length'];
      return resp(200, '', { 'X-Goog-Upload-URL': 'https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=U1', 'X-Goog-Upload-Status': 'active' });
    }
    if (url.includes('upload_id=U1')) {
      assert.strictEqual(h['X-Goog-Upload-Command'], 'upload, finalize'); assert.strictEqual(h['X-Goog-Upload-Offset'], '0');
      assert.strictEqual(o.payload.length, g.expectLen, 'uploaded byte count');
      const name = 'files/f' + (g.uploads.size + 1), uri = 'https://generativelanguage.googleapis.com/v1beta/' + name;
      g.uploads.set(uri, name);
      return resp(200, { file: { name, uri, state: 'PROCESSING', mimeType: h['X-Goog-Upload-Header-Content-Type'] } });
    }
    if ((m = url.match(/\/v1beta\/(files\/f\d+)$/))) {
      if (o.method === 'delete') { g.deleted.push(m[1]); return resp(200, {}); }
      return resp(200, { name: m[1], uri: 'https://generativelanguage.googleapis.com/v1beta/' + m[1], state: 'ACTIVE' });
    }
    throw new Error('unexpected fetch ' + url);
  }

  const ctx = {
    console, Logger: { log: s => logs.push(String(s)) },
    SpreadsheetApp: { create: () => theSS = new SS(), openById: id => { if (theSS && theSS.id === id) return theSS; throw new Error('nf') } },
    DriveApp: { createFolder: n => new Folder(n, null), getFolderById: id => { const f = folders.get(id); if (!f) throw new Error('nf'); return f },
      getFileById: id => { const f = files.get(id); if (!f) throw new Error('No item with the given ID'); return f } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v) }, deleteProperty: k => { delete props[k] } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: t => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: fn => ({ timeBased: () => ({ everyMinutes: n => ({ create: () => { assert.ok([1, 5, 10, 15, 30].includes(n)); const t = { getHandlerFunction: () => fn, every: n }; triggers.push(t); return t } }) }) })
    },
    UrlFetchApp: { fetch },
    Utilities: { base64Decode: s => Buffer.from(s, 'base64'), base64Encode: b => Buffer.from(b).toString('base64'),
      newBlob: (b, t, n) => new Blob(b, t, n), formatDate: d => d.toISOString().slice(0, 10), sleep: () => {} },
    Session: { getScriptTimeZone: () => 'America/New_York' },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this } }) },
  };
  const services = Object.assign({}, ctx);
  vm.createContext(ctx);
  const src = SRC.replace("const GEMINI_API_KEY = '';", `const GEMINI_API_KEY = ${JSON.stringify(opts.key || '')};`);
  assert.ok(opts.key === undefined || src !== SRC, 'key line found');
  vm.runInContext(src + '\nthis.doGet=doGet;this.doPost=doPost;this.setup=setup;this.transcribeNow=transcribeNow;', ctx);
  let cid = 1;
  const w = {
    ctx, g, props, triggers, logs, files,
    sheet: () => theSS.getSheetByName('Log'),
    post: b => JSON.parse(w.ctx.doPost({ postData: { contents: JSON.stringify(b) } }).s),
    record(qid, bytes, extra = {}) {
      g.lastAudio = bytes;
      return w.post(Object.assign({ action: 'upload', qid, day: '2026-12-18', topic: 'Sight words', question: 'How do you teach sight words to a 5-year-old?',
        take: 1, seconds: 125, cid: 'c' + cid++, mime: 'audio/mp4', ext: 'm4a', data: Buffer.from(bytes).toString('base64') }, extra));
    },
    txtFiles: () => [...files.values()].filter(f => f.getName && f.getName().endsWith('.txt')),
    lastLog: () => logs[logs.length - 1] || '',
    reload(key) { // simulate pasting a new copy of Code.gs (same Drive/props) with a different key line
      const s2 = SRC.replace("const GEMINI_API_KEY = '';", `const GEMINI_API_KEY = ${JSON.stringify(key)};`);
      const c2 = vm.createContext(Object.assign({}, services));
      vm.runInContext(s2 + '\nthis.doGet=doGet;this.doPost=doPost;this.setup=setup;this.transcribeNow=transcribeNow;', c2);
      w.ctx = c2;
    }
  };
  return w;
}
const audio = n => Buffer.alloc(n, 7);

test('setup without a key: recordings work, transcripts off, no timer', () => {
  const w = makeWorld();
  w.ctx.setup();
  assert.ok(w.logs.some(l => l.startsWith('Recordings: all set')));
  assert.ok(/Transcripts are OFF/.test(w.lastLog()));
  assert.strictEqual(w.triggers.length, 0);
  assert.strictEqual(w.g.calls.length, 0);
});

test('setup with a key transcribes existing recordings, skips skips, installs one 5-minute timer', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { unavailableModels: ['gemini-3.5-flash-lite'] } });
  w.ctx.setup(); // creates folders before recordings exist
  w.logs.length = 0;
  const r1 = w.record('q001', audio(5000));
  assert.ok(r1.ok);
  w.post({ action: 'skip', qid: 'q002', day: '2026-12-18', cid: 'skip1' });
  w.ctx.setup();
  assert.ok(/Transcription works\. Transcribed 1 recording\./.test(w.lastLog()), w.lastLog());
  assert.ok(/first thing I do with little ones/.test(w.lastLog()));
  assert.ok(/within about 5 minutes/.test(w.lastLog()));
  assert.strictEqual(w.triggers.length, 1); assert.strictEqual(w.triggers[0].getHandlerFunction(), 'transcribeNow'); assert.strictEqual(w.triggers[0].every, 5);
  const txt = w.txtFiles(); assert.strictEqual(txt.length, 1);
  assert.strictEqual(txt[0].getName(), '2026-12-18_q001_sight-words_t1.txt');
  const body = txt[0].getBlob().getDataAsString();
  assert.ok(body.includes('Question q001 (Sight words):\nHow do you teach sight words to a 5-year-old?'));
  assert.ok(body.includes('Recorded 2026-12-18, take 1, about 2 minutes.'));
  assert.ok(body.includes("Ms Lori's answer:\n\nWell, the first thing"));
  assert.strictEqual(txt[0].parent, [...w.files.values()].find(f => f.getName && f.getName().endsWith('.m4a')).parent, 'txt sits beside the audio');
  const rows = w.sheet().rows;
  assert.deepStrictEqual(rows[0].slice(12), ['Transcript', 'Transcript notes']);
  assert.strictEqual(rows[1][12], txt[0].getUrl());
  assert.ok(/^done .* \(gemini-3\.8-flash\)$/.test(rows[1][13]), rows[1][13]);
  assert.strictEqual(rows[2][12] ?? '', '', 'skipped row untouched');
  assert.strictEqual(w.props.GEMINI_MODEL, 'gemini-3.8-flash', 'remembers the working model');
  assert.strictEqual(w.g.lastPart.inlineData.mimeType, 'audio/m4a');
  // run setup again: still one timer, nothing re-transcribed
  const n = w.g.calls.length; w.ctx.setup();
  assert.strictEqual(w.triggers.length, 1); assert.strictEqual(w.g.calls.length, n);
  assert.ok(/Transcripts are ON\. There are no recordings waiting/.test(w.lastLog()), w.lastLog());
});

test('timer: nothing new means no Gemini calls; new recording gets transcribed; remembered model used first', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { unavailableModels: ['gemini-3.5-flash-lite'] } });
  w.record('q001', audio(100)); w.ctx.setup();
  const n = w.g.calls.length;
  w.ctx.transcribeNow(); assert.strictEqual(w.g.calls.length, n); assert.strictEqual(w.lastLog(), 'Nothing new to transcribe.');
  w.record('q003', audio(200)); w.ctx.transcribeNow();
  assert.strictEqual(w.g.calls.length, n + 1, 'went straight to the remembered model');
  assert.strictEqual(w.txtFiles().length, 2);
});

test('state endpoint still works after the extra columns are added', () => {
  const w = makeWorld({ key: GOOD_KEY });
  w.record('q001', audio(100)); w.ctx.setup();
  const st = JSON.parse(w.ctx.doGet({ parameter: { action: 'state' } }).s);
  assert.ok(st.ok); assert.strictEqual(st.log.length, 1); assert.strictEqual(st.log[0].qid, 'q001'); assert.strictEqual(st.log[0].status, 'recorded');
});

test('Gemini busy (429/503) or a timeout: no tries counted, picked up on the next run', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { queue: [{ code: 429, body: { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } } }, { code: 503, body: { error: { code: 503, message: 'The model is overloaded.' } } }] } });
  w.record('q001', audio(100)); w.record('q002', audio(100));
  w.ctx.setup();
  assert.ok(/NOT working yet: Gemini is busy/.test(w.lastLog()), w.lastLog());
  assert.strictEqual(w.triggers.length, 1, 'timer still installed so it retries');
  assert.strictEqual(w.sheet().rows[1][13] ?? '', '');
  w.ctx.transcribeNow(); assert.ok(/Stopped: Gemini is busy/.test(w.lastLog()));
  w.ctx.transcribeNow(); assert.strictEqual(w.txtFiles().length, 2, w.lastLog());
  assert.strictEqual(w.props.TRANSCRIBE_RUNNING, undefined, 'run flag cleared');
});

test('a recording Gemini keeps rejecting is marked failed after 4 tries and never retried again', () => {
  const bad = { code: 400, body: { error: { code: 400, message: 'Request contains an invalid argument.', status: 'INVALID_ARGUMENT' } } };
  const w = makeWorld({ key: GOOD_KEY, gemini: { queue: [bad, bad, bad, bad] } });
  w.record('q001', audio(100));
  w.ctx.setup(); assert.ok(/1 tries, last problem/.test(w.sheet().rows[1][13]));
  w.ctx.transcribeNow(); w.ctx.transcribeNow(); w.ctx.transcribeNow();
  assert.ok(/^failed: /.test(w.sheet().rows[1][12])); assert.strictEqual(w.sheet().rows[1][13], '4 tries');
  assert.ok(/Could not transcribe: 2026-12-18_q001/.test(w.lastLog()));
  const n = w.g.calls.length; w.ctx.transcribeNow(); assert.strictEqual(w.g.calls.length, n);
  // the next recording still works
  w.record('q002', audio(100)); w.ctx.transcribeNow(); assert.strictEqual(w.txtFiles().length, 1);
});

test('wrong key: clear message, no tries burned', () => {
  const w = makeWorld({ key: 'AIzaWRONG' });
  w.record('q001', audio(100)); w.ctx.setup();
  assert.ok(/NOT working yet: Gemini did not accept the key \(API key not valid/.test(w.lastLog()), w.lastLog());
  assert.strictEqual(w.sheet().rows[1][13] ?? '', '');
  // fix the key by pasting a new copy and running setup
  w.reload(GOOD_KEY); w.ctx.setup();
  assert.ok(/Transcription works/.test(w.lastLog()), w.lastLog());
});

test('pasting a fresh copy of Code.gs with an empty key line keeps the saved key', () => {
  const w = makeWorld({ key: GOOD_KEY });
  w.ctx.setup(); w.reload(''); w.record('q001', audio(100)); w.ctx.setup();
  assert.ok(/Transcription works/.test(w.lastLog()), w.lastLog());
  assert.strictEqual(w.triggers.length, 1);
});

test('no model available: says so plainly', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { unavailableModels: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-2.5-flash'] } });
  w.record('q001', audio(100)); w.ctx.setup();
  assert.ok(/None of the Gemini models are available/.test(w.lastLog()), w.lastLog());
});

test('free-tier "limit: 0" on a model moves on to the next model', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { queue: [{ code: 429, body: { error: { code: 429, message: 'You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, limit: 0, model: gemini-3.5-flash-lite' } } }] } });
  w.record('q001', audio(100)); w.ctx.setup();
  assert.ok(/Transcription works/.test(w.lastLog()), w.lastLog());
  assert.strictEqual(w.props.GEMINI_MODEL, 'gemini-3.8-flash');
});

test('audio type rejected: retries the same recording as audio/mp4', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { rejectMimes: ['audio/m4a'] } });
  w.record('q001', audio(100)); w.ctx.setup();
  assert.ok(/Transcription works/.test(w.lastLog()), w.lastLog());
  assert.strictEqual(w.g.lastPart.inlineData.mimeType, 'audio/mp4');
});

test('long recording (over 13 MB) goes through the upload service and the upload is deleted after', () => {
  const w = makeWorld({ key: GOOD_KEY });
  w.record('q001', audio(14 * 1024 * 1024), { seconds: 1700 }); w.ctx.setup();
  assert.ok(/Transcription works/.test(w.lastLog()), w.lastLog());
  assert.ok(w.g.lastPart.fileData, 'used fileData'); assert.strictEqual(w.g.lastPart.fileData.mimeType, 'audio/m4a');
  assert.deepStrictEqual(w.g.deleted, ['files/f1']);
  assert.ok(w.txtFiles()[0].getBlob().getDataAsString().includes('about 28 minutes'));
});

test('silence: transcript file says no speech was heard', () => {
  const w = makeWorld({ key: GOOD_KEY, gemini: { transcript: '[no speech]' } });
  w.record('q001', audio(100)); w.ctx.setup();
  assert.ok(w.txtFiles()[0].getBlob().getDataAsString().includes('(No speech was heard in this recording.)'));
});

test('a run already in progress is not doubled; a stale flag (over 6 minutes) is ignored', () => {
  const w = makeWorld({ key: GOOD_KEY });
  w.ctx.setup(); w.record('q001', audio(100));
  w.props.TRANSCRIBE_RUNNING = String(Date.now() - 60000);
  w.ctx.transcribeNow(); assert.ok(/still going/.test(w.lastLog())); assert.strictEqual(w.txtFiles().length, 0);
  w.props.TRANSCRIBE_RUNNING = String(Date.now() - 7 * 60000);
  w.ctx.transcribeNow(); assert.strictEqual(w.txtFiles().length, 1);
});

test('webm recordings (from a computer) are sent as audio/webm', () => {
  const w = makeWorld({ key: GOOD_KEY });
  w.record('q001', audio(100), { mime: 'audio/webm', ext: 'webm' }); w.ctx.setup();
  assert.strictEqual(w.g.lastPart.inlineData.mimeType, 'audio/webm');
});

console.log(failures ? `\n${failures} test(s) failed` : '\nall transcription tests passed');
process.exit(failures ? 1 : 0);
