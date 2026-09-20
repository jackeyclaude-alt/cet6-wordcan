import test from 'node:test';
import assert from 'node:assert/strict';
import {speak,stopSpeech} from '../dist/speech.js';

function fixture(){
  const clips=[];
  globalThis.window={};
  globalThis.Audio=class {constructor(url){this.url=url;clips.push(this);} play(){return Promise.resolve();}pause(){this.paused=true;}};
  return clips;
}
test('built-in audio can finish without any browser speech voices',()=>{
  const clips=fixture(),states=[];
  speak('episode',{speed:0.85,voice:''},s=>states.push(s),'./audio/21.mp3');
  assert.equal(clips.length,1);assert.equal(clips[0].url,'./audio/21.mp3');
  clips[0].onplaying();clips[0].onended();
  assert.deepEqual(states,['loading','playing','ended']);
  stopSpeech();
});
test('audio failures report errors, while cancelled clips cannot affect a new question',()=>{
  const clips=fixture(),states=[];
  speak('episode',{speed:1,voice:''},s=>states.push(s),'./audio/21.mp3');
  assert.equal(clips.length,1);
  clips[0].onerror();assert.equal(states.at(-1),'error');
  const next=[];speak('abuse',{speed:1,voice:''},s=>next.push(s),'./audio/22.mp3');
  const lateEnd=clips[1].onended;stopSpeech();lateEnd();
  assert.deepEqual(next,['loading']);assert.equal(clips[1].paused,true);
});
