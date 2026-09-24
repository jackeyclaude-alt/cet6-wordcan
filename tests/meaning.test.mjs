import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyState,createSession,answerSession,nextQuestion,validateBackup} from '../dist/core.js';

const flexible={id:2,word:'flexible',meaning:'adj.易弯曲的；灵活的',recall:{word:'flexible',sourceMeaning:'adj.易弯曲的；灵活的',aliases:['有弹性的','可变通的','能灵活调整的']}};
function attempt(word,input,{hint=false,exam=false}={}){
  const state=emptyState();state.active=createSession([word.id],{mode:'recall',feedback:exam?'exam':'practice'});
  state.active.current.hinted=hint;
  answerSession(state,word,input,{},100000);
  return state;
}
test('typed Chinese recall accepts a source sense and equivalent expressions',()=>{
  for(const input of ['灵活','有弹性','意思是可变通的','能灵活调整的。','灵活的；有弹性的']){
    const s=attempt(flexible,input);
    assert.equal(s.history[0].outcome,'correct',input);
    assert.equal(s.stats[2].modes.recall.correct,1);
    assert.equal(s.stats[2].modes.dictation,undefined);
  }
});
test('unrelated, opposing, negated, guessed mixtures and English copies do not count as mastery',()=>{
  for(const input of ['僵硬','不灵活','不太灵活','没有弹性','灵活或者僵硬','flexible','灵活但不能弯曲','灵活（不灵活）']){
    const s=attempt(flexible,input);assert.equal(s.history[0].outcome,'wrong',input);
    assert.equal(s.active.queue.length,2);
  }
});
test('grammatical normalization never strips the nouns 目的 or 目的地',()=>{
  assert.equal(attempt({id:1,word:'purpose',meaning:'n.目的'},'目').history[0].outcome,'wrong');
  assert.equal(attempt({id:1,word:'destination',meaning:'n.目的地'},'目的').history[0].outcome,'wrong');
});
test('meaning characters such as 指 are never removed as conversational prefixes',()=>{
  for(const [word,meaning,fragment] of [['index','n.指数','数'],['prescribe','v.指定','定'],['instruct','v.指示','示'],['criticism','n.指责','责']]){
    const entry={id:1,word,meaning};
    assert.equal(attempt(entry,fragment).history[0].outcome,'wrong');
    assert.equal(attempt(entry,'指的是'+meaning.slice(2)).history[0].outcome,'correct');
  }
});
test('short strings with similar characters cannot pass by edit distance or containment',()=>{
  const word={id:1,word:'increase',meaning:'v.增加；增长'};
  for(const input of ['减少','加','增加减少','增加一点点然后完全减少'])assert.equal(attempt(word,input).history[0].outcome,'wrong',input);
  assert.equal(attempt(word,'增加').history[0].outcome,'correct');
});
test('negation belonging to a valid meaning is preserved, not stripped',()=>{
  const word={id:6,word:'erroneous',meaning:'adj.错误的；不正确的'};
  assert.equal(attempt(word,'不正确').history[0].outcome,'correct');
  assert.equal(attempt(word,'正确').history[0].outcome,'wrong');
});
test('empty Chinese input never records an answer and hints never count independent success',()=>{
  assert.equal(attempt(flexible,'  ').history.length,0);
  const s=attempt(flexible,'有弹性',{hint:true});
  assert.equal(s.history[0].outcome,'assisted');
  assert.equal(s.stats[2].modes.recall.correct,0);
});
test('edited meanings do not use stale synonyms and a flagged source uses reviewed meanings',()=>{
  assert.equal(attempt({...flexible,meaning:'adj.僵硬的'},'有弹性').history[0].outcome,'wrong');
  const word={id:850,word:'deal',meaning:'n.理想',recall:{word:'deal',sourceMeaning:'n.理想',aliases:['交易','处理'],issue:'原表疑似误配 ideal 的释义'}};
  assert.equal(attempt(word,'交易').history[0].outcome,'correct');
  assert.equal(attempt(word,'理想').history[0].outcome,'wrong');
});
test('typed recall persists Chinese answer and assessment through pause, backup and completion',()=>{
  const s=attempt(flexible,'有弹性');
  const restored=validateBackup(JSON.parse(JSON.stringify(s)),new Set([2]));
  assert.equal(restored.active.current.feedback.answer,'有弹性');
  assert.equal(restored.active.current.feedback.meaningCheck.status,'correct');
  nextQuestion(restored.active);assert.equal(restored.active.done,true);
});
test('recall exams defer remediation and leave the submitted outcome in history',()=>{
  const s=attempt(flexible,'僵硬',{exam:true});assert.equal(s.history[0].outcome,'wrong');
  assert.equal(s.active.queue.length,1);
});
test('malformed semantic assessment in backup is rejected',()=>{
  const s=attempt(flexible,'有弹性');s.history[0].meaningCheck={status:'correct',matched:42,unmatched:[]};
  assert.throws(()=>validateBackup(s,new Set([2])));
});
