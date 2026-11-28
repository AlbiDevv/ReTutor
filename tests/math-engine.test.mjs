import test from 'node:test';
import assert from 'node:assert/strict';

import {
  analyzeStudentStep,
  checkControlAnswer,
  conditionSetsEqual,
  normalizeExpression,
} from '../assets/js/math-engine.js';
import { TASKS } from '../assets/js/tasks-data.js';

test('normalizeExpression normalizes unicode math operators and spaces', () => {
  assert.equal(normalizeExpression(' x² − 16 ≥ 0 '), 'x^2-16>=0');
  assert.equal(normalizeExpression('x < -4 или x > 4'), 'x<-4;x>4');
  assert.equal(normalizeExpression('4 < x'), '4<x');
});

test('conditionSetsEqual compares intervals regardless of clause order and flips', () => {
  assert.equal(conditionSetsEqual('x > 4; x < -4', 'x < -4; x > 4'), true);
  assert.equal(conditionSetsEqual('4 < x', 'x > 4'), true);
  assert.equal(conditionSetsEqual('x > 4', 'x < -4; x > 4'), false);
});

test('analyzeStudentStep detects clarification and branch loss for domain task', () => {
  const task = TASKS.find((t) => t.id === 'ineq-domain-sqrt');
  assert.ok(task);

  const valid = analyzeStudentStep(task, 'x > 4 или x < -4');
  assert.equal(valid.status, 'correct');
  assert.equal(valid.ruleId, 'STEP_VALID');

  const clarify = analyzeStudentStep(task, 'x > 4');
  assert.equal(clarify.status, 'clarify');
  assert.ok(clarify.clarificationOptions.length >= 2);

  const diagnosed = analyzeStudentStep(task, 'x > 4', 'from_sq');
  assert.equal(diagnosed.status, 'misconception');
  assert.equal(diagnosed.ruleId, 'QUAD_BRANCH_LOSS');
  assert.ok(diagnosed.counterexamples.some((c) => c.correct));

  const strictErr = analyzeStudentStep(task, 'x² − 16 ≥ 0');
  assert.equal(strictErr.status, 'misconception');
  assert.equal(strictErr.ruleId, 'STRICT_ROOT_DENOM');

  const slip = analyzeStudentStep(task, 'x > 8');
  assert.equal(slip.status, 'slip');

  const handoff = analyzeStudentStep(task, 'не понимаю как раскрыть');
  assert.equal(handoff.status, 'handoff');
});

test('analyzeStudentStep classifies fraction ODZ drop and binomial error', () => {
  const odzTask = TASKS.find((t) => t.id === 'frac-odz-cancel');
  const resOdz = analyzeStudentStep(odzTask, 'x = 3');
  assert.equal(resOdz.status, 'misconception');
  assert.equal(resOdz.ruleId, 'FRACTION_ODZ_DROP');
  assert.equal(analyzeStudentStep(odzTask, 'нет корней').status, 'correct');

  const binTask = TASKS.find((t) => t.id === 'frac-binomial-sq');
  const resBin = analyzeStudentStep(binTask, '25');
  assert.equal(resBin.status, 'misconception');
  assert.equal(resBin.ruleId, 'BINOMIAL_SQ_DROP');
  assert.equal(analyzeStudentStep(binTask, '45').status, 'correct');
});

test('isomorphic generators produce valid checkable tasks for every module task', () => {
  for (const task of TASKS) {
    const iso = task.generateIsomorphic();
    assert.ok(iso.promptText && iso.promptHtml);
    assert.ok(iso.canonicalAnswer);
    const okRes = checkControlAnswer(iso, iso.canonicalAnswer);
    assert.equal(okRes.ok, true, `Failed check for ${task.id}`);
    const badRes = checkControlAnswer(iso, '999999');
    assert.equal(badRes.ok, false, `False positive for ${task.id}`);
  }
});
