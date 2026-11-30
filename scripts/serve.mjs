import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {existsSync} from 'node:fs';
import {createMeaningApi} from '../server/meaning-api.js';
import {referenceMeaning} from '../dist/meaning.js';
const envFile=path.resolve(import.meta.dirname,'../.env');
if(existsSync(envFile))process.loadEnvFile(envFile);
const root=path.resolve(import.meta.dirname,'../dist');
const words=JSON.parse(await readFile(path.join(root,'data/words.json'),'utf8')).words;
const aids=new Map(JSON.parse(await readFile(path.join(root,'data/recall.json'),'utf8')).map(a=>[a.id,a]));
const api=createMeaningApi(words.map(w=>({...w,referenceMeaning:referenceMeaning({...w,recall:aids.get(w.id)})})));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.mp3':'audio/mpeg'};
const server=http.createServer(async(req,res)=>{
  try{
    if(!['localhost:4173','127.0.0.1:4173'].includes(req.headers.host)){res.writeHead(403).end();return;}
    const url=new URL(req.url,`http://${req.headers.host}`);
    if(url.pathname.startsWith('/api/')){
      let size=0;const chunks=[];
      for await(const chunk of req){size+=chunk.length;if(size>4096){res.writeHead(413).end();return;}chunks.push(chunk);}
      const controller=new AbortController();
      res.on('close',()=>{if(!res.writableEnded)controller.abort();});
      const request=new Request(url,{method:req.method,headers:req.headers,signal:controller.signal,...(!['GET','HEAD'].includes(req.method)?{body:Buffer.concat(chunks)}:{})});
      const response=await api(request,process.env);
      res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));return;
    }
    if(/^\/(?:server|client)(?:\/|$)/.test(decodeURIComponent(url.pathname))){res.writeHead(404).end();return;}
    let file=path.resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
    if(file!==root&&!file.startsWith(root+path.sep)){res.writeHead(403).end();return;}
    if((await stat(file)).isDirectory())file=path.join(file,'index.html');
    const body=await readFile(file);
    res.writeHead(200,{'Content-Type':types[path.extname(file)]??'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});res.end(body);
  }catch{res.writeHead(404).end('Not found');}
});
server.listen(4173,'127.0.0.1',()=>console.log('Local: http://localhost:4173'));
