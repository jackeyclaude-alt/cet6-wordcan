import {readFile,writeFile,mkdir,cp,readdir} from 'node:fs/promises';
import path from 'node:path';
import {referenceMeaning} from '../dist/meaning.js';

const root=path.resolve(import.meta.dirname,'..'),dist=path.join(root,'dist');
const words=JSON.parse(await readFile(path.join(dist,'data/words.json'),'utf8')).words;
const aids=new Map(JSON.parse(await readFile(path.join(dist,'data/recall.json'),'utf8')).map(a=>[a.id,a]));
const vocabulary=words.map(w=>({id:w.id,word:w.word,referenceMeaning:referenceMeaning({...w,recall:aids.get(w.id)})}));
await mkdir(path.join(dist,'client'),{recursive:true});
await mkdir(path.join(dist,'server'),{recursive:true});
for(const file of await readdir(dist,{withFileTypes:true})){
  if((file.isFile()&&/\.(html|css|js|svg|woff2)$/.test(file.name))||['data','audio','fonts','vendor'].includes(file.name))await cp(path.join(dist,file.name),path.join(dist,'client',file.name),{recursive:true});
}
// The API is dependency-free; include the same tested implementation in one Worker module.
const api=(await readFile(path.join(root,'server/meaning-api.js'),'utf8')).replace('export function createMeaningApi','function createMeaningApi');
const worker=`${api}\nconst handleMeaning=createMeaningApi(${JSON.stringify(vocabulary)});\nexport default {async fetch(request,env){
  if(new URL(request.url).pathname.startsWith('/api/')){
    const user=request.headers.get('oai-authenticated-user-id');
    if(!user)return Response.json({error:'unauthorized',message:'请先登录网站。'},{status:401,headers:{'Cache-Control':'no-store'}});
    return handleMeaning(request,env,user);
  }
  return env.ASSETS.fetch(request);
}};\n`;
await writeFile(path.join(dist,'server/index.js'),worker);
await writeFile(path.join(dist,'server/wrangler.json'),JSON.stringify({name:'cet6-wordspace',main:'index.js',compatibility_date:'2026-09-24',assets:{directory:'../client',binding:'ASSETS'}},null,2)+'\n');
console.log('Built private AI Worker and vocabulary app assets.');
