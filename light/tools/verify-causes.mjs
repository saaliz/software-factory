// The causes of missed sealed criteria, read mechanically (lifted from the first project's first-pass library, proven there 1-8 Dec 2026). Read only: git plumbing.
//   infra        the failing test's first lines match the line's infra.test (a timeout, a refused connection, no space left...)
//   seal         a sealed test file naming the criterion has another blob on the tests ref than at the build base (it was resealed)
//   requirement  the lines naming the criterion in the item's plan differ between the build base and the tests ref (it was re-planned)
//   code         none of the above
//   code?        uncertain: base unknown, no test file names the criterion, or seal and requirement both fired
// Failure logs (run.out) are read by the line's tests.log format: xunit-sharded ("[s1]     Name [FAIL]" blocks), node-tap (node --test --test-reporter=tap)
// or junit-xml (the JUnit XML report most runners can write: one <testcase> per test, a <failure> or <error> inside a failed one).
import { spawnSync } from 'node:child_process';

/** Is a failing test's message infrastructure? The first four lines against the line's infra.test. */
export const isInfraText = (lines, re) => !!re && (lines ?? []).slice(0, 4).some((l) => re.test(String(l)));

/** xunit console output, sharded "[sN] " per line: [{ name, method, msgs[] }], msgs = up to 4 lines after [FAIL], before the stack trace. */
export function xunitShardedBlocks(text) {
  const out = [], cur = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const m = /^\[(s\d+)\] ?(.*)$/.exec(raw); if (!m) continue;
    const [, s, body] = m;
    const f = /^ {4}(\S.*?) \[FAIL\]\s*$/.exec(body);
    if (f) { const name = f[1]; cur[s] = { name, method: name.replace(/\(.*$/, '').split('.').pop(), msgs: [], open: true }; out.push(cur[s]); continue; }
    const c = cur[s]; if (!c) continue;
    if (/^ {6}(Stack Trace:|Output:)/.test(body)) { c.open = false; continue; }
    if (c.open && /^ {6}\S/.test(body) && c.msgs.length < 4) c.msgs.push(body.trim().slice(0, 280)); else if (!/^ {6}/.test(body)) cur[s] = null;
  }
  return out;
}

/** TAP from node --test: each "not ok N - name" with the error lines of its YAML block. [{ name, method, msgs[] }]; a failing suite whose tests are listed is left out. */
export function nodeTapBlocks(text) {
  const out = [];
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^(\s*)not ok \d+ - (.+?)(?:\s+#\s.*)?$/.exec(lines[i]);
    if (!m) continue;
    const ind = m[1].length, msgs = [];
    let type = '';
    for (let j = i + 1; j < lines.length && !new RegExp(`^\\s{${ind}}\\s*\\.\\.\\.\\s*$`).test(lines[j]); j++) {
      const t = /^\s*failureType:\s*'?([\w-]+)/.exec(lines[j]); if (t) type = t[1];
      const e = /^(\s*)error:\s*(.*)$/.exec(lines[j]);
      if (!e) continue;
      if (/^[|>]/.test(e[2])) { for (let k = j + 1; k < lines.length && /^\s/.test(lines[k]) && lines[k].search(/\S|$/) > e[1].length && msgs.length < 4; k++) if (lines[k].trim()) msgs.push(lines[k].trim().slice(0, 280)); }
      else msgs.push(e[2].replace(/^'(.*)'$/, '$1').trim().slice(0, 280));
    }
    if (type === 'subtestsFailed') continue;
    out.push({ name: m[2].trim(), method: m[2].trim(), msgs });
  }
  return out;
}

const XML_TAG = (name) => new RegExp(`<(${name})\\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</\\1\\s*>)`, 'g');
const xmlText = (s) => String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const xmlAttr = (attrs, name) => { const m = new RegExp(`(?<![\\w:.-])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs ?? ''); return m ? xmlText(m[1] ?? m[2]) : ''; };

/**
 * A JUnit XML report: each <testcase> that holds a <failure> or an <error>. [{ name, method, msgs[] }]; a skipped or passing case is left out.
 * name is "classname.name"; method is the case's own name without a parameter part ("test_total[3]" and "totals(int)" give the name before the bracket).
 * msgs: the message attribute, then the element's text, up to 4 lines.
 */
export function junitXmlBlocks(text) {
  const out = [];
  for (const c of String(text).matchAll(XML_TAG('testcase'))) {
    const bad = XML_TAG('failure|error').exec(c[3] ?? '');
    if (!bad) continue;
    const own = xmlAttr(c[2], 'name'), cls = xmlAttr(c[2], 'classname');
    const lines = [...xmlAttr(bad[2], 'message').split(/\r?\n/), ...xmlText(bad[3]).split(/\r?\n/)].map((l) => l.trim().slice(0, 280)).filter(Boolean);
    out.push({ name: cls ? `${cls}.${own}` : own, method: own.replace(/\s*[[(].*$/, '') || own, msgs: lines.filter((l, i) => lines.indexOf(l) === i).slice(0, 4) });
  }
  return out;
}

export const LOG_FORMATS = { 'xunit-sharded': xunitShardedBlocks, 'node-tap': nodeTapBlocks, 'junit-xml': junitXmlBlocks };
/** The failure blocks of a run.out in the line's format. */
export const failBlocks = (L, text) => {
  const f = LOG_FORMATS[L.tests.log];
  if (!f) throw new Error(`line.json tests.log: unknown format ${L.tests.log} (${Object.keys(LOG_FORMATS).join(', ')})`);
  return f(text);
};

/**
 * The classifier of one repository against the ref that holds the sealed tests (the line's tests.ref, else mainRef).
 * -> { classify({ base, pkg, misses: [{ code, msgs }] }) -> { code: class }, methodsFor(code) -> [test names], baseOf(tip) }
 */
export function makeClassifier(L, repo, ref = L.tests.ref || L.mainRef) {
  const git = (args, input) => spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 1 << 28, input });
  const gout = (...a) => { const r = git(a); return r.status === 0 ? r.stdout : null; };
  const lsTree = (rev, ...paths) => {
    const o = gout('ls-tree', '-r', rev, '--', ...paths);
    if (o == null) return null;
    const m = new Map();
    for (const l of o.split(/\r?\n/)) { const x = /^\d+ blob (\w+)\t(.+)$/.exec(l); if (x) m.set(x[2], x[1]); }
    return m;
  };
  /** The texts of blobs, through one git process: Map(blob -> text). */
  const blobs = (ids) => {
    const out = new Map();
    if (!ids.length) return out;
    const r = spawnSync('git', ['-C', repo, 'cat-file', '--batch'], { input: ids.map((b) => `${b}\n`).join(''), maxBuffer: 1 << 28 });
    const buf = r.stdout ?? Buffer.alloc(0);
    let at = 0;
    for (const id of ids) {
      const nl = buf.indexOf(10, at); if (nl < 0) break;
      const head = buf.subarray(at, nl).toString('utf8').split(' ');
      const size = Number(head[2] ?? 0);
      out.set(id, buf.subarray(nl + 1, nl + 1 + size).toString('utf8'));
      at = nl + 1 + size + 1;
    }
    return out;
  };
  let index = null;       // code -> [{ file, method }] on the tests ref
  const trees = new Map(); // rev -> Map(path -> blob)
  const plans = new Map(); // rev|dir -> Map(code -> sorted lines)
  const isTestFile = (f) => L.tests.ext.some((e) => f.endsWith(e));

  function buildIndex() {
    index = new Map();
    const t = tree(ref);
    if (!t) return;
    const files = [...t].filter(([f]) => isTestFile(f));
    const texts = blobs([...new Set(files.map(([, b]) => b))]);
    for (const [file, blob] of files) {
      const lines = (texts.get(blob) ?? '').split(/\r?\n/);
      lines.forEach((l, i) => {
        const codes = [...l.matchAll(new RegExp(L.rx.marker.source, 'g'))].map((x) => x[1].trim());
        if (!codes.length) return;
        let method = null;
        for (let j = i; j < Math.min(lines.length, i + 9) && !method; j++) method = L.rx.method.exec(lines[j])?.[1] ?? null;
        for (const code of codes) { const a = index.get(code) ?? []; a.push({ file, method }); index.set(code, a); }
      });
    }
  }
  function tree(rev) {
    if (!trees.has(rev)) trees.set(rev, lsTree(rev, L.tests.dir));
    return trees.get(rev);
  }
  /** code -> sorted "path<TAB>line" entries naming it, in the item's plan file and folder at rev (null when unreadable) */
  function planLines(rev, dir) {
    const key = `${rev}|${dir}`;
    if (!plans.has(key)) {
      const t = lsTree(rev, dir, `${dir}.md`);
      if (!t) { plans.set(key, null); return null; }
      const texts = blobs([...new Set(t.values())]);
      const m = new Map();
      for (const [file, blob] of t) for (const line of (texts.get(blob) ?? '').split(/\r?\n/)) {
        for (const c of new Set(line.match(new RegExp(L.criterion.id, 'g')) ?? [])) { const a = m.get(c) ?? []; a.push(`${file}\t${line.trim()}`); m.set(c, a); }
      }
      for (const a of m.values()) a.sort();
      plans.set(key, m);
    }
    return plans.get(key);
  }
  function classify({ base, pkg, misses }) {
    if (!index) buildIndex();
    const baseOk = base && gout('rev-parse', '--verify', '--quiet', `${base}^{commit}`) != null;
    const tb = baseOk ? tree(base) : null, tm = tree(ref);
    const pb = baseOk && pkg ? planLines(base, pkg) : null, pm = pkg ? planLines(ref, pkg) : null;
    const out = {};
    for (const { code, msgs } of misses) {
      if (isInfraText(msgs, L.rx.infraTest)) { out[code] = 'infra'; continue; }
      if (!tb || !tm) { out[code] = 'code?'; continue; }
      const files = [...new Set((index.get(code) ?? []).map((x) => x.file))];
      const seal = files.some((f) => tb.get(f) !== tm.get(f));
      const req = pb && pm ? JSON.stringify(pb.get(code) ?? []) !== JSON.stringify(pm.get(code) ?? []) : false;
      out[code] = seal && req ? 'code?' : seal ? 'seal' : req ? 'requirement' : !files.length ? 'code?' : 'code';
    }
    return out;
  }
  const methodsFor = (code) => { if (!index) buildIndex(); return (index.get(code) ?? []).map((x) => x.method).filter(Boolean); };
  const baseOf = (tip) => (tip ? (gout('merge-base', ref, tip) ?? '').trim() || null : null);
  return { classify, methodsFor, baseOf };
}
