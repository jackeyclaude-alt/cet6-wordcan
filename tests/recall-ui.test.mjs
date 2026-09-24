import test from 'node:test';
import assert from 'node:assert/strict';
import {memoryCard,meaningFeedback,recallReference} from '../dist/recall-ui.js';

const word={id:2,word:'flexible',meaning:'adj.灵活的',recall:{word:'flexible',sourceMeaning:'adj.灵活的',aliases:['可变通的'],example:'Our schedule is flexible.',translation:'我们的时间表可以灵活调整。',focus:'a flexible schedule → 灵活的时间表'}};
test('remediation includes a concrete bilingual example, phrase and active recall method',()=>{
  const html=memoryCard(word);
  for(const text of ['Our schedule is flexible.','我们的时间表可以灵活调整。','a flexible schedule','遮住 → 回忆 → 再写'])assert.ok(html.includes(text));
});
test('feedback escapes user text and clearly separates unresolved matching from understanding',()=>{
  const html=meaningFeedback(word,{answer:'<img src=x onerror=alert(1)>',meaningCheck:{status:'unmatched',matched:[],unmatched:[]}});
  assert.ok(!html.includes('<img'));assert.ok(html.includes('&lt;img'));assert.ok(html.includes('未匹配不一定表示你的理解有误'));
});
test('source corrections are identified and customized meanings never display stale examples',()=>{
  const html=recallReference({...word,recall:{...word.recall,issue:'原义项需核对'}});
  assert.ok(html.includes('词表核对'));assert.ok(html.includes('可变通的'));
  assert.ok(!memoryCard({...word,meaning:'自定义含义'}).includes('Our schedule is flexible.'));
});
