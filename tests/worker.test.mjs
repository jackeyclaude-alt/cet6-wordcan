import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync} from 'node:fs';

execFileSync(process.execPath,['scripts/build.mjs'],{cwd:new URL('..',import.meta.url)});
const {default:worker}=await import('../dist/server/index.js');

test('published AI API requires platform login while public assets remain available',async()=>{
  assert.equal((await worker.fetch(new Request('https://site.example/api/ai-status'),{})).status,401);
  const status=await worker.fetch(new Request('https://site.example/api/ai-status',{headers:{'oai-authenticated-user-id':'test-owner'}}),{});
  assert.deepEqual(await status.json(),{configured:false,provider:'DeepSeek',model:'deepseek-flash'});
  let url;const asset=await worker.fetch(new Request('https://site.example/index.html'),{ASSETS:{fetch:request=>{url=request.url;return new Response('page');}}});
  assert.equal(await asset.text(),'page');assert.equal(url,'https://site.example/index.html');
});

test('build separates server code and copies only intended public assets',()=>{
  assert.ok(existsSync(new URL('../dist/client/audio/2.mp3',import.meta.url)));
  assert.ok(!existsSync(new URL('../dist/client/.env',import.meta.url)));
  assert.ok(!existsSync(new URL('../dist/client/server',import.meta.url)));
  assert.ok(!readFileSync(new URL('../dist/client/app.js',import.meta.url),'utf8').includes('DEEPSEEK_API_KEY'));
});
