// The tracker's rules as data and pure checks: stage profiles, predicates, hold classes and receipt validation.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

export const subjects = Object.freeze(['requirement', 'architecture', 'design-gated']);
export const stages = Object.freeze(['picked', 'sealed', 'approved', 'building', 'ready', 'joined', 'shipped']);
export const gateTools = Object.freeze({
  requirement: 'register', architecture: 'architecture', 'design-gated': 'design-gate',
  picked: 'planner', sealed: 'sealer', approved: 'verify-approve', building: 'pc-submit',
  ready: 'branch-ready', joined: 'branch-join', shipped: 'branch-ship', 'light-pm': 'product-manager',
});
export const producers = gateTools;
export const PROFILE_VERSION = 1;
export const subjectProfile = (stage, parent = null) => Object.freeze({
  stages: Object.freeze([stage]), parent,
});
export const skipping = (...skipped) => Object.freeze(stages.filter((stage) => !skipped.includes(stage)));
export const workProfile = (links, list = stages) => Object.freeze({ stages: list, links });
export const stageProfiles = Object.freeze({
  1: Object.freeze({
    tools: gateTools,
    subjects: Object.freeze({
      requirement: subjectProfile('requirement'),
      architecture: subjectProfile('architecture', 'requirement'),
      'design-gated': subjectProfile('design-gated', 'architecture'),
      'light-pm': subjectProfile('light-pm'),
    }),
    work: Object.freeze({
      cut: workProfile(true),
      fix: workProfile(true),
      'test-change': workProfile(true, skipping('building')),
      tooling: workProfile(false, skipping('sealed', 'approved', 'building')),
    }),
  }),
});

export const digest = (value) => createHash('sha256').update(value).digest('hex');
export const isTip = (value) => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
export const isId = (value) => typeof value === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,159}$/i.test(value);
// A criterion's own id, as the project writes it: letters, then parts joined by hyphens (CALC-1, REQ-000001-01).
export const isCriterion = (value) => typeof value === 'string' && /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)+$/i.test(value);
export const isHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
// Holds: the PM places the first three classes; the other five are the owner's.
export const HOLD_TOOL = 'hold';
export const pmHoldClasses = Object.freeze(['dependency', 'capacity', 'test-failure']);
export const ownerHoldClasses = Object.freeze(['safety', 'legal', 'money', 'security', 'named-expert']);
export const text = (value) => typeof value === 'string' && value.trim().length && value.length <= 2048 && !/[\x00-\x1f\x7f]/.test(value);
export const need = (condition, message) => { if (!condition) throw new Error(message); };
export const json = (value) => JSON.stringify(value, (_key, entry) =>
  entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]]))
    : entry);

export function profiles(version) {
  need(Number.isInteger(version) && Object.hasOwn(stageProfiles, version), 'Unsupported tracker profile version');
  return stageProfiles[version];
}

// A receipt names a real file whose bytes hash to its artifact digest; read inside the writer's transaction.
// 'ok', 'missing' (absent or unreadable) or 'changed' (the bytes no longer hash to the artifact).
export function fileState(receipt) {
  let bytes;
  try { bytes = readFileSync(receipt.file); } catch { return 'missing'; }
  return digest(bytes) === receipt.artifact ? 'ok' : 'changed';
}

export function checkFile(receipt) {
  need(receipt && typeof receipt.file === 'string' && isAbsolute(receipt.file), 'A receipt file (absolute path) is required');
  need(isHash(receipt.artifact), 'A receipt artifact digest is required');
  const state = fileState(receipt);
  need(state !== 'missing', 'Receipt file does not exist or is unreadable');
  need(state === 'ok', 'Receipt file does not match its artifact digest');
}

// The owner's words must be real: two letters or more, a source, a past date.
export function checkOwnerWords({ ownerSaid, saidAt, source }) {
  need(text(ownerSaid) && (ownerSaid.match(/\p{L}/gu) ?? []).length >= 2,
    'An owner hold is released only with the owner\'s words (ownerSaid, two letters or more)');
  need(text(source), 'An owner hold needs the source where the owner said it (source)');
  need(text(saidAt) && Number.isFinite(Date.parse(saidAt)), 'The owner\'s saidAt is not a date');
  need(Date.parse(saidAt) <= Date.now(), 'The owner\'s saidAt is in the future');
}

// Names of people, actors and branches compare without capitals or trailing punctuation: `Builder.` is `builder`.
export const nameKey = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]+$/u, '');
export const same = (a, b) => typeof a === 'string' && typeof b === 'string' && nameKey(a) === nameKey(b);

// Author, reviewer and reader in a receipt must be the bound actor who writes it, never a name in the body.
export function validateReceipt(stage, receipt, tip, actor, current) {
  checkFile(receipt);
  if (stage === 'design-gated') {
    need(receipt.verdict === 'PASS' && receipt.reviewer === actor && isId(receipt.author) &&
      !same(receipt.author, actor), 'Independent design gate required');
  }
  if (stage === 'sealed') need(receipt.author === actor, 'Seal author must be the bound actor');
  if (stage === 'approved') {
    // An adopted item holds no seal receipt: the approver then names the seal author.
    const sealAuthor = current?.receipts.sealed?.author ?? current?.receipts.sealed?.actor ??
      (current?.adopted && isId(receipt.author) ? receipt.author : undefined);
    need(receipt.verdict === 'APPROVED' && receipt.reviewer === actor && same(receipt.author, sealAuthor) &&
      !same(receipt.author, actor), 'An independent approval receipt is required');
    checkFile(receipt.failFirst);
    need(receipt.failFirst.verdict === 'PASS' && receipt.failFirst.tip === tip &&
      isTip(receipt.failFirst.base), 'Passing fail-first for the sealed tip is required');
  }
}
