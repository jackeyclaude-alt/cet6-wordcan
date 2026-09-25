import test from 'node:test';
import assert from 'node:assert/strict';
import {createMeaningApi} from '../server/meaning-api.js';
import {assessWithAI} from '../dist/ai-meaning.js';
import {emptyState,createSession,answerSession,validateBackup} from '../dist/core.js';
import {meaningFeedback} from '../dist/recall-ui.js';

const word={id:2,word:'flexible',meaning:'adj.灵活的',recall:{word:'flexible',sourceMeaning:'adj.灵活的',aliases:['可变通的']}};
const request=(body,headers={})=>new Request('http://localhost:4173/api/assess-meaning',{method:'POST',headers:{'Content-Type':'application/json',Origin:'http://localhost:4173',...headers},body:JSON.stringify(body)});
const reply=(status='correct',reason='表达了可以灵活调整的含义。')=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({status,reason})}}]});
const env={DEEPSEEK_API_KEY:'test-secret'};

test('server judges paraphrases with trusted word data and keeps the secret server-side',async()=>{
  let sent;
  const api=createMeaningApi([word],{fetchImpl:async(url,options)=>{sent={url,...options};return reply();}});
  const response=await api(request({id:2,answer:'可以根据情况调整',meaning:'伪造参考义'}),env);
  const result=await response.json();
  assert.equal(result.status,'correct');assert.equal(result.source,'ai');
  assert.equal(sent.url,'https://api.deepseek.com/chat/completions');
  assert.equal(sent.headers.Authorization,'Bearer test-secret');
  const payload=JSON.parse(sent.body);
  assert.equal(payload.thinking.type,'disabled');
  assert.equal(JSON.parse(payload.messages[1].content).referenceMeaning,'adj.灵活的');
  assert.ok(!JSON.stringify(result).includes('test-secret'));
});

test('invalid, cross-origin, oversized and unknown-word requests never call the provider',async()=>{
  let calls=0;const api=createMeaningApi([word],{fetchImpl:async()=>{calls++;return reply();}});
  for(const req of [request({id:999,answer:'含义'}),request({id:2,answer:' '}),request({id:2,answer:'字'.repeat(201)}),request({id:2,answer:'含义'},{Origin:'https://evil.example'}),request({id:2,answer:'含义'},{'Content-Type':'text/plain'})])assert.ok((await api(req,env)).status>=400);
  assert.equal(calls,0);
});

test('missing key and upstream failures return safe errors instead of manufactured grades',async()=>{
  let api=createMeaningApi([word],{fetchImpl:async()=>{throw Error('test-secret');}});
  assert.equal((await api(request({id:2,answer:'含义'}),{})).status,503);
  const res=await api(request({id:2,answer:'含义'}),env);
  assert.equal(res.status,502);assert.ok(!(await res.text()).includes('test-secret'));
  api=createMeaningApi([word],{fetchImpl:async()=>new Response('provider key details',{status:402})});
  assert.equal((await (await api(request({id:2,answer:'含义'}),env)).json()).error,'balance');
});

test('only complete structured model results may be used as a grade',async()=>{
  for(const result of [Response.json({choices:[{finish_reason:'length',message:{content:'{}'}}]}),Response.json({choices:[{finish_reason:'stop',message:{content:'not json'}}]}),reply('perfect'),reply('correct','')]){
    const api=createMeaningApi([word],{fetchImpl:async()=>result});
    assert.equal((await api(request({id:2,answer:'含义'}),env)).status,502);
  }
  const api=createMeaningApi([word],{fetchImpl:async()=>reply('uncertain','表述太笼统，暂时无法确定。')});
  const result=await (await api(request({id:2,answer:'很好'}),env)).json();
  assert.equal(result.status,'unmatched');assert.equal(result.verdict,'uncertain');
});

test('literal answers stay local and unfamiliar paraphrases use AI',async()=>{
  let calls=0;const fetchImpl=async()=>{calls++;return Response.json({status:'correct',source:'ai',verdict:'correct',reason:'含义一致。',matched:['可以调整'],unmatched:[]});};
  assert.equal((await assessWithAI(word,'灵活',{fetchImpl})).source,'local');
  assert.equal(calls,0);
  assert.equal((await assessWithAI(word,'可以调整',{fetchImpl})).source,'ai');assert.equal(calls,1);
});

test('AI failure falls back honestly and cancellation must not record an answer',async()=>{
  const result=await assessWithAI(word,'可以调整',{fetchImpl:async()=>{throw Error('offline');}});
  assert.equal(result.source,'local');assert.ok(result.fallback);
  const controller=new AbortController();controller.abort();
  await assert.rejects(assessWithAI(word,'可以调整',{signal:controller.signal}),{name:'AbortError'});
});

test('abandoning a request cancels the provider call and releases the caller slot',async()=>{
  let started,upstreamSignal;const ready=new Promise(resolve=>{started=resolve;});
  const api=createMeaningApi([word],{fetchImpl:async(url,{signal})=>{upstreamSignal=signal;started();await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));}});
  const controller=new AbortController();
  const req=new Request(request({id:2,answer:'可以调整'}),{signal:controller.signal});
  const pending=api(req,env);await ready;controller.abort();
  assert.equal((await pending).status,502);assert.ok(upstreamSignal.aborted);
});

test('AI-approved paraphrases persist with explanation while hinted attempts stay assisted',()=>{
  for(const hinted of [false,true]){
    const state=emptyState();state.active=createSession([2],{mode:'recall',feedback:'practice'});state.active.current.hinted=hinted;
    const meaningCheck={status:'correct',source:'ai',verdict:'correct',reason:'表达了可变通的含义。',matched:['能根据情况调整'],unmatched:[]};
    answerSession(state,word,'能根据情况调整',{meaningCheck});
    assert.equal(state.history[0].outcome,hinted?'assisted':'correct');
    const saved=validateBackup(JSON.parse(JSON.stringify(state)),new Set([2]));
    assert.equal(saved.history[0].meaningCheck.reason,meaningCheck.reason);
    saved.history[0].meaningCheck.verdict='incorrect';assert.throws(()=>validateBackup(saved,new Set([2])));
  }
});

test('AI feedback escapes model text and labels uncertainty separately from errors',()=>{
  const html=meaningFeedback(word,{answer:'很好',meaningCheck:{status:'unmatched',source:'ai',verdict:'uncertain',reason:'<script>示例</script>',matched:[],unmatched:['很好']}});
  assert.ok(html.includes('暂时无法确认'));assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));
});

test('caller concurrency and request rate are bounded without blocking other users',async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const api=createMeaningApi([word],{fetchImpl:async()=>{await gate;return reply();}});
  const pending=api(request({id:2,answer:'可以调整'}),env,'one');
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal((await api(request({id:2,answer:'可以调整'}),env,'one')).status,429);
  release();assert.equal((await pending).status,200);
  const limited=createMeaningApi([word],{fetchImpl:async()=>reply()});
  for(let n=0;n<30;n++)assert.equal((await limited(request({id:2,answer:'可以调整'}),env,'one')).status,200);
  assert.equal((await limited(request({id:2,answer:'可以调整'}),env,'one')).status,429);
  assert.equal((await limited(request({id:2,answer:'可以调整'}),env,'two')).status,200);
});
