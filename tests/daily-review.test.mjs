import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState, applyAttempt, createSession, answerSession, nextQuestion,
  dailyReviewPlan, dueIds, effectiveDue, validateBackup} from '../dist/core.js';

const at=(day,hour=9,minute=0)=>new Date(2026,10,day,hour,minute).getTime();
const record=(s,id,time,outcome='correct',mode='dictation')=>
  applyAttempt(s,{id,mode,outcome,phase:'initial',answer:''},time);
const round=(s,ids)=>s.active=createSession(ids,{mode:'dictation',feedback:'practice',dailyReview:true});

test('a backlog of 200 yields 20 oldest distinct words regardless of group size',()=>{
  const s=emptyState();
  s.settings.groupSize=1000;
  for(let i=1;i<=200;i++) record(s,i,at(i===200?19:20));
  record(s,200,at(18),'correct','recall');
  const plan=dailyReviewPlan(s,at(24));
  assert.equal(plan.limit,20);
  assert.equal(plan.dueTotal,200);
  assert.equal(plan.remainingDue,20);
  assert.equal(plan.backlog,180);
  assert.equal(plan.items.length,20);
  assert.equal(new Set(plan.items.map(w=>w.id)).size,20);
  assert.deepEqual(plan.items[0],{id:200,mode:'recall'});
  s.settings.reviewLimit=10;
  s.settings.groupSize=1;
  assert.equal(dailyReviewPlan(s,at(24)).items.length,10);
});

test('only tomorrow’s previously learned words top up a small due pool, oldest last practice first',()=>{
  const s=emptyState();
  for(let i=1;i<=13;i++) record(s,i,at(22));
  for(let i=14;i<=24;i++){
    record(s,i,at(20));
    record(s,i,at(22,22-i%10));
  }
  record(s,25,at(24)); // newly learned today
  record(s,26,at(20)); record(s,26,at(23)); // due on the 26th
  record(s,27,at(24,23,55),'wrong'); // tomorrow but a short retry
  const plan=dailyReviewPlan(s,at(24,23,57));
  assert.deepEqual([plan.remainingDue,plan.earlyCount,plan.backlog],[13,7,0]);
  assert.deepEqual(plan.items.slice(0,13).map(w=>w.id),Array.from({length:13},(_,i)=>i+1));
  assert.deepEqual(plan.items.slice(13).map(w=>w.id),[19,18,17,16,15,14,24]);
  assert.equal(dailyReviewPlan(emptyState(),at(24)).items.length,0);
});

test('legacy evening deadlines become available at local midnight, 10-minute retries retain exact time',()=>{
  const s=emptyState();
  record(s,1,at(23,22));
  s.stats[1].modes.dictation.due=at(24,22); // deadline saved by the previous version
  record(s,2,at(23,23,55),'wrong');
  assert.equal(effectiveDue(s.stats[1].modes.dictation),at(24,0));
  assert.deepEqual(dueIds(s,at(23,23,59)),[]);
  assert.deepEqual(dueIds(s,at(24,0)),[1]);
  assert.deepEqual(dueIds(s,at(24,0,5)),[1,2]);
});

test('partial and abandoned rounds count initial words once, survive backup, and reset on local midnight',()=>{
  const s=emptyState();
  s.settings.reviewLimit=10;
  for(let i=1;i<=15;i++) record(s,i,at(20));
  record(s,15,at(24),'wrong'); // manual practice is not a daily review
  const w={id:1,word:'award'};
  round(s,[1]);
  answerSession(s,w,'miss',{},at(24,12));
  nextQuestion(s.active);
  answerSession(s,w,'award',{},at(24,12,20)); // retest
  const other={id:2,word:'chair'};
  round(s,[1,2,3]); // emulate a restored overlapping round
  answerSession(s,w,'award',{},at(24,14));
  nextQuestion(s.active);
  answerSession(s,other,'chair',{},at(24,14));
  const ids=new Set(Array.from({length:15},(_,i)=>i+1));
  const restored=validateBackup(JSON.parse(JSON.stringify(s)),ids);
  const plan=dailyReviewPlan(restored,at(24,17));
  assert.equal(plan.completed,2);
  assert.equal(plan.items.length,8);
  assert.ok(!plan.items.some(w=>w.id===1||w.id===2));
  assert.equal(dailyReviewPlan(restored,at(25,0)).completed,0);
  restored.active=null;
  assert.equal(dailyReviewPlan(restored,at(24,17)).completed,2);
});

test('old records keep the default and invalid review settings or provenance are rejected',()=>{
  const s=emptyState();
  delete s.settings.reviewLimit;
  record(s,1,at(20));
  const ids=new Set([1]);
  assert.equal(dailyReviewPlan(validateBackup(s,ids),at(24)).limit,20);
  s.settings.reviewLimit=123;
  assert.throws(()=>validateBackup(s,ids));
  delete s.settings.reviewLimit;
  s.history[0].dailyReview='yes';
  assert.throws(()=>validateBackup(s,ids));
});
