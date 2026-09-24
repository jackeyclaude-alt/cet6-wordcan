import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessMeaning,recallAid,referenceMeaning} from '../dist/meaning.js';

const words=JSON.parse(readFileSync(new URL('../dist/data/words.json',import.meta.url))).words;
const aids=JSON.parse(readFileSync(new URL('../dist/data/recall.json',import.meta.url)));
const byId=new Map(aids.map(a=>[a.id,a]));

test('every source entry has matching original bilingual teaching material',()=>{
  assert.equal(aids.length,999);
  assert.equal(byId.size,words.length);
  assert.ok(!byId.has(677));
  const examples=new Set();
  for(const word of words){
    const aid=byId.get(word.id);
    assert.ok(recallAid({...word,recall:aid}),String(word.id));
    assert.ok(aid.aliases.length>=2,String(word.id));
    for(const field of ['example','translation','focus'])assert.ok(typeof aid[field]==='string'&&aid[field].length>5,`${word.id} ${field}`);
    assert.match(aid.translation,/\p{Script=Han}/u);
    assert.ok(!examples.has(aid.example),`Repeated example ${word.id}`);
    examples.add(aid.example);
  }
});

test('all curated aliases are usable answers and copied English is rejected',()=>{
  for(const original of words){
    const word={...original,recall:byId.get(original.id)};
    for(const alias of word.recall.aliases)assert.equal(assessMeaning(word,alias).status,'correct',`${word.id} ${alias}`);
    assert.equal(assessMeaning(word,word.word).status,'unmatched',word.word);
  }
});

test('known source errors cannot count as mastered, and corrected meanings are displayed',()=>{
  for(const [id,wrong,right] of [[552,'胜任','胜过'],[614,'施肥','肥料'],[760,'薪水','奖项'],[850,'理想','交易']]){
    const word={...words.find(w=>w.id===id),recall:byId.get(id)};
    assert.equal(assessMeaning(word,wrong).status,'unmatched');
    assert.equal(assessMeaning(word,right).status,'correct');
    assert.ok(referenceMeaning(word).includes(right));
    assert.ok(!referenceMeaning(word).includes(wrong));
  }
});

test('reviewed entries still accept their basic accurate meanings',()=>{
  for(const [id,answer] of [[2,'可变通'],[2,'有弹性'],[68,'可疑'],[83,'分布'],[255,'电器'],[281,'构想'],[292,'制造'],[536,'血统'],[760,'授予'],[762,'承认'],[814,'指的是'],[850,'处理'],[937,'主张']]){
    const word={...words.find(w=>w.id===id),recall:byId.get(id)};
    assert.equal(assessMeaning(word,answer).status,'correct',`${id} ${answer}`);
  }
});
