// Minimal in-memory emulation of the Apps Script services Code.gs uses, plus a static server.
const fs = require('fs'), path = require('path'), http = require('http'), vm = require('vm');
const APPDIR = process.argv[2], PORT = +process.argv[3] || 8787;
const OUT = '/tmp/mockdrive'; fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT);

let nid = 1; const files = new Map(), folders = new Map();
class Folder { constructor(name, parent) { this.id = 'fo' + nid++; this.name = name; this.parent = parent; folders.set(this.id, this); }
  getId() { return this.id } getUrl() { return 'https://drive.example/folder/' + this.id }
  createFolder(n) { return new Folder(n, this) }
  createFile(blob) { const f = new File(blob, this); return f } }
class File { constructor(blob, parent) { this.id = 'fi' + nid++; this.blob = blob; this.parent = parent; files.set(this.id, this);
    fs.writeFileSync(path.join(OUT, blob.name), Buffer.from(blob.bytes)); }
  getId() { return this.id } getName() { return this.blob.name } getUrl() { return 'https://drive.example/file/' + this.id }
  setDescription(d) { this.desc = d } getBlob() { return this.blob }
  getParents() { const a = [this.parent]; let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] } }
  moveTo(f) { this.parent = f } }
class Blob { constructor(bytes, type, name) { this.bytes = typeof bytes === 'string' ? Buffer.from(bytes) : bytes; this.type = type; this.name = name }
  getContentType() { return this.type } getBytes() { return this.bytes } }

class Range { constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }) }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) row.push((this.sh.rows[this.r - 1 + i] || [])[this.c - 1 + j] ?? ''); o.push(row) } return o }
  getValue() { return this.getValues()[0][0] }
  setValues(v) { v.forEach((row, i) => { const R = this.sh.rows[this.r - 1 + i] ||= []; row.forEach((x, j) => R[this.c - 1 + j] = x) }); return this }
  setFontWeight() { return this } setWrap() { return this } setVerticalAlignment() { return this } setNumberFormat() { return this }
  createTextFinder(t) { const self = this; return { matchEntireCell() { return this }, findNext() {
    for (let i = 0; i < self.nr; i++) if (String((self.sh.rows[self.r - 1 + i] || [])[self.c - 1]) === t) return { getRow: () => self.r + i }; return null } } } }
class Sheet { constructor(name) { this.name = name; this.rows = [] }
  setName(n) { this.name = n; return this } getRange(a, b, c, d) { if (typeof a === 'string') return new Range(this, 1, 1, 1, 1); return new Range(this, a, b, c || 1, d || 1) }
  getLastRow() { return this.rows.length } appendRow(r) { this.rows.push(r.slice()) }
  setFrozenRows() {} setColumnWidth() {} }
class SS { constructor(name) { this.id = 'ss' + nid++; this.sheets = [new Sheet('Sheet1')]; files.set(this.id, { moveTo() {} }) }
  getId() { return this.id } getUrl() { return 'https://sheets.example/' + this.id } getSheets() { return this.sheets }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s } getSheetByName(n) { return this.sheets.find(s => s.name === n) } }
let theSS = null; const props = {};
const ctx = {
  console, Logger: { log: (...a) => console.log('[gas]', ...a) },
  SpreadsheetApp: { create: n => theSS = new SS(n), openById: id => { if (theSS && theSS.id === id) return theSS; throw new Error('nf') } },
  DriveApp: { createFolder: n => new Folder(n, null), getFolderById: id => { const f = folders.get(id); if (!f) throw new Error('nf'); return f },
    getFileById: id => { const f = files.get(id); if (!f) throw new Error('No item with the given ID'); return f } },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => props[k] = v, deleteProperty: k => delete props[k] }) },
  ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => { throw new Error('no timers in the mock') } },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
  Utilities: { base64Decode: s => Buffer.from(s, 'base64'), base64Encode: b => Buffer.from(b).toString('base64'),
    newBlob: (b, t, n) => new Blob(b, t, n), formatDate: d => d.toISOString().slice(0, 10) },
  Session: { getScriptTimeZone: () => 'America/New_York' },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ s, setMimeType() { return this } }) },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(APPDIR, 'Code.gs'), 'utf8') + '\nthis.doGet=doGet;this.doPost=doPost;this.setup=setup;', ctx);
ctx.setup();
let failNext = 0; // set via /__fail?n=2 to simulate outages
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const cors = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
  if (u.pathname === '/__fail') { failNext = +u.searchParams.get('n'); res.end('ok'); return }
  if (u.pathname === '/__state') { res.writeHead(200, cors); res.end(JSON.stringify({ log: theSS.getSheetByName('Log').rows, files: fs.readdirSync(OUT) })); return }
  if (u.pathname === '/exec') {
    if (failNext > 0) { failNext--; res.writeHead(500); res.end('down'); return }
    if (req.method === 'GET') { const out = ctx.doGet({ parameter: Object.fromEntries(u.searchParams) }); res.writeHead(200, cors); res.end(out.s); return }
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      // Apps Script rejects preflighted requests; mimic: content-type must be a "simple" one
      if (!/^text\/plain/.test(req.headers['content-type'] || '')) { res.writeHead(400); res.end('preflight'); return }
      const out = ctx.doPost({ postData: { contents: body } }); res.writeHead(200, cors); res.end(out.s) });
    return;
  }
  const f = path.join(APPDIR, u.pathname === '/' ? 'index.html' : u.pathname);
  if (!fs.existsSync(f)) { res.writeHead(404); res.end(); return }
  res.writeHead(200, { 'Content-Type': f.endsWith('.html') ? 'text/html' : 'image/png' }); res.end(fs.readFileSync(f));
}).listen(PORT, () => console.log('listening', PORT));
