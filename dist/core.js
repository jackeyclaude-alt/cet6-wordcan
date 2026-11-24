import {assessMeaning,validMeaningCheck} from './meaning.js';
export const MODES = ['dictation','meaning','recall'];
export const OUTCOMES = ['correct','assisted','wrong','skipped','remembered','uncertain','forgot'];
export const DEFAULT_REVIEW_LIMIT = 20;
const reviewLimits = [10,20,30,40,50];

function localMidnight(time,daysAhead=0){
  const date=new Date(time);
  date.setHours(0,0,0,0);
  date.setDate(date.getDate()+daysAhead);
  return date.getTime();
}

// Old backups stored calendar intervals at the hour of the original answer.
export function effectiveDue(mode){
  return mode.stage>0 && !mode.shortRetry && mode.due>0 ? localMidnight(mode.due) : mode.due;
}
export const dayKey = (time=Date.now()) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

export function emptyState(){
  return {version:1,stats:{},history:[],active:null,overrides:{},
    settings:{range:'1-50',groupSize:20,dailyGoal:40,reviewLimit:DEFAULT_REVIEW_LIMIT,speed:0.85,voice:'',mode:'dictation',order:'sequential',feedback:'practice',filter:'all'}};
}

export function parseRange(text,max){
  const normalized=String(text).trim().replace(/[—–~～至]/g,'-').replace(/[，、；;]/g,',');
  if(!normalized) throw new Error('请输入编号范围，例如 1-50 或 1-20, 51-70。');
  const ids=new Set();
  for(const part of normalized.split(',')){
    const m=part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if(!m) throw new Error('范围格式不正确，请使用 1-50 或 1-20, 51-70。');
    const a=Number(m[1]),b=Number(m[2]??m[1]);
    if(a<1||b>max) throw new Error(`原表编号范围为 1—${max}。`);
    if(a>b) throw new Error('起始编号不能大于结束编号。');
    for(let id=a;id<=b;id++) ids.add(id);
  }
  return [...ids].sort((a,b)=>a-b);
}

export function grade(word,input,assisted=false){
  const answer=input.trim().toLowerCase();
  if(!answer) return 'empty';
  return [word.word,...(word.variants??[])].some(w=>w.toLowerCase()===answer) ? (assisted?'assisted':'correct') : 'wrong';
}

export function applyAttempt(state,event,now=Date.now()){
  const entry={...event,at:now};
  state.history.push(entry);
  const stat=state.stats[event.id]??={errors:0,lastAttempt:0,modes:{}};
  stat.lastAttempt=now;
  const mode=stat.modes[event.mode]??={attempts:0,correct:0,assisted:0,wrong:0,skipped:0,remembered:0,stage:0,independentDays:[],due:0,lastFailure:0};
  mode.attempts++;
  if(['correct','assisted','wrong','skipped','remembered'].includes(event.outcome)) mode[event.outcome]++;
  const failure=['wrong','forgot','uncertain'].includes(event.outcome);
  if(failure){ stat.errors++; mode.lastFailure=now; }
  if(failure||event.outcome==='assisted'||event.outcome==='skipped'){
    mode.stage=0; mode.due=now+10*60000; delete mode.shortRetry;
  }else{
    const key=dayKey(now);
    const newDay=!mode.independentDays.includes(key);
    const failedToday=mode.lastFailure&&dayKey(mode.lastFailure)===key;
    if(newDay&&!failedToday&&event.phase!=='retest'){
      mode.independentDays.push(key); mode.stage=Math.min(4,mode.stage+1);
      mode.due=localMidnight(now,[1,3,7,14][mode.stage-1]);
      delete mode.shortRetry;
    }else if(!mode.due||effectiveDue(mode)<=now){
      mode.due=now+10*60000;
      if(mode.stage>0)mode.shortRetry=true;
    }
  }
  return entry;
}

export function dueIds(state,now=Date.now()){
  return Object.entries(state.stats).filter(([,s])=>Object.values(s.modes).some(m=>m.due>0&&effectiveDue(m)<=now)).map(([id])=>Number(id));
}

export function dailyReviewPlan(state,now=Date.now()){
  const limit=state.settings.reviewLimit??DEFAULT_REVIEW_LIMIT;
  const today=localMidnight(now), tomorrow=localMidnight(now,1);
  const completedIds=new Set();
  for(const event of state.history){
    if(event.dailyReview && event.phase==='initial' && event.at>=today && event.at<tomorrow){
      completedIds.add(event.id);
    }
  }
  const due=[], early=[];
  let dueTotal=0;
  for(const [key,stat] of Object.entries(state.stats)){
    const id=Number(key);
    const modes=Object.entries(stat.modes)
      .filter(([,value])=>value.due>0)
      .map(([mode,value])=>({mode,value,time:effectiveDue(value)}))
      .sort((a,b)=>a.time-b.time);
    const overdue=modes.find(m=>m.time<=now);
    if(overdue)dueTotal++;
    if(completedIds.has(id))continue;
    if(overdue){
      due.push({id,mode:overdue.mode,time:overdue.time});
    }else if(stat.lastAttempt<today){
      const upcoming=modes.find(m=>m.value.stage>0 && !m.value.shortRetry && m.time===tomorrow);
      if(upcoming)early.push({id,mode:upcoming.mode,time:stat.lastAttempt});
    }
  }
  const byTime=(a,b)=>a.time-b.time||a.id-b.id;
  const capacity=Math.max(0,limit-completedIds.size);
  const ready=due.sort(byTime).slice(0,capacity);
  const extra=early.sort(byTime).slice(0,capacity-ready.length);
  // During a saved session, its queue is fixed even if the user changes the next batch size.
  const active=state.active;
  const reserved=new Set(active?.config.dailyReview&&!active.done ? active.ids : ready.map(item=>item.id));
  return {limit,completed:completedIds.size,dueTotal,remainingDue:ready.length,
    earlyCount:extra.length,backlog:due.filter(item=>!reserved.has(item.id)).length,
    items:[...ready,...extra].map(({id,mode})=>({id,mode}))};
}

const blankQuestion=()=>({input:'',hinted:false,revealed:false,feedback:null,correcting:false,corrected:false,correctionInput:''});
export function switchQuestionMode(session,mode){
  if(!session||session.done||session.current.feedback||!MODES.includes(mode))return false;
  session.queue[session.cursor].mode=mode;return true;
}

export function createSession(ids,config){
  return {id:globalThis.crypto?.randomUUID?.()??String(Date.now()),ids:[...ids],config:{...config},
    queue:ids.map(id=>({id,phase:'initial'})),cursor:0,current:blankQuestion(),answers:[],done:false,startedAt:Date.now()};
}

export function answerSession(state,word,input,options={},now=Date.now()){
  const s=state.active;
  if(!s||s.done||s.current.feedback) return;
  const q=s.queue[s.cursor];
  if(q.id!==word.id) throw new Error('当前题目与单词不一致。');
  const mode=q.mode??s.config.mode;
  if(options.meaningCheck&&!validMeaningCheck(options.meaningCheck))throw new Error('词义判分结果不完整，请重新提交。');
  const meaningCheck=mode==='recall'&&!options.outcome?(options.meaningCheck??assessMeaning(word,input)):null;
  const assisted=s.current.hinted||s.current.revealed;
  const outcome=options.outcome??(meaningCheck?(meaningCheck.status==='empty'?'empty':meaningCheck.status==='correct'?(assisted?'assisted':'correct'):'wrong'):grade(word,input,assisted));
  if(outcome==='empty') return 'empty';
  const entry=applyAttempt(state,{id:word.id,mode,outcome,answer:input,phase:q.phase,hinted:assisted,sessionId:s.id,...(s.config.dailyReview?{dailyReview:true}:{}),...(meaningCheck?{meaningCheck}:{})},now);
  s.answers.push(entry); s.current.feedback=entry; s.current.input=input;
  const needsReview=['wrong','assisted','skipped','forgot','uncertain'].includes(outcome);
  if(needsReview&&q.phase==='initial'&&s.config.feedback!=='exam'){
    s.queue.splice(Math.min(s.cursor+4,s.queue.length),0,{id:word.id,phase:'retest',...(q.mode?{mode:q.mode}:{})});
  }
  return outcome;
}

export function nextQuestion(session){
  session.cursor++; session.current=blankQuestion();
  if(session.cursor>=session.queue.length){session.done=true;session.finishedAt=Date.now();}
}

export function diffLetters(input,expected){
  const a=input.trim().toLowerCase(),b=expected.toLowerCase();
  const dp=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
  for(let i=a.length;i>=0;i--) for(let j=b.length;j>=0;j--){
    if(i===a.length)dp[i][j]=b.length-j;
    else if(j===b.length)dp[i][j]=a.length-i;
    else dp[i][j]=a[i]===b[j]?dp[i+1][j+1]:1+Math.min(dp[i+1][j],dp[i][j+1]);
  }
  const out=[];let i=0,j=0;
  while(i<a.length||j<b.length){
    if(a[i]===b[j]&&i<a.length&&j<b.length){out.push({type:'same',char:b[j++]});i++;}
    else if(j<b.length&&(i===a.length||dp[i][j+1]<=dp[i+1][j])) out.push({type:'missing',char:b[j++]});
    else out.push({type:'extra',char:a[i++]});
  }
  return out;
}

export function validateBackup(data,validIds){
  const fail=()=>{throw new Error('备份格式不正确或包含不属于这份词表的数据，现有记录未被覆盖。');};
  const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
  const count=v=>Number.isInteger(v)&&v>=0;
  const time=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
  const id=v=>Number.isInteger(v)&&validIds.has(v);
  const meaningCheck=validMeaningCheck;
  const event=v=>obj(v)&&(v.dailyReview===undefined||typeof v.dailyReview==='boolean')&&id(v.id)&&MODES.includes(v.mode)&&OUTCOMES.includes(v.outcome)&&['initial','retest'].includes(v.phase)&&time(v.at)&&(v.answer===undefined||typeof v.answer==='string')&&(v.meaningCheck===undefined||(v.mode==='recall'&&meaningCheck(v.meaningCheck)));
  if(!obj(data)||data.version!==1||!obj(data.stats)||!Array.isArray(data.history)||!obj(data.settings)||!obj(data.overrides))fail();
  for(const [key,s] of Object.entries(data.stats)){
    if(!id(Number(key))||!obj(s)||!count(s.errors)||!time(s.lastAttempt)||!obj(s.modes))fail();
    for(const [name,m] of Object.entries(s.modes)){
      if(!MODES.includes(name)||!obj(m)||!['attempts','correct','assisted','wrong','skipped','remembered','stage'].every(k=>count(m[k]))||m.stage>4||!time(m.due)||(m.shortRetry!==undefined&&typeof m.shortRetry!=='boolean')||!time(m.lastFailure)||!Array.isArray(m.independentDays)||!m.independentDays.every(d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)))fail();
    }
  }
  if(!data.history.every(event))fail();
  const st=data.settings;
  if(st.reviewLimit!==undefined&&!reviewLimits.includes(st.reviewLimit))fail();
  if(st.selectedIds!==undefined&&(!Array.isArray(st.selectedIds)||!st.selectedIds.every(id)))fail();
  if(typeof st.range!=='string'||!count(st.groupSize)||st.groupSize<1||st.groupSize>1000||!count(st.dailyGoal)||st.dailyGoal<1||st.dailyGoal>1000||typeof st.speed!=='number'||st.speed<0.5||st.speed>1.5||typeof st.voice!=='string'||!MODES.includes(st.mode)||!['sequential','random'].includes(st.order)||!['practice','exam'].includes(st.feedback)||!['all','new','wrong','due'].includes(st.filter))fail();
  for(const [key,v] of Object.entries(data.overrides)){
    if(!id(Number(key))||!obj(v)||!['word','phonetic','meaning'].every(k=>typeof v[k]==='string')||!v.word.trim()||!v.meaning.trim()||(v.variants!==undefined&&(!Array.isArray(v.variants)||!v.variants.every(x=>typeof x==='string'))))fail();
  }
  if(data.active!==null){
    const s=data.active;
    if(!obj(s)||typeof s.id!=='string'||!Array.isArray(s.ids)||!s.ids.length||!s.ids.every(id)||new Set(s.ids).size!==s.ids.length||!obj(s.config)||(s.config.dailyReview!==undefined&&typeof s.config.dailyReview!=='boolean')||!MODES.includes(s.config.mode)||!['practice','exam'].includes(s.config.feedback)||!Array.isArray(s.queue)||!s.queue.length||!s.queue.every(q=>obj(q)&&s.ids.includes(q.id)&&['initial','retest'].includes(q.phase))||!count(s.cursor)||s.cursor>s.queue.length||typeof s.done!=='boolean'||s.done!==(s.cursor===s.queue.length)||!Array.isArray(s.answers)||!s.answers.every(e=>event(e)&&s.ids.includes(e.id)))fail();
    const c=s.current;
    if(!obj(c)||typeof c.input!=='string'||typeof c.correctionInput!=='string'||!['hinted','revealed','correcting','corrected'].every(k=>typeof c[k]==='boolean')||(c.feedback!==null&&!event(c.feedback)))fail();
    if(s.queue.some(q=>q.mode!==undefined&&!MODES.includes(q.mode)))fail();
    if(s.answers.length!==s.cursor+(c.feedback?1:0))fail();
    for(let i=0;i<s.answers.length;i++){
      const q=s.queue[i],a=s.answers[i];
      if(a.id!==q.id||a.phase!==q.phase||a.mode!==(q.mode??s.config.mode))fail();
    }
    if(c.feedback){
      const q=s.queue[s.cursor],a=s.answers.at(-1);
      if(!q||c.feedback.id!==q.id||c.feedback.phase!==q.phase||c.feedback.mode!==(q.mode??s.config.mode)||c.feedback.at!==a.at||c.feedback.outcome!==a.outcome)fail();
    }
  }
  return data;
}
