// What a session's transcript (JSON lines of tool calls) plainly shows about skills. No command is read for its meaning: any tool
// that is not a reading tool, a shell included, may have changed a file, so a skill counts as loaded first only when it was loaded
// before the first of those. Whatever this does not show, the reader checks and states (join --skills-checked).
import fs from 'node:fs';
import path from 'node:path';
import { isTest } from './tracker-ledger.mjs';

export { isTest };

const READ_TOOLS = new Set(['Read', 'Grep', 'Glob', 'Skill', 'ToolSearch', 'TaskStop', 'TaskOutput', 'BashOutput', 'SubagentHandback', 'SendMessage', 'WebFetch', 'WebSearch', 'TodoWrite', 'AskUserQuestion', 'ListMcpResourcesTool', 'ReadMcpResourceTool']);
const SKILL_FILE = /skills[\\/]([\w-]+)[\\/]SKILL\.md/i;
const COMMIT = /\bgit\b[^\n;|&]*\scommit\b/;

/** {loaded, before: loaded before the first change, changed, commits: what each successful commit command shows}. */
export function readTranscript(file) {
  const calls = [];
  const failed = new Set();
  const usage = new Map(); // per message id (a message spans several lines): [session, its latest counts]
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    let entry;
    try { entry = JSON.parse(line); } catch { continue; } // a blank or half-written line holds no tool call
    if (entry?.sessionId && entry.message?.id && entry.message.usage) usage.set(entry.message.id, [entry.sessionId, entry.message.usage]);
    const content = entry?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type === 'tool_use') calls.push(c);
      else if (c?.type === 'tool_result' && c.is_error) failed.add(c.tool_use_id);
    }
  }
  const loaded = new Set();
  const before = new Set();
  const commits = [];
  let changed = false;
  let written = ''; // a commit that takes its message from a file shows it in what was written before
  for (const c of calls) {
    const input = c.input ?? {};
    const skill = c.name === 'Skill' ? input.skill : c.name === 'Read' ? SKILL_FILE.exec(input.file_path ?? '')?.[1] : null;
    if (!failed.has(c.id)) {
      if (skill) { loaded.add(skill); if (!changed) before.add(skill); }
      if (typeof input.command === 'string' && COMMIT.test(input.command)) commits.push(/\s(-F|--file)\b/.test(input.command) ? `${input.command}\n${written}` : input.command);
    }
    if (!READ_TOOLS.has(c.name)) changed = true;
    if (typeof input.content === 'string') written += `\n${input.content}`;
  }
  return { file, loaded: [...loaded], before: [...before], changed, commits, usage };
}

/** Tokens per transcript (subagents share their parent's session id, kept as a fact), each message counted once; null when none
 *  says. A transcript's total, not one branch's share. */
export function tokensOf(records) {
  const out = {};
  const seen = new Set();
  for (const r of records) for (const [id, [session, u]] of r.usage) {
    if (seen.has(id)) continue;
    seen.add(id);
    const t = (out[path.resolve(r.file)] ??= { session, input: 0, output: 0, cacheWrite: 0, cacheRead: 0 });
    t.input += u.input_tokens ?? 0;
    t.output += u.output_tokens ?? 0;
    t.cacheWrite += u.cache_creation_input_tokens ?? 0;
    t.cacheRead += u.cache_read_input_tokens ?? 0;
  }
  return Object.keys(out).length ? out : null;
}

/** Every transcript under a folder. */
export const transcriptsIn = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.jsonl')).map((f) => readTranscript(path.join(dir, String(f))));

/** The sessions that made a commit with one of these subjects. */
export const writersOf = (transcripts, subjects) => transcripts.filter((t) => t.commits.some((c) => subjects.some((s) => s.length >= 3 && c.includes(s.slice(0, 50)))));

/** `commits` are the branch's own, each {subject, files to read}. Every commit is judged by the records that made it, and by no
 *  skills when none did. Returns the writers' skills, those words, and why that does not plainly cover the branch (else null). */
export function judgeRecords(records, commits) {
  const made = commits.map((c) => ({ ...c, by: writersOf(records, [c.subject]) }));
  const writers = records.filter((r) => made.some((c) => c.by.includes(r)));
  if (!writers.length) {
    const shown = records.length ? 'no record made a commit of this branch, so none is its writer\'s' : 'no transcript';
    return { skills: null, shown, why: shown };
  }
  const skills = [...new Set(writers.flatMap((r) => r.before))];
  const later = [...new Set(records.flatMap((r) => r.loaded))].filter((s) => !skills.includes(s));
  const shown = `skills [${skills.join(', ') || 'none'}] loaded before the first edit or command${later.length ? ` (also loaded, not counted: ${later.join(', ')})` : ''}`;
  const missing = (files, loaded) => [
    ...(files.some((f) => !isTest(f)) && !(loaded.includes('builder') && loaded.includes('coding')) ? ['builder and coding (product code)'] : []),
    ...(files.some(isTest) && !loaded.includes('testing') ? ['testing (test files)'] : []),
  ].join(' and ');
  const late = records.find((r) => r.changed && !r.before.some((s) => s === 'coding' || s === 'testing'));
  const short = made.flatMap((c) => (c.by.length ? c.by : [null]).map((r) => ({ c, r, needs: missing(c.files, r?.before ?? []) }))).find((x) => x.needs);
  const why = late ? `${path.basename(late.file)} edited or ran a command before any coding or testing skill was loaded`
    : short ? `${short.r ? `${path.basename(short.r.file)}, which made` : 'no record made'} the commit "${short.c.subject}" needs ${short.needs}` : null;
  return { skills, shown, why: why && `${why}; the record shows ${shown}` };
}
