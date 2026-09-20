import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState, parseRange, grade, applyAttempt, createSession, answerSession, nextQuestion, dueIds, validateBackup, diffLetters, switchQuestionMode} from '../dist/core.js';

const word = {id:21,word:'episode',meaning:'n. 一个事件；插曲'};
const day = new Date(2026,8,19,10).getTime();
const tomorrow = new Date(2026,8,20,10).getTime();

test('range selects original IDs 21–40, not zero-based or extra entries', () => {
  assert.deepEqual(parseRange('21—40',1000),Array.from({length:20},(_,i)=>21+i));
  assert.deepEqual(parseRange('1-3，3-5, 9',1000),[1,2,3,4,5,9]);
  for (const v of ['0-10','40-21','999-1001','1.5','1-','', '4 6']) assert.throws(()=>parseRange(v,1000));
});
test('grading normalizes casing and surrounding whitespace without accepting misspellings',()=>{
  assert.equal(grade(word,' EPISODE '),'correct');
  assert.equal(grade(word,'episod'),'wrong');
  assert.equal(grade(word,'episodes'),'wrong');
  assert.equal(grade(word,'   '),'empty');
  assert.equal(grade(word,'episode',true),'assisted');
});
test('spelling variants must be explicitly accepted',()=>{
  assert.equal(grade({word:'colour'},'color'),'wrong');
  assert.equal(grade({word:'colour',variants:['color']},'color'),'correct');
});
test('a wrong attempt is retained and scheduled for review',()=>{
  const s=emptyState(); applyAttempt(s,{id:21,mode:'dictation',outcome:'wrong',answer:'episod',phase:'initial'},day);
  assert.equal(s.stats[21].errors,1); assert.equal(s.history[0].answer,'episod');
  assert.deepEqual(dueIds(s,day+11*60000),[21]);
  assert.equal(s.stats[21].modes.meaning,undefined);
});
test('assisted completion never counts as independent correct or daily success',()=>{
  const s=emptyState(); applyAttempt(s,{id:21,mode:'dictation',outcome:'assisted',phase:'initial'},day);
  assert.equal(s.stats[21].modes.dictation.correct,0);
  assert.equal(s.stats[21].modes.dictation.assisted,1);
  assert.deepEqual(s.stats[21].modes.dictation.independentDays,[]);
});
test('same-day repeats and retests cannot advance spaced repetition',()=>{
  const s=emptyState(); const e={id:21,mode:'dictation',outcome:'correct',phase:'initial'};
  applyAttempt(s,e,day); const due=s.stats[21].modes.dictation.due;
  applyAttempt(s,e,day+1000);
  assert.equal(s.stats[21].modes.dictation.stage,1);
  assert.equal(s.stats[21].modes.dictation.due,due);
  applyAttempt(s,e,tomorrow);
  assert.equal(s.stats[21].modes.dictation.stage,2);
  applyAttempt(s,{...e,outcome:'wrong'},tomorrow+1000);
  applyAttempt(s,{...e,phase:'retest'},tomorrow+5000);
  assert.equal(s.stats[21].modes.dictation.stage,0);
  assert.equal(s.stats[21].errors,1);
});
test('self-rated recognition is separate from objectively correct spelling',()=>{
  const s=emptyState(); applyAttempt(s,{id:21,mode:'recall',outcome:'remembered',phase:'initial'},day);
  assert.equal(s.stats[21].modes.recall.correct,0);
  assert.equal(s.stats[21].modes.recall.remembered,1);
  assert.equal(s.stats[21].modes.dictation,undefined);
});
test('wrong initial answer queues one spaced retest strictly inside chosen IDs',()=>{
  const s=emptyState(); s.active=createSession([21,22,23,24,25],{mode:'dictation',feedback:'practice'});
  answerSession(s,word,'episod',{},day);
  assert.deepEqual(s.active.queue.map(q=>q.id),[21,22,23,24,21,25]);
  assert.equal(s.active.queue[4].phase,'retest');
  answerSession(s,word,'episod',{},day);
  assert.equal(s.history.length,1);
  assert.equal(s.active.current.feedback.outcome,'wrong');
  nextQuestion(s.active);
  assert.equal(s.active.cursor,1); assert.equal(s.active.current.input,'');
});
test('empty submission does not alter history; exams do not insert remediation questions',()=>{
  const s=emptyState(); s.active=createSession([21],{mode:'meaning',feedback:'exam'});
  answerSession(s,word,' ',{},day); assert.equal(s.history.length,0);
  answerSession(s,word,'episod',{},day); assert.equal(s.active.queue.length,1);
  nextQuestion(s.active); assert.equal(s.active.done,true);
});
test('serialized state preserves input, range, hint and feedback on resume',()=>{
  const s=emptyState(); s.active=createSession([21,22],{mode:'meaning',feedback:'practice'});
  s.active.current.input='epis'; s.active.current.hinted=true;
  const restored=validateBackup(JSON.parse(JSON.stringify(s)),new Set([21,22]));
  assert.equal(restored.active.current.input,'epis'); assert.equal(restored.active.current.hinted,true);
  assert.deepEqual(restored.active.ids,[21,22]);
});
test('invalid backups and out-of-vocabulary sessions are rejected before replacing progress',()=>{
  for(const bad of [{version:99}, {version:1,stats:[],history:[]}, {...emptyState(),stats:{21:{errors:-1}}}, {...emptyState(),active:{queue:[{id:99999}]}}])
    assert.throws(()=>validateBackup(bad,new Set([21])));
});
test('letter diff identifies missing and extra characters',()=>{
  assert.deepEqual(diffLetters('episod','episode').filter(x=>x.type!=='same'),[{type:'missing',char:'e'}]);
  assert.deepEqual(diffLetters('epissode','episode').filter(x=>x.type!=='same'),[{type:'extra',char:'s'}]);
});
test('a successful same-day review moves an expired due time forward without advancing stage',()=>{
  const s=emptyState(),event={id:21,mode:'dictation',outcome:'wrong',phase:'initial'};
  applyAttempt(s,event,day);
  applyAttempt(s,{...event,outcome:'correct'},day+11*60000);
  assert.deepEqual(dueIds(s,day+11*60000),[]);
  assert.equal(s.stats[21].modes.dictation.stage,0);
});
test('restoration rejects feedback for a previous question and mismatched answer counts',()=>{
  const s=emptyState();s.active=createSession([21,22],{mode:'dictation',feedback:'practice'});
  answerSession(s,word,'episode',{},day);
  s.active.cursor=1;
  assert.throws(()=>validateBackup(s,new Set([21,22])));
  s.active.cursor=0;s.active.answers=[];
  assert.throws(()=>validateBackup(s,new Set([21,22])));
});
test('a question switched after speech failure records the new mode and keeps it for retest',()=>{
  const s=emptyState();s.active=createSession([21,22],{mode:'dictation',feedback:'practice'});
  s.active.queue[0].mode='meaning';
  answerSession(s,word,'episod',{},day);
  assert.equal(s.history[0].mode,'meaning');
  assert.equal(s.stats[21].modes.dictation,undefined);
  assert.equal(s.active.queue.at(-1).mode,'meaning');
});
test('manual selection survives backup and rejects IDs outside the source vocabulary',()=>{
  const s=emptyState();s.settings.selectedIds=[21,22];
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(s)),new Set([21,22])).settings.selectedIds,[21,22]);
  s.settings.selectedIds=[99999];
  assert.throws(()=>validateBackup(s,new Set([21,22])));
});
test('switching mode after submitting cannot corrupt an otherwise valid saved session',()=>{
  const s=emptyState();s.active=createSession([21],{mode:'dictation',feedback:'practice'});
  answerSession(s,word,'episode',{},day);
  assert.equal(switchQuestionMode(s.active,'meaning'),false);
  assert.equal(validateBackup(s,new Set([21])).active.answers[0].mode,'dictation');
  const fresh=createSession([21],{mode:'dictation',feedback:'practice'});
  assert.equal(switchQuestionMode(fresh,'meaning'),true);
  assert.equal(fresh.queue[0].mode,'meaning');
});
