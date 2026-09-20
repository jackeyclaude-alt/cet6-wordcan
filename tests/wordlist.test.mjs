import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const data=JSON.parse(await readFile(new URL('../dist/data/words.json',import.meta.url),'utf8'));
test('real PDF entry IDs preserve its missing 677 and both duplicate words',()=>{
  const words=data.words;
  assert.equal(words.length,999);
  assert.deepEqual(Array.from({length:1000},(_,i)=>i+1).filter(id=>!words.some(w=>w.id===id)),[677]);
  assert.equal(new Set(words.map(w=>w.id)).size,999);
  assert.deepEqual(words.filter(w=>w.word==='export').map(w=>w.id),[79,755]);
  assert.deepEqual(words.filter(w=>w.word==='inferior').map(w=>w.id),[277,620]);
});
test('21–40 corresponds to 20 actual original entries including the expected endpoints',()=>{
  const range=data.words.filter(w=>w.id>=21&&w.id<=40);
  assert.equal(range.length,20);
  assert.equal(range[0].word,'episode');assert.equal(range.at(-1).word,'sponsor');
  for(const w of data.words){assert.ok(w.meaning);assert.ok(w.phonetic);assert.ok(w.raw);assert.ok(w.page>=1&&w.page<=12);}
});
