import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {getFxSettings,setFxSettings,celebrateAnswer,celebrateCompletion,playCelebrationSound} from '../dist/celebrate.js';

test('fx settings default cleanly and handle missing storage without throwing',()=>{
  assert.deepEqual(getFxSettings(),{animations:true,sound:true});
  assert.deepEqual(setFxSettings({sound:false}),{animations:true,sound:false});
});

test('celebration helpers safely no-op in headless Node environments',()=>{
  assert.doesNotThrow(()=>playCelebrationSound('correct',2));
  assert.doesNotThrow(()=>celebrateAnswer({level:'correct',combo:5,mode:'dictation'}));
  assert.doesNotThrow(()=>celebrateCompletion({accuracy:100,total:10,good:10}));
});

test('build output includes celebration module and updated assets',()=>{
  assert.ok(existsSync(new URL('../dist/client/celebrate.js',import.meta.url)));
  assert.ok(existsSync(new URL('../dist/client/study-desk.css',import.meta.url)));
});
