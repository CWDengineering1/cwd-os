import test from 'node:test';import assert from 'node:assert/strict';import {nextReference,projectMargin,canStartProject} from '../src/domain.js';
test('references are controlled',()=>assert.equal(nextReference('ncrs',2026,7),'NCR-2026-0007'));
test('project margin is calculated',()=>assert.deepEqual(projectMargin({quoted_value:10000,actual_labour:2000,actual_material:3000}),{actualCost:5000,margin:5000}));
test('project gate requires RAMS and valid permits',()=>{assert.equal(canStartProject({approvedRams:1,expiredPermits:0}),true);assert.equal(canStartProject({approvedRams:0,expiredPermits:0}),false);assert.equal(canStartProject({approvedRams:2,expiredPermits:1}),false)});
