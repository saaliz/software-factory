// Sealed acceptance tests of plans/calc/cut-1. One test per criterion; the marker comment names it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { add, sub } from '../../../src/calc.mjs';

// criterion: TOY-001
test('adds two numbers', () => { assert.equal(add(2, 2), 4); });

// criterion: TOY-002
test('subtracts two numbers', () => { assert.equal(sub(5, 3), 2); });
