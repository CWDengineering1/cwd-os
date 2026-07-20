import test from 'node:test';
import assert from 'node:assert/strict';
import { weightedPipeline, buildCopilotAnswer, webhookSignature, applyWorkflow, resolveSyncConflict } from '../src/platform.js';

test('weighted pipeline',()=>assert.equal(weightedPipeline([{value:1000,probability:50},{value:500,probability:20}]),600));
test('copilot answers margins',()=>assert.match(buildCopilotAnswer('What is our margin?',{marginPercent:22.35}),/22.4%/));
test('webhook signature deterministic',()=>assert.equal(webhookSignature('x','body'),webhookSignature('x','body')));
test('workflow conditions and actions',()=>assert.deepEqual(applyWorkflow({enabled:true,trigger_event:'quote.accepted',conditions:{stage:'accepted'},actions:[{type:'create_project'}]},{type:'quote.accepted',payload:{stage:'accepted'}}),[{type:'create_project'}]));
test('sync conflict chooses newest',()=>assert.equal(resolveSyncConflict('2026-01-01T10:00:00Z','2026-01-01T11:00:00Z'),'client'));
