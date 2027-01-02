import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const scripts = join(import.meta.dirname, '..', 'cli', 'skills', 'mechatronics-robotics-engineering-suite', 'scripts');
const run = (script, args) => spawnSync('python3', [join(scripts, script), ...args], { encoding: 'utf8' });

test('control calculator reports the canonical step response and handles damping limits', () => {
  const typical = run('pid_check.py', ['--wn', '10', '--zeta', '0.5']);
  assert.equal(typical.status, 0);
  assert.match(typical.stdout, /Overshoot\s*: 16\.30%/);
  assert.match(typical.stdout, /approximate\): 0\.800 s/);
  assert.match(run('pid_check.py', ['--wn', '10', '--zeta', '1']).stdout, /not applicable/);
  assert.match(run('pid_check.py', ['--wn', '10', '--zeta', '0']).stdout, /none for undamped/);
  assert.notEqual(run('pid_check.py', ['--wn', '0', '--zeta', '0.5']).status, 0);
  assert.notEqual(run('pid_check.py', ['--wn', '10', '--zeta', '-1']).status, 0);
});

test('converter calculator uses inductor current for buck and boost ripple', () => {
  const buck = run('buck_boost_calc.py', ['--mode', 'buck', '--vin', '12', '--vout', '5', '--iout', '2', '--fsw', '100000']);
  const boost = run('buck_boost_calc.py', ['--mode', 'boost', '--vin', '5', '--vout', '10', '--iout', '1', '--fsw', '100000']);
  assert.equal(buck.status, 0);
  assert.match(buck.stdout, /48\.6 uH/);
  assert.equal(boost.status, 0);
  assert.match(boost.stdout, /41\.7 uH/);
  assert.notEqual(run('buck_boost_calc.py', ['--mode', 'boost', '--vin', '10', '--vout', '5', '--iout', '1']).status, 0);
  assert.notEqual(run('buck_boost_calc.py', ['--vin', '12', '--vout', '5', '--iout', '0']).status, 0);
});

test('standard DH calculator outputs the transform and validates joint rows', () => {
  const result = run('dh_fk.py', ['--joints', '[[90,0,1,0],[0,0,1,0]]']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /homogeneous transform/);
  assert.match(result.stdout, /End-effector \(x, y, z\) = \(0\.0000, 2\.0000, 0\.0000\)/);
  assert.notEqual(run('dh_fk.py', ['--joints', '[[1,2]]']).status, 0);
  assert.notEqual(run('dh_fk.py', ['--joints', '[[0,0,NaN,0]]']).status, 0);
});
