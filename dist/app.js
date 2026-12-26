import {emptyState,parseRange,grade,createSession,answerSession,nextQuestion,dueIds,dailyReviewPlan,DEFAULT_REVIEW_LIMIT,effectiveDue,validateBackup,diffLetters,dayKey,MODES,switchQuestionMode} from './core.js';
import {escapeHtml as e,icon,modeNames,outcomeNames,outcomeBadge,button,patchDom,patchHtml,glideTo} from './ui.js';
import {speak,stopSpeech,voices} from './speech.js';
import {assessMeaning,recallAid,referenceMeaning} from './meaning.js';
import {assessWithAI} from './ai-meaning.js';
import {recallReference,memoryCard,meaningFeedback} from './recall-ui.js';
import {getFxSettings,setFxSettings,celebrateAnswer,celebrateCompletion,settleCelebration,rehearseCelebration} from './celebrate.js';
import {mountShowcase,unmountShowcase,wordCanShowcase,triggerActiveCanPortal} from './showcase.js';

const STORE='cet6-wordspace-v1';
const app=document.querySelector('#app');
let data,words,byId,validIds,state,recallById=new Map();
let view=location.hash.slice(1)||'home';
let manual=new Set(),search='',libraryFilter='all',page=0;
let toastTimer,storageError='',unreadableBackup='',conflict=false,composing=false;
let speechState='idle',speechError='';
let aiStatus={configured:false},pendingCheck=null;
let uiAnim='',feedbackAnim=false,comboAnim=false,resultAnim='';
let lastCanKey='',portalActive=false,committingPortal=false,portalTimers=[];
let openingSplash,viewSwap=null,homeSerial=0,stageReady=Promise.resolve();
const PORTAL_META={
  dictation:{mark:'LISTEN',title:'听音拼写',accent:'#E86D4E',bg:'#42160C',depth:'#0D0504'},
  meaning:{mark:'SPELL',title:'看义拼写',accent:'#746CFF',bg:'#231B66',depth:'#080716'},
  recall:{mark:'RECALL',title:'词义默写',accent:'#2B9E91',bg:'#0F403A',depth:'#051110'},
  review:{mark:'REVIEW',title:'每日间隔复习',accent:'#EB9647',bg:'#43240A',depth:'#100904'},
  mistakes:{mark:'REMEDY',title:'错词专项本',accent:'#D94F5E',bg:'#451118',depth:'#110507'},
  library:{mark:'VAULT',title:'我的词库',accent:'#8A94A6',bg:'#232732',depth:'#090B0F'},
  settings:{mark:'CONFIG',title:'学习偏好设置',accent:'#C9A87D',bg:'#29282D',depth:'#0B0B0D'}
};
function isReducedMotion(){return typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;}
function showOpeningSplash(){
  if(view!=='home'||isReducedMotion())return;
  const key='cet6-wordcan-splash-seen';
  try{
    if(sessionStorage.getItem(key))return;
    sessionStorage.setItem(key,'1');
  }catch{}

  app.insertAdjacentHTML('beforeend',`<div class="wordcan-splash" role="presentation" aria-hidden="true">
    <div class="wordcan-splash-crest">
      <span class="wordcan-splash-ring"></span>
      <span class="wordcan-splash-glyph">词间</span>
    </div>
    <strong class="wordcan-splash-title">词间 <em lang="en">WordSpace</em></strong>
    <span class="wordcan-splash-sub" lang="en">CET-6 · STARLIGHT ARCHIVE</span>
  </div>`);
  const splash=app.lastElementChild;
  const started=performance.now();
  let timer,raiseCurtain;
  // The cans wait for the curtain, otherwise their entrance would play unseen behind the splash.
  const curtain=new Promise(resolve=>{raiseCurtain=resolve;});
  function dismiss(){
    clearTimeout(timer);
    document.removeEventListener('keydown',skipOnEscape);
    splash.remove();
    const shell=app.querySelector('.studio-shell');
    if(shell)shell.inert=false;
    openingSplash=undefined;
    raiseCurtain();
  }
  function skipOnEscape(event){
    if(event.key!=='Escape')return;
    event.preventDefault();
    dismiss();
  }
  splash.addEventListener('click',dismiss,{once:true});
  document.addEventListener('keydown',skipOnEscape);
  return {
    dismiss,curtain,
    async reveal(stage){
      // Hand over once the 3D stage has its first frame, but never hold a slow device for long.
      await Promise.race([stage,new Promise(resolve=>setTimeout(resolve,1600))]);
      if(!splash.isConnected)return;
      timer=setTimeout(()=>{
        splash.classList.add('is-leaving');
        raiseCurtain();
        timer=setTimeout(dismiss,620);
      },Math.max(0,900-(performance.now()-started)));
    }
  };
}
function clearPortalVeil(){
  portalTimers.forEach(clearTimeout);portalTimers=[];portalActive=false;committingPortal=false;
  if(typeof document==='undefined')return;
  document.querySelectorAll('.wordcan-portal-veil').forEach(el=>el.remove());
  delete document.body.dataset.portalTransition;
}
function runPortalTransition({themeKey='dictation',label='',triggerEl=null,point=null,onCommit}){
  if(typeof document==='undefined'||isReducedMotion()){onCommit();return;}
  if(portalActive)return;
  clearPortalVeil();
  portalActive=true;
  const meta=PORTAL_META[themeKey]??PORTAL_META.dictation;
  const title=label||meta.title;
  const rect=triggerEl?.getBoundingClientRect?.();
  const origin=point??(rect?{x:rect.left+rect.width/2,y:rect.top+rect.height/2}:{x:window.innerWidth/2,y:window.innerHeight*0.48});
  document.body.dataset.portalTransition='active';
  // The 3D can opens first; the glass then spreads from its mouth. Without a 3D can there is nothing to wait for.
  const canMouth=triggerActiveCanPortal(themeKey);
  const opening=canMouth?PORTAL_OPENING:0;

  // Transparent at first, it only keeps a second click from landing on the stage.
  const veil=document.createElement('div');
  veil.className='wordcan-portal-veil';
  veil.dataset.portalTheme=themeKey;
  veil.setAttribute('aria-hidden','true');
  const tints={accent:meta.accent,glow:meta.accent+'80',ring:meta.accent+'d9',body:meta.bg+'e6',shade:meta.depth+'f2'};
  for(const [part,color] of Object.entries(tints))veil.style.setProperty(`--portal-${part}`,color);
  veil.innerHTML=`<i class="portal-haze"></i><i class="portal-lens"></i><i class="portal-bloom"></i><div class="portal-ring"></div><div class="portal-ring portal-ring--echo"></div><div class="portal-crest"><span lang="en">${meta.mark}</span><strong>${e(title)}</strong></div>`;
  document.body.append(veil);

  portalTimers.push(setTimeout(()=>{
    const {x,y}=canMouth?.()??origin;
    const reach=Math.hypot(Math.max(x,window.innerWidth-x),Math.max(y,window.innerHeight-y));
    veil.style.setProperty('--px',`${Math.round(x)}px`);
    veil.style.setProperty('--py',`${Math.round(y)}px`);
    veil.style.setProperty('--portal-scale',(reach/240).toFixed(3)); // the CSS circles have a radius of 240px
    void veil.offsetWidth;
    veil.classList.add('is-expanding');
  },opening));

  portalTimers.push(setTimeout(()=>{
    committingPortal=true;
    try{onCommit();}finally{committingPortal=false;}
    const main=document.querySelector('#main-content');
    main?.classList.add('is-portal-revealing');
    void veil.offsetWidth;
    veil.classList.add('is-exiting');
  },opening+450));

  portalTimers.push(setTimeout(()=>{
    document.querySelector('#main-content')?.classList.remove('is-portal-revealing');
    clearPortalVeil();
  },opening+900));
}
const PORTAL_OPENING=210;
const PAGE_SIZE=30;
const homophones=new Set(['scent','principal','principle','bare','bear','brake','break','serial','cereal','complement','compliment','stationary','stationery','council','counsel','cite','site','sight','sole','soul','flour','flower','weather','whether','waist','waste','male','mail','sale','sail','plain','plane','peace','piece','right','write','weight','wait','role','roll','steel','steal','coarse','course','heal','heel','sew','sow','fare','fair','vain','vein','cell','sell','counsellor','counselor','scene','seen','seize','seas','cease','deer','dear','alter','altar','mineral','miner','minor','profit','prophet','week','weak','meet','meat','whole','hole']);

function toast(message){const el=document.querySelector('#toast');el.textContent=message;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),4200);}
function save(){
  if(conflict||unreadableBackup)return false;
  state.settings.selectedIds=[...manual];
  try{localStorage.setItem(STORE,JSON.stringify(state));storageError='';return true;}
  catch{storageError='浏览器暂时无法保存记录，请到设置导出备份后再关闭页面。';toast(storageError);return false;}
}
function wordAt(id){const w=byId.get(Number(id));return w?{...w,...state.overrides[id],recall:recallById.get(Number(id))}:null;}
function selectIds(){
  const ids=manual.size?[...manual]:parseRange(state.settings.range,1000);
  const due=new Set(dueIds(state));
  return ids.filter(id=>validIds.has(id)).filter(id=>{
    const s=state.stats[id];
    return state.settings.filter==='new'?!s:state.settings.filter==='wrong'?(s?.errors??0)>0:state.settings.filter==='due'?due.has(id):true;
  }).sort((a,b)=>a-b);
}
function selection(){try{return {ids:selectIds(),error:''};}catch(err){return {ids:[],error:err.message};}}
function daily(){return state.history.filter(h=>dayKey(h.at)===dayKey());}
function sessionCombo(session){
  if(!session||session.config.feedback==='exam')return {current:0,best:0};
  let current=0,best=0;
  for(const a of session.answers){
    if(a.outcome==='correct'){current++;if(current>best)best=current;}
    else current=0;
  }
  return {current,best};
}
function statStatus(id){
  const s=state.stats[id];if(!s)return '<span class="status">未练习</span>';
  const m=Object.values(s.modes);
  if(m.some(v=>effectiveDue(v)>0&&effectiveDue(v)<=Date.now()))return '<span class="status warn">待复习</span>';
  if(m.some(v=>v.stage>=3))return '<span class="status good">有维度渐稳</span>';
  return '<span class="status blue">巩固中</span>';
}
function dueText(id){
  const modes=Object.values(state.stats[id]?.modes??{});if(!modes.length)return '尚未练习';
  const due=Math.min(...modes.map(effectiveDue).filter(t=>t>0));
  if(!Number.isFinite(due))return '暂无复习安排';
  if(due<=Date.now())return '现在可复习';
  if(due-Date.now()<60*60000)return `${Math.max(1,Math.ceil((due-Date.now())/60000))} 分钟后`;
  return new Date(due).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})+' 复习';
}
function modeBreakdown(id){return MODES.map(mode=>{const m=state.stats[id]?.modes[mode];return `${modeNames[mode]} ${m?`独立 ${m.correct}/${m.attempts}${mode==='recall'&&m.remembered?` · 旧自评记得 ${m.remembered}`:''}`:'未练'}`;}).map(t=>`<span class="mode-chip">${e(t)}</span>`).join('');}
function modal(title,body,actions=''){
  document.querySelector('dialog')?.remove();
  const dialog=document.createElement('dialog');dialog.className='modal';
  dialog.innerHTML=`<div class="modal-head"><h2>${title}</h2><button type="button" class="icon-button" data-action="close-modal" aria-label="关闭">${icon('close')}</button></div>${body}${actions?`<div class="modal-actions">${actions}</div>`:''}`;
  document.body.append(dialog);dialog.showModal();
  dialog.addEventListener('click',ev=>{if(ev.target===dialog)dialog.close();});
  // Closing is animated in CSS, so the node leaves the page a moment after it stops being open.
  dialog.addEventListener('close',()=>setTimeout(()=>dialog.remove(),isReducedMotion()?0:220),{once:true});
}
function cancelAssessment(){pendingCheck?.controller.abort();pendingCheck=null;}
function enterCanModule(key,target,point){
  if(portalActive||!Object.hasOwn(PORTAL_META,key))return;
  lastCanKey=key;
  const enter=onCommit=>runPortalTransition({themeKey:key,triggerEl:target,point,onCommit});
  if(!MODES.includes(key)){enter(()=>navigate(key));return;}
  if(conflict||unreadableBackup){toast('请先处理页面上方的记录提示。');return;}
  const active=state.active;
  if(active&&!active.done&&!active.config.review&&active.config.mode===key){
    enter(()=>navigate('training'));return;
  }
  const {ids,error}=selection();
  if(error||!ids.length){
    enter(()=>{state.settings.mode=key;save();navigate('practice');toast(error||'当前范围没有符合条件的词，请调整筛选。');});
  }else{
    beginSession(ids,{mode:key},null,enter);
  }
}

const TABS=['home','library','mistakes','settings'];
function travel(from,to){
  if(to==='home')return 'back';
  const a=TABS.indexOf(from),b=TABS.indexOf(to);
  return a>0&&b>0?(b>a?'next':'prev'):'forward';
}
/* Shows the view that is now current. Browsers with View Transitions cross-fade a snapshot of the
   old page into the new one while the nav stays put; others get a short CSS entrance instead.
   The browser calls show() asynchronously, so work that needs the new page belongs in `after`. */
function showView(from,after){
  const show=()=>{
    render();
    document.querySelector('#main-content')?.focus({preventScroll:true});
    window.scrollTo({top:0,behavior:'instant'});
  };
  const plain=from===view||committingPortal||!!openingSplash||document.hidden||isReducedMotion();
  if(plain||!document.startViewTransition){
    show();
    if(!plain)document.querySelector('#main-content')?.classList.add('is-view-entering');
    after?.();
    return;
  }
  const page=document.documentElement;
  page.dataset.nav=travel(from,view);
  const swap=viewSwap=document.startViewTransition(show);
  swap.updateCallbackDone.then(()=>after?.());
  swap.ready.catch(()=>{}); // rejects when a newer navigation overtakes this one
  swap.finished.catch(()=>{}).then(()=>{if(viewSwap===swap){viewSwap=null;delete page.dataset.nav;}});
}
function leaveView(){
  if(!committingPortal)clearPortalVeil();
  settleCelebration();
  cancelAssessment();stopSpeech();speechState='idle';speechError='';
}
function navigate(next,after){
  const from=view;
  leaveView();
  view=next;location.hash=next;
  showView(from,after);
}
function fxToggleButton(){
  const fx=getFxSettings();
  return `<button type="button" class="fx-toggle ${fx.sound?'':'muted-fx'}" data-action="toggle-sound" aria-label="${fx.sound?'关闭庆祝音效':'开启庆祝音效'}" title="${fx.sound?'关闭庆祝音效':'开启庆祝音效'}">${icon(fx.sound?'sound':'soundOff')}<span class="fx-label">${fx.sound?'音效开':'静音'}</span></button>`;
}

function render(){
  if(!state)return;
  if(!['home','practice','review','library','mistakes','settings','training','results'].includes(view))view='home';
  if(view==='training'&&(!state.active||state.active.done))view=state.active?.done?'results':'home';
  if(view==='results'&&!state.active)view='home';
  if(view==='results'&&state.active&&!state.active.done)view='training';
  const wrong=Object.values(state.stats).filter(s=>s.errors>0).length;
  const nav=[['home','home','今日学习'],['library','book','我的词库'],['mistakes','repeat','错词本'],['settings','settings','学习设置']];
  const activeNav=['practice','review','training','results'].includes(view)?'home':view;
  const navLinks=(mobile=false)=>nav.map(([id,ic,label])=>{
    const active=id===activeNav;
    return `<a href="#${id}" class="${mobile?'dock-link':'floating-link'} ${active?'active':''}" ${active?'aria-current="page"':''}>${icon(ic)}<span>${label}</span>${!mobile&&id==='mistakes'&&wrong?`<span class="count">${wrong}</span>`:''}</a>`;
  }).join('');
  const notice=storageError?`<div class="error-box">${e(storageError)}</div>`:'';
  const badBackup=unreadableBackup?'<div class="error-box">已有记录无法读取，为避免覆盖，当前练习不会保存。请在设置下载原始记录后处理。</div>':'';
  const updatedElsewhere=conflict?`<div class="error-box">另一标签页更新了学习记录。请刷新此页后继续，以免覆盖进度。${button('刷新','reload','soft')}</div>`:'';
  const studio=view==='home'?wordCanData():null;
  const content=view==='home'?homeView(studio):view==='practice'?practiceView():view==='review'?reviewView():view==='library'?libraryView():view==='mistakes'?mistakesView():view==='settings'?settingsView():view==='training'?trainingView():resultsView();
  if(view!=='home')openingSplash?.dismiss();
  // The home stage owns its DOM (canvas, gestures), so every visit gets a fresh one instead of a patched one.
  const mainKey=view==='home'?`home-${++homeSerial}`:view;
  const pill='<span class="nav-glider" data-live aria-hidden="true"></span>';
  const shell=`<div class="studio-shell" data-view="${view}" ${openingSplash?'inert':''}>
    <a class="skip-link" href="#main-content" data-action="skip-content">跳到主要内容</a>
    <header class="floating-nav-wrap"><div class="floating-nav">
      <a href="#home" class="floating-brand"><span class="floating-brand-mark">${icon('book')}</span><span class="floating-brand-name">词间</span></a>
      <nav class="floating-links" data-nav-rail aria-label="主要导航">${pill}${navLinks()}</nav>
      <div class="floating-actions"><span class="floating-meta-pill">CET-6</span>${fxToggleButton()}</div>
    </div></header>
    <main class="studio-main" id="main-content" data-key="${mainKey}" tabindex="-1" data-view="${view}">${notice}${badBackup}${updatedElsewhere}${content}</main>
    <nav class="mobile-dock" data-nav-rail aria-label="主要导航">${pill}${navLinks(true)}</nav>
  </div>`;
  const template=document.createElement('template');
  template.innerHTML=shell;
  const current=app.querySelector('.studio-shell'),fresh=template.content.firstElementChild;
  if(current)patchDom(current,fresh);
  else{
    const boot=app.querySelector('.boot');
    if(boot)boot.replaceWith(fresh);else app.append(fresh);
    app.querySelectorAll('[data-nav-rail]').forEach(rail=>navResize?.observe(rail));
  }
  document.documentElement.dataset.view=view;
  placeNavPill();
  document.title=`${view==='training'?'专注练习':view==='results'?'本轮结果':view==='practice'?'练习范围':view==='review'?'每日复习':nav.find(x=>x[0]===activeNav)?.[2]} · 词间`;
  if(view==='training'&&pendingCheck){
    const card=document.querySelector('.question-card');card.setAttribute('aria-busy','true');
    card.querySelectorAll('input,button').forEach(el=>{el.disabled=true;});
    card.insertAdjacentHTML('beforeend','<p class="ai-pending" role="status">DeepSeek 正在复核词义，请稍候…</p>');
  }
  if(view==='training'&&!pendingCheck)requestAnimationFrame(()=>{document.querySelector('#answer, #correction-answer, .feedback h3[tabindex]')?.focus({preventScroll:true});});
  if(view==='training')rehearse();
  if(view==='results'&&resultAnim)countUp(document.querySelector('.result-emblem-center strong'));
  let stageDone;
  if(studio)stageReady=new Promise(resolve=>{stageDone=resolve;});
  if(view==='training'){
    unmountShowcase();
  }else{
    mountShowcase({
      root:app,studio,readReview:()=>wordCanReview(dailyReviewPlan(state)),onStopSpeech:stopSpeech,
      curtain:openingSplash?.curtain,settled:viewSwap?.finished.catch(()=>{}),onStageReady:stageDone,
      onSelectCan:key=>{lastCanKey=key;},onEnter:enterCanModule,
      onSpeak:(word,audio,onStatus)=>{
        speak(word,state.settings,status=>{
          onStatus?.(status);
          if(status==='error')toast('发音暂时不可用，请重试。');
        },audio);
      }
    });
  }
  uiAnim='';feedbackAnim=false;comboAnim=false;resultAnim='';
}

/* The first time Chrome meets a new kind of paint it builds a GPU program and shows no frame until that is done, up to
   0.1 s each time. The answer effects would all meet theirs at the very moment they celebrate. So while the learner
   reads the first question, each of them performs once, too faint to see. */
let rehearsed=false;
async function rehearse(){
  if(rehearsed||isReducedMotion())return;
  rehearsed=true;
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  await pause(900); // the entrance of the page goes first
  rehearseCelebration();
  if(window.innerWidth<=680)return;
  const hall=document.createElement('div');
  hall.className='rehearsal';
  hall.inert=true;
  hall.setAttribute('aria-hidden','true');
  document.body.append(hall);
  // Chrome paints a gradient directly on whole pixels and by way of an image otherwise; the text decides which one it is
  const goldTags=[160,160.4].map(width=>`<div class="celebrate-float milestone" style="left:200px;top:90px;width:${width}px">5 连击</div>`).join('');
  for(const act of [
    `<section class="card question-card is-correct card-celebrate">${AURORA}<div class="feedback correct pop-in"><div class="feedback-head"><div class="feedback-title-wrap">${SEAL}<h3>独立答对</h3></div><span class="button ghost feedback-listen">${icon('sound')} 重听</span></div><div class="graded-entry"><strong class="correct-word" lang="en">word</strong></div></div></section>`,
    `<section class="card question-card is-correct is-milestone card-celebrate">${AURORA}<span class="combo-pill hot pop">${icon('sparkles')} 5 连对</span></section>${goldTags}`,
    `<div class="result-header result-hero-card is-revealing" style="--ring:${RING.toFixed(1)}">${resultEmblem(80)}<div class="result-badges"><span class="achievement-pill">${icon('trophy')} 全对达成</span><span class="achievement-pill teal">${icon('sparkles')} 正确率</span></div></div>`
  ]){
    hall.innerHTML=act;
    await pause(240);
  }
  hall.remove();
}

function placeNavPill(animate=true){
  // Only the two nav rails: the can tags on the home stage place their own pill.
  app.querySelectorAll('[data-nav-rail] .nav-glider').forEach(pill=>glideTo(pill,pill.parentElement.querySelector('.active'),{animate}));
}
const navResize=typeof ResizeObserver==='undefined'?null:new ResizeObserver(()=>placeNavPill(false));

// The number climbs with the ring. The markup already holds the final value, so stopping early is still correct.
function countUp(node){
  const end=parseInt(node.textContent,10),started=performance.now();
  if(!end||isReducedMotion())return;
  const step=now=>{
    if(!node.isConnected)return;
    const p=Math.min(1,Math.max(0,(now-started)/1000));
    node.textContent=`${Math.round(end*(1-(1-p)**3))}%`;
    if(p<1)requestAnimationFrame(step);
  };
  node.textContent='0%';
  requestAnimationFrame(step);
}

// Muting changes one icon and one checkbox; it must not rebuild the page or the 3D stage.
function syncSoundSetting(){
  const toggle=app.querySelector('.fx-toggle'),box=app.querySelector('#fx-sound'),sound=getFxSettings().sound;
  if(toggle){
    const next=document.createElement('template');
    next.innerHTML=fxToggleButton();
    patchDom(toggle,next.content.firstElementChild);
  }
  if(box)box.checked=sound;
  app.querySelector('[data-wordcan-stage]')?.dispatchEvent(new CustomEvent('wordcan:sound-change',{detail:sound}));
}

function wordCanEntry(id){
  const word=wordAt(id);
  const aid=recallAid(word);
  return {...word,meaning:referenceMeaning(word),example:aid?.example??'',translation:aid?.translation??'',
    audio:word.word===byId.get(id).word?`./audio/${id}.mp3`:''};
}

function wordCanReview(plan){
  const dueId=plan.remainingDue?plan.items[0].id:dueIds(state)[0];
  return {
    key:'review',mark:'REVIEW',label:'每日间隔复习',icon:'clock',entry:wordCanEntry(dueId??412),
    summary:'到期后再回忆，独立答对会依次延长 1、3、7、14 天间隔。',
    note:`本组到期 ${plan.remainingDue} 词 · 顺延 ${plan.backlog} 词`,
  };
}

function wordCanData(){
  const plan=dailyReviewPlan(state),s=state.settings,{ids}=selection(),n=Math.min(ids.length,s.groupSize);
  const wrongWords=words.filter(w=>(state.stats[w.id]?.errors??0)>0).sort((a,b)=>state.stats[b.id].errors-state.stats[a.id].errors);
  const wrongCount=wrongWords.length,topWrong=wrongWords[0],topWrongErr=topWrong?state.stats[topWrong.id].errors:0;
  const fx=getFxSettings();
  const practice=[
    ['dictation','LISTEN','headphones',647,'先听发音，回想拼写，练就听觉直觉。'],
    ['meaning','SPELL','pen',256,'看中文释义找回拼写，实时标注漏写与多写字母。'],
    ['recall','RECALL','layers',108,'先遮住中文释义自测回忆，再对照真题语境核对。']
  ].map(([key,mark,icon,id,summary])=>({
    key,mark,icon,summary,label:modeNames[key],entry:wordCanEntry(id),
    note:`范围 ${s.range} · 每组 ${n} 词`,
  }));
  const deck=[21,15,66,108,256,412,647,888].map(wordCanEntry);
  const cans=[
    ...practice,
    wordCanReview(plan),
    {
      key:'mistakes',mark:'REMEDY',label:'错词专项本',icon:'repeat',
      entry:wordCanEntry(topWrong?topWrong.id:145),
      summary:wrongCount?`已按历史错误次数排序记录 ${wrongCount} 个词，支持一键专攻复测。`:'练习中答错或遗忘的词会自动汇集到这里，随时专攻巩固。',
      note:wrongCount?`累计 ${wrongCount} 错词 · 最高错 ${topWrongErr} 次`:'暂无历史错词 · 状态满分',
      meta:{wrongCount,topWrongErr},
    },
    {
      key:'library',mark:'VAULT',label:'我的词库',icon:'book',entry:deck[0],
      note:`词库共 ${words.length} 词 · 保留原表编号`,
      summary:'查阅六级词条，试听发音，或勾选想要专练的单词。',
    },
    {
      key:'settings',mark:'CONFIG',label:'学习设置',icon:'settings',entry:wordCanEntry(323),
      note:`每日 ${s.dailyGoal} 词 · 语速 ${s.speed}× · 上限 ${s.reviewLimit??DEFAULT_REVIEW_LIMIT}`,
      summary:'自由调控每日总目标、复习上限、朗读语音速率，并支持 JSON 记录导出备份。',
      meta:{pills:[`目标 ${s.dailyGoal}词`,`上限 ${s.reviewLimit??DEFAULT_REVIEW_LIMIT}词`,`语速 ${s.speed}×`],soundOn:fx.sound},
    }
  ];
  const targetKey=lastCanKey||state.settings.mode;
  return {cans,deck,plan,active:Math.max(0,cans.findIndex(can=>can.key===targetKey))};
}

function moduleHeading(title){
  return `<header class="module-heading"><a href="#home">← 返回词罐</a><h1>${title}</h1></header>`;
}

function homeView(studio){
  const count=new Set(daily().map(h=>h.id)).size;
  return wordCanShowcase(studio,`<aside class="hub-status" aria-label="今日学习">
      <span><span>今日已练 <strong>${count} / ${state.settings.dailyGoal}</strong> 词</span>
        <progress aria-label="今日学习进度" max="${state.settings.dailyGoal}" value="${Math.min(count,state.settings.dailyGoal)}"></progress></span>
      ${state.active&&!state.active.done?button('继续上次练习','resume','soft'):''}
      ${button('待复习 '+studio.plan.remainingDue+' 词','view-review','ghost',studio.plan.remainingDue?'':'hidden')}
      ${button('练习范围','practice-setup','ghost')}
    </aside>`);
}

function reviewView(){
  lastOverview=reviewOverview();
  return `${moduleHeading('每日复习')}<div id="review-overview" tabindex="-1">${lastOverview}</div>`;
}

function reviewOverview(){
  const plan=dailyReviewPlan(state),seen=Object.keys(state.stats).length;
  const active=state.active;
  const resume=active&&!active.done&&active.config.dailyReview===true;
  const pendingWords=resume?active.queue.slice(active.cursor+(active.current.feedback?1:0)).filter(q=>q.phase==='initial').length:0;
  let title,detail,action,label;
  if(resume){
    title='继续上次的复习';
    detail=pendingWords?`本组还有 ${pendingWords} 个词待作答，已保存上次的位置。`:'本组单词已全部作答，可以继续订正、复测或查看结果。';
    action='resume';label='继续复习';
  }else if(plan.items.length){
    title=`今天复习 <strong>${plan.items.length}</strong> 个词`;
    detail=`本组有 ${plan.remainingDue} 个到期词`+(plan.earlyCount?`，另有 ${plan.earlyCount} 个原定明天复习的词提前巩固。`:'，从最早到期的词开始。');
    action='review-due';label='开始今日复习';
  }else{
    title=plan.completed?'今天的复习已完成':seen?'当前没有待复习的词':'从第一组单词开始';
    detail=plan.completed?`今天已复习 ${plan.completed} 个不同的词。`:seen?'下次到期时，复习词单会出现在这里。':'先选一组六级词练习，学过的词会按间隔进入每日复习。';
    action='practice-setup';label=seen?'自选单词练习':'选择练习范围';
  }
  let reviewVisual='';
  if(plan.items.length){
    const previewRows=plan.items.slice(0,3).map(item=>{
      const w=wordAt(item.id);
      if(!w)return '';
      return `<div class="review-queue-row"><div><strong lang="en">${e(w.word)}</strong><span>${e(w.meaning)}</span></div><span class="review-queue-id">#${w.id}</span></div>`;
    }).join('');
    reviewVisual=`<div class="review-visual" aria-hidden="true">
      <div class="review-visual-head"><span>待复习队列预览</span><span class="mono">${plan.items.length} 词</span></div>
      <div class="review-queue-list">${previewRows}</div>
      ${plan.items.length>3?`<div class="review-visual-foot mono">另有 ${plan.items.length-3} 词将在本轮依次复现</div>`:'<div class="review-visual-foot mono">优先按最早到期时间排序</div>'}
    </div>`;
  }else{
    const intervals=[['新学','10m'],['初稳','1d'],['巩固','3d'],['强化','7d'],['长效','14d']];
    reviewVisual=`<div class="review-visual" aria-hidden="true">
      <div class="review-visual-head"><span>间隔记忆节奏</span><span class="mono">上限 ${plan.limit} 词/日</span></div>
      <div class="review-rhythm-steps">${intervals.map(([stepLabel,step],idx)=>`<div class="rhythm-node ${seen>0&&idx===0?'is-active':''}"><strong class="mono">${step}</strong><span>${stepLabel}</span></div>`).join('')}</div>
      <p class="review-visual-foot">独立答对推进间隔，答错自动缩短复测周期。</p>
    </div>`;
  }
  return `<section class="review-hero" aria-labelledby="review-title">
      <div class="review-copy">
        <p class="review-kicker">${icon('calendar')} 每日复习</p>
        <h2 id="review-title">${title}</h2>
        <p class="review-note">${detail}</p>
        <div class="review-actions">${button(label,action,'primary')}${button('每日上限 '+plan.limit+' 词','review-settings','ghost')}</div>
      </div>
      ${reviewVisual}
    </section>
    <section class="bento-grid" aria-label="复习与词库进度">
      <div class="bento-card"><h3 class="title-3">今日已复习</h3><p><strong class="bento-stat">${plan.completed}</strong> <span class="small muted">词</span></p></div>
      <div class="bento-card"><h3 class="title-3">顺延待复习</h3><p><strong class="bento-stat">${plan.backlog}</strong> <span class="small muted">词</span></p></div>
      <div class="bento-card"><h3 class="title-3">累计练过</h3><p><strong class="bento-stat">${seen}</strong> <span class="small muted">/ ${words.length} 词</span></p></div>
    </section>`;
}

function practiceView(){
  const todayCount=new Set(daily().map(h=>h.id)).size;
  const {ids,error}=selection();const s=state.settings,n=Math.min(ids.length,s.groupSize);
  const pending=state.active&&!state.active.done&&!state.active.config.dailyReview;
  const pct=Math.min(100,Math.round(todayCount/s.dailyGoal*100));
  const ringCirc=2*Math.PI*26;
  const ringOffset=ringCirc*(1-pct/100);
  const goalReached=todayCount>=s.dailyGoal;
  return `${moduleHeading('练习范围')}
    <section class="home-workspace-band" aria-label="自选练习">
    ${pending?`<div class="resume-banner"><p><strong>上次的练习还在这里</strong><br>${modeNames[state.active.config.mode]} · 已完成 ${state.active.cursor} / ${state.active.queue.length} 题</p>${button('继续练习','resume','soft')}</div>`:''}
    <div class="home-grid"><section class="card practice-card"><div class="card-heading"><h2>自选练习</h2></div>
      <label class="field-label" for="range-input">这次想练哪些词？</label><div class="range-row"><input class="input mono" id="range-input" name="range" value="${e(s.range)}" placeholder="例如 1-50, 101-120" aria-describedby="range-summary">${button('预览词单','preview')}</div>
      <div class="presets">${['1-50','51-100','101-150'].map(r=>`<button class="preset ${!manual.size&&s.range.trim()===r?'active':''}" data-action="preset" data-value="${r}">${r.replace('-','—')}</button>`).join('')}<button class="preset ${manual.size?'active':''}" data-action="library">${icon('search')} 手动选词</button>${manual.size?`<button class="preset" data-action="clear-manual">取消手选 ${manual.size} 词</button>`:''}</div>
      <div class="range-summary ${error?'error':''}" id="range-summary">${error?e(error):`${manual.size?'手动选择':'原表编号'} · 范围内 ${ids.length} 个符合条件的词，本组练 ${n} 个`}</div>
      <div class="divider"></div><span class="field-label">选择练习方式</span><div class="mode-grid" role="group" aria-label="练习方式">${[['dictation','headphones','听发音，写单词'],['meaning','pen','看释义，想拼写'],['recall','layers','看英文，写词义']].map(([mode,ic,sub])=>`<button class="mode ${s.mode===mode?'selected':''}" data-action="mode" data-value="${mode}" aria-pressed="${s.mode===mode}"><span class="mode-icon-box">${icon(ic)}</span><strong>${modeNames[mode]}</strong><span>${sub}</span></button>`).join('')}</div>
      <div class="option-grid"><label>每组词数<select data-setting="groupSize" aria-label="每组词数">${[10,20,30,50,100,1000].map(n=>`<option value="${n}" ${s.groupSize===n?'selected':''}>${n===1000?'范围内全部':n+' 个单词'}</option>`).join('')}</select></label><label>练习顺序<select data-setting="order" aria-label="练习顺序"><option value="sequential" ${s.order==='sequential'?'selected':''}>原表顺序</option><option value="random" ${s.order==='random'?'selected':''}>随机顺序</option></select></label><label>范围内筛选<select data-setting="filter" aria-label="范围内筛选">${[['all','全部单词'],['new','尚未练习'],['wrong','历史错词'],['due','现在待复习']].map(([v,t])=>`<option value="${v}" ${s.filter===v?'selected':''}>${t}</option>`).join('')}</select></label></div>
      <div class="flex between wrap"><label class="small flex"><input type="checkbox" class="check" id="exam-mode" ${s.feedback==='exam'?'checked':''}>测验模式：整组结束后反馈</label><span class="small muted">${s.mode==='recall'?'中文输入 · 接受常见近义表达':'默认逐题纠错'}</span></div>
      <div class="start-line">${button(`开始练习`,'start','primary full',error||!ids.length?'disabled':'')}<span class="small" id="batch-count">本组 ${n} 词</span></div>
    </section><aside class="home-aside"><div class="stack"><section class="card daily-card ${goalReached?'goal-reached':''}"><div class="card-heading"><h2 class="daily-title">今日总练习量</h2>${icon(goalReached?'sparkles':'chart')}</div><div class="daily-card-body"><div class="daily-progress"><strong>${todayCount}</strong><span>/ ${s.dailyGoal} 词</span></div><div class="goal-ring" aria-hidden="true"><svg viewBox="0 0 64 64"><circle class="goal-ring-bg" cx="32" cy="32" r="26"/><circle class="goal-ring-fg" cx="32" cy="32" r="26" stroke-dasharray="${ringCirc.toFixed(1)}" stroke-dashoffset="${ringOffset.toFixed(1)}"/></svg><span class="goal-ring-pct">${pct}%</span></div></div><div class="track" role="progressbar" aria-label="今日练习进度" aria-valuenow="${Math.min(todayCount,s.dailyGoal)}" aria-valuemin="0" aria-valuemax="${s.dailyGoal}"><span style="--p:${pct/100}"></span></div><p class="small">自选练习和复习合计，同一词只计一次。</p>${goalReached?`<span class="goal-badge">${icon('sparkles')} 今日目标已达成</span>`:''}</section>
      <section class="card"><div class="card-heading"><h2>我的词表</h2>${icon('book')}</div><p>六级 1000 高频词</p><p class="field-help">收录 ${words.length} 个词条，沿用原表编号。</p>${button('浏览词库','library','soft')}</section></div></aside></div>
    </section>`;
}

function libraryView(){
  const all=words.map(w=>wordAt(w.id)).filter(w=>(`${w.id} ${w.word} ${w.meaning}`).toLowerCase().includes(search.toLowerCase())).filter(w=>libraryFilter==='issues'?w.issues.length:libraryFilter==='new'?!state.stats[w.id]:libraryFilter==='selected'?manual.has(w.id):true);
  const pages=Math.max(1,Math.ceil(all.length/PAGE_SIZE));page=Math.min(page,pages-1);const shown=all.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return `<div class="page-head"><div><h1>我的词库</h1><p>${words.length} 个原表词条。保留编号，按照自己的节奏学习。</p></div>${button(icon('info')+' 导入核对','audit','ghost')}</div><div class="card table-card"><div class="toolbar"><div class="search-field">${icon('search')}<input class="input" id="word-search" aria-label="搜索词库" placeholder="搜索单词、中文或原表编号" value="${e(search)}"></div><select id="library-filter" aria-label="词库筛选">${[['all','全部词条'],['new','未练习'],['issues','源文待核对'],['selected','已勾选']].map(([v,t])=>`<option value="${v}" ${libraryFilter===v?'selected':''}>${t}</option>`).join('')}</select>${button('勾选本页','select-page','ghost',`data-ids="${shown.map(w=>w.id).join(',')}"`)}</div><div class="library-results"><div class="table-wrap"><table class="word-table"><thead><tr><th>选词</th><th>编号 / 单词</th><th class="meaning-col">中文释义</th><th class="frequency-col">原表考频</th><th>学习状态</th><th>查看</th></tr></thead><tbody>${shown.map(w=>`<tr><td><input type="checkbox" class="check" data-select="${w.id}" aria-label="选择 ${e(w.word)} 第 ${w.id} 词" ${manual.has(w.id)?'checked':''}></td><td><span class="number">#${String(w.id).padStart(3,'0')}</span> <strong class="word">${e(w.word)}</strong><div class="phonetic">${e(w.phonetic)}</div><div class="mobile-meaning">${e(w.meaning)}</div>${w.issues.length?`<div class="issue">${state.overrides[w.id]?'已手动修正':'源文待核对'}</div>`:''}</td><td class="meaning meaning-col">${e(w.meaning)}</td><td class="frequency-col muted">${w.frequency} 次</td><td>${statStatus(w.id)}</td><td><button class="icon-button" data-action="detail" data-id="${w.id}" aria-label="查看 ${e(w.word)} 详情">${icon('chevron')}</button></td></tr>`).join('')}</tbody></table></div>${!all.length?'<div class="empty"><p>没有符合条件的单词，试试其他搜索或筛选条件。</p></div>':''}<div class="pagination"><span>共 ${all.length} 词 · 第 ${page+1} / ${pages} 页</span><div class="flex">${button('上一页','page-prev','ghost',page===0?'disabled':'')}${button('下一页','page-next','ghost',page>=pages-1?'disabled':'')}</div></div></div></div>${manual.size?`<div class="selection-bar"><span>已选 <strong>${manual.size}</strong> 个词</span><button class="link-button" data-action="clear-manual">清空</button>${button('用这些词练习 '+icon('arrow'),'use-selected','primary')}</div>`:''}`;
}

function mistakesView(){
  const wrong=words.filter(w=>(state.stats[w.id]?.errors??0)>0).sort((a,b)=>state.stats[b.id].errors-state.stats[a.id].errors);
  return `<div class="page-head"><div><h1>错词本</h1><p>留下错误，也记录每一次进步。</p></div>${wrong.length?button('复习历史错词 '+icon('arrow'),'review-wrong','primary'):''}</div>${!wrong.length?`<div class="card empty"><span class="empty-icon">${icon('check')}</span><h2>错词本还是空的</h2><p>练习中答错或自评模糊、忘记的词会自动来到这里。订正后，隔一会儿再想一次。</p>${button('开始一组练习','home','primary')}</div>`:`<div class="note-box" style="margin-bottom:20px">按历史错误次数排序；本入口从全词库练习，每组最多 ${state.settings.groupSize===1000?'全部':state.settings.groupSize} 词。答对后保留历史，不等于仍未掌握。</div><div class="card">${wrong.map(source=>{const w=wordAt(source.id),st=state.stats[w.id],last=[...state.history].reverse().find(h=>h.id===w.id&&['wrong','uncertain','forgot'].includes(h.outcome));return `<div class="result-row"><div><strong>${e(w.word)}</strong> <span class="small muted">#${w.id}</span><p>${e(w.meaning)}</p><div class="stat-breakdown">${modeBreakdown(w.id)}</div></div><div class="result-input"><span class="small muted">${last?.answer?`上次错误：${e(last.answer)}`:e(outcomeNames[last?.outcome]??'')}</span><p>${dueText(w.id)} · ${st.errors} 次错误</p></div><button class="icon-button" data-action="detail" data-id="${w.id}" aria-label="查看 ${e(w.word)}">${icon('chevron')}</button></div>`;}).join('')}</div>`}`;
}

function currentMode(){return state.active?.queue[state.active.cursor]?.mode??state.active?.config.mode;}
// The voice orb: refraction rings plus 24 bars around the rim, each with its own height and tempo.
const SOUND_ORB=`<span class="orb-rings" aria-hidden="true"><i></i><i></i><i></i></span><span class="orb-spectrum" aria-hidden="true">${Array.from({length:24},(_,i)=>`<i style="--i:${i};--peak:${(.42+.58*Math.abs(Math.sin(i*2.4))).toFixed(2)};--beat:${(.5+.36*Math.abs(Math.sin(i*1.7+1))).toFixed(2)}s"></i>`).join('')}</span>`;
const AURORA='<span class="card-aurora" aria-hidden="true"><i></i></span>';
const SEAL='<span class="check-seal" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path class="seal-path" d="m5 12.5 4.2 4.3L19 7"/></svg></span>';
function trainingView(){
  const s=state.active,q=s.queue[s.cursor],w=wordAt(q.id),c=s.current,mode=currentMode(),exam=s.config.feedback==='exam';
  const hasFeedback=!!c.feedback,recall=mode==='recall',aid=recallAid(w);
  const combo=sessionCombo(s);
  const speechLabelHtml=speechState==='playing'?'正在播放… <span class="sound-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>':speechState==='loading'?'正在准备发音…':c.audioPlayed?'可以再次点击重播':'点击播放后，输入你听到的单词';
  let cardTone='';
  if(hasFeedback&&!exam){
    if(c.feedback.outcome==='correct'||c.corrected)cardTone='is-correct';
    else if(c.feedback.outcome==='assisted')cardTone='is-assisted';
    else if(['wrong','forgot','uncertain'].includes(c.feedback.outcome))cardTone='is-wrong';
    if(c.feedback.outcome==='correct'&&combo.current>=5&&combo.current%5===0)cardTone+=' is-milestone';
  }
  let body='';
  if(c.correcting&&!c.corrected){
    body=`<div class="question-title">${recall?'把这个词的意思，再想一次。':'把正确拼写，再想一次。'}</div><p class="muted small">答案已隐藏。订正不计独立答对，后面还会再次复测。</p><div class="${recall?'question-word':'question-hint'}">${e(recall?w.word:w.meaning)}</div><form id="correction-form" class="answer-form"><input id="correction-answer" class="input answer-input ${recall?'meaning-input':''}" aria-label="${recall?'订正中文释义':'订正拼写'}" value="${e(c.correctionInput)}" placeholder="${recall?'用自己的话重写中文释义':'重新输入单词'}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="200"><div class="answer-actions">${button('再看一次答案','show-correction','ghost')}<button class="button primary" type="submit">检查订正</button></div></form>`;
  }else if(!hasFeedback){
    if(mode==='dictation'){
      body=`<button type="button" class="sound-button ${speechState==='playing'?'playing':!c.audioPlayed?'sound-button--ready':''}" data-action="play" aria-label="播放当前单词发音">${SOUND_ORB}${icon('sound')}</button><h2>听一听，这是什么单词？</h2><p class="field-help" id="speech-label">${speechLabelHtml}</p>${homophones.has(w.word.toLowerCase())?`<p class="question-hint">消歧释义：${e(w.meaning)}</p><p class="field-help">此词可能有同音词，释义属于题目信息。</p>`:''}${c.hinted?`<p class="question-hint">${e(w.meaning)}</p>`:''}`;
    }else if(mode==='meaning'){
      body=`<div class="question-title">${e(w.meaning)}</div><p class="muted small">根据原表释义，回忆对应单词</p><p class="field-help">多义或歧义时可查看提示；会单独记录提示使用。</p>`;
    }else{
      body=`<div class="question-word">${e(w.word)}</div><div class="phonetic">${e(w.phonetic)}</div><p class="question-hint">写出一个你记得的中文含义，常见近义表达也可以。</p><p class="field-help">${aiStatus.configured?'复杂表述由 DeepSeek 复核，仅发送当前单词与答案。':'AI 尚未配置，当前使用本地近义词库。'}</p>`;
    }
    body=`<div class="question-prompt">${body}</div>`;
    body+=`<div id="speech-error" class="${speechError?'error-box':'hidden'}">${e(speechError)} ${mode==='dictation'?button('改为看义拼写','switch-meaning','soft'):''}</div>`;
    if(c.revealed)body+=`<div class="reveal-card">${recall?recallReference(w):`<strong class="correct-word">${e(w.word)}</strong><div class="phonetic">${e(w.phonetic)}</div><p class="small">${e(w.meaning)}</p>`}<p class="field-help">已经查看答案，本题最多记为“提示后完成”。</p></div>`;
    if(recall&&c.hinted&&!c.revealed&&aid)body+=`<div class="context-hint"><span class="eyebrow">例句提示 · 已使用提示</span><p lang="en">${e(aid.example)}</p></div>`;
    body+=`<form id="answer-form" class="answer-form"><label for="answer" class="hidden">${recall?'输入中文释义':'输入英文单词'}</label><input id="answer" aria-label="${recall?'输入中文释义':'输入英文单词'}" class="input answer-input ${recall?'meaning-input':''}" value="${e(c.input)}" placeholder="${recall?'输入中文释义，不必逐字照背':'输入英文单词'}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="${recall?200:100}"><div class="answer-actions">${button('跳过','skip','ghost')}<button id="submit-answer" type="submit" class="button primary" ${mode==='dictation'&&!c.audioPlayed?'disabled':''}>${exam?'保存答案':'提交答案'} ${icon('arrow')}</button></div></form><div class="question-tools">${recall?(aid?'<button type="button" data-action="hint">看例句提示</button>':''):mode==='dictation'?'<button type="button" data-action="hint">看中文提示</button>':'<button type="button" data-action="hint">首字母提示</button>'}<button type="button" data-action="reveal">${recall?'查看词义':'查看答案'}</button></div>${c.hinted&&mode==='meaning'?`<p class="field-help">首字母：${e(w.word[0])} · ${w.word.length} 个字符（已使用提示）</p>`:''}`;
  }else{
    const f=c.feedback,need=['wrong','assisted','forgot','uncertain','skipped'].includes(f.outcome);
    if(exam)body+=`<div class="feedback ${feedbackAnim?'pop-in':''}"><h3 tabindex="-1">答案已保存</h3><p class="small muted">完成整组后，统一查看结果。</p></div><div class="answer-form">${button(s.cursor===s.queue.length-1?'查看本轮结果':'下一词 '+icon('arrow'),'next','primary full')}</div>`;
    else{
      const isGood=f.outcome==='correct'||c.corrected;
      const isAssisted=!c.corrected&&f.outcome==='assisted';
      const title=c.corrected?'订正完成':recall&&f.meaningCheck?(f.outcome==='correct'?'词义正确':f.outcome==='assisted'?'提示后完成':f.meaningCheck.status==='partial'?'部分意思接近，还需巩固':'这个表达还需核对'):outcomeNames[f.outcome];
      const seal=isGood||isAssisted?SEAL:'';
      const needsCorrection=need&&!c.corrected;
      const nextLabel=s.cursor===s.queue.length-1?'查看本轮结果':needsCorrection?'稍后再练':'下一词 '+icon('arrow');
      const spellingDiff=!recall&&f.outcome==='wrong'?`
        <p class="small muted" style="margin-top:12px">你的输入：${e(f.answer)}</p>
        <div class="diff" aria-label="拼写差异">${diffLetters(f.answer,w.word).map(x=>`<span class="${x.type}">${e(x.char)}</span>`).join('')}</div>
        <p class="field-help">绿色标出漏写的字母，删除线标出多写的字母。</p>`:'';
      body+=`<div class="feedback ${needsCorrection?'wrong':isGood?'correct':isAssisted?'assisted':''} ${feedbackAnim?'pop-in':''}">
        <div class="feedback-head">
          <div class="feedback-title-wrap">${seal}<h3 tabindex="-1">${title}</h3></div>
          ${button(icon('sound')+' 重听','play','ghost feedback-listen','aria-label="重听当前单词发音"')}
        </div>
        <div class="graded-entry"><strong class="correct-word" lang="en">${e(w.word)}</strong><span class="phonetic">${e(w.phonetic)}</span></div>
        ${recall?recallReference(w)+meaningFeedback(w,f):`<p class="small">${e(w.meaning)}</p>${spellingDiff}`}
        ${q.phase==='retest'?'<p class="field-help">这是本轮复测，保留最初的答题结果。</p>':''}
        ${c.corrected?`<p class="field-help">原作答：${e(outcomeNames[f.outcome])}。订正已记录。</p>`:''}
      </div>
      <div id="speech-error" class="${speechError?'error-box':'hidden'}">${e(speechError)}</div>
      <div class="answer-form"><div class="answer-actions">
        ${needsCorrection?button(recall?'隐藏答案，重写词义':'隐藏答案，重新拼写','correct','primary'):''}
        ${button(nextLabel,'next',needsCorrection?'ghost':'primary full')}
      </div></div>
      ${recall&&need?memoryCard(w):''}`;
    }
  }
  const doneCount=s.cursor+(hasFeedback?1:0);
  return `<div class="training-wrap"><div class="training-top"><div><h1>${modeNames[mode]}</h1></div><div class="training-controls">${!exam&&combo.current>=2?`<span class="combo-pill ${combo.current>=5?'hot':''} ${comboAnim?'pop':''}">${icon(combo.current>=5?'sparkles':'flame')} ${combo.current} 连对</span>`:''}${button(icon('pause')+' 暂停并保存','pause','ghost')}</div></div><div class="flex between small muted"><span>${s.config.label?e(s.config.label):`本组 ${s.ids.length} 个词`} · ${exam?'测验模式':'逐题练习'}</span><span>第 ${s.cursor+1} / ${s.queue.length} 题${s.config.dailyReview&&s.queue.length>s.ids.length?`（含 ${s.queue.length-s.ids.length} 次复测）`: ''}</span></div><div class="training-progress" role="progressbar" aria-label="本轮答题进度" aria-valuemin="0" aria-valuemax="${s.queue.length}" aria-valuenow="${doneCount}"><span style="--p:${(doneCount/s.queue.length).toFixed(4)}"></span></div><section class="card question-card ${cardTone} ${uiAnim}" data-key="${s.id}-${s.cursor}">${AURORA}<div class="question-meta"><span>原表 #${w.id}</span><span>${q.phase==='retest'?'间隔复测':'首次作答'}${c.hinted?' · 已提示':''}</span></div>${body}</section><div class="training-footer"><span class="training-keys"><kbd>Enter</kbd> 提交 / 下一词 · <kbd>Alt</kbd> + <kbd>P</kbd> 重播</span>退出或刷新后，可以从当前题继续。</div></div>`;
}

const RING=2*Math.PI*42;
function resultEmblem(accuracy){
  return `<div class="result-emblem" aria-label="独立正确率 ${accuracy}%"><span class="result-halo" aria-hidden="true"></span><svg class="result-ring-svg" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="result-ring-ink" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4ADE9F"/><stop offset=".55" stop-color="#45D1BE"/><stop offset="1" stop-color="#F6DDB0"/></linearGradient></defs><circle class="result-ring-bg" cx="50" cy="50" r="42"/><circle class="result-ring-fg" cx="50" cy="50" r="42" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${(RING*(1-accuracy/100)).toFixed(1)}"/></svg><div class="result-emblem-center"><strong>${accuracy}%</strong><span>独立正确</span></div></div>`;
}
function resultsView(){
  const s=state.active,first=s.answers.filter(a=>a.phase==='initial'),retests=s.answers.filter(a=>a.phase==='retest');
  const good=first.filter(a=>a.outcome==='correct').length,help=first.filter(a=>a.outcome==='assisted').length,bad=first.filter(a=>['wrong','forgot','uncertain'].includes(a.outcome)).length,skip=first.filter(a=>a.outcome==='skipped').length;
  const recall=first.filter(a=>a.mode==='recall'&&['remembered','uncertain','forgot'].includes(a.outcome)).length;
  const mistakeIds=[...new Set(first.filter(a=>!['correct','remembered'].includes(a.outcome)).map(a=>a.id))];
  const accuracy=first.length?Math.round(good/first.length*100):0;
  const combo=sessionCombo(s);
  const headline=accuracy===100&&first.length>=3?'全对通关，漂亮！':accuracy>=80?'这一组，发挥很稳。':accuracy>=50?'这一组，练完了。':'本轮已完成，继续巩固。';
  return `<div class="training-wrap"><div class="result-header result-hero-card ${resultAnim}" style="--ring:${RING.toFixed(1)}">${resultEmblem(accuracy)}<h1>${headline}</h1><p class="muted small">完成 ${first.length} 个词${retests.length?`，另做了 ${retests.length} 次间隔复测`:''}。${s.config.dailyReview&&dailyReviewPlan(state).backlog?'其余到期词会在以后的复习中优先安排。':''}</p>${(accuracy>=80||combo.best>=3)?`<div class="result-badges">${accuracy===100&&first.length>=2?`<span class="achievement-pill">${icon('trophy')} 全对达成</span>`:accuracy>=80?`<span class="achievement-pill teal">${icon('sparkles')} 正确率 ${accuracy}%</span>`:''}${combo.best>=3?`<span class="achievement-pill">${icon('flame')} 最高连对 ${combo.best} 词</span>`:''}</div>`:''}</div><div class="card"><div class="result-metrics"><div><strong class="blue">${good}</strong><span>首次独立答对</span></div><div><strong>${help}</strong><span>提示后完成</span></div><div><strong style="color:var(--red)">${bad}</strong><span>答错 / 待巩固</span></div><div><strong>${skip}</strong><span>跳过</span></div></div>${recall?`<div class="note-box">旧版词义回忆 ${recall} 词，其中自评记得 ${first.filter(a=>a.outcome==='remembered').length} 词；自评不计入独立拼写正确率。</div>`:''}<div class="flex wrap" style="margin-bottom:24px">${mistakeIds.length?button('只练本轮待巩固词 ('+mistakeIds.length+')','review-session','primary'):''}${button('返回今日学习','home','ghost')}</div><div class="card-heading"><h2>逐词回顾</h2><span class="small muted">统计以首次作答为准</span></div>${first.map(a=>{const w=wordAt(a.id);const again=retests.filter(r=>r.id===a.id);return `<div class="result-row"><div><strong>${e(w.word)}</strong> <span class="small muted">#${w.id}</span>${a.mode==='recall'?recallReference(w):`<p>${e(w.meaning)}</p>`}</div><div class="result-input"><p>${modeNames[a.mode]}${a.answer?` · 你的输入：${e(a.answer)}`:''}</p>${again.length?`<p>复测：${outcomeNames[again.at(-1).outcome]}</p>`:''}<p>${dueText(w.id)}</p></div>${outcomeBadge(a.outcome,a.mode)}${a.mode==='recall'&&!['correct','remembered'].includes(a.outcome)?`<details class="recall-result"><summary>查看释义与记忆方法</summary>${meaningFeedback(w,a)}${memoryCard(w)}</details>`:''}</div>`;}).join('')}</div></div>`;
}

function settingsView(){
  const s=state.settings,vs=voices(),fx=getFxSettings();
  return `<div class="page-head"><div><h1>学习设置</h1><p>让练习适合你的节奏，也照顾好你的学习记录。</p></div></div><div class="settings-grid"><div class="stack"><section class="card"><div class="card-heading"><h2>节奏与发音</h2>${icon('settings')}</div><div class="settings-form"><label>每日复习上限<select data-setting="reviewLimit">${[10,20,30,40,50].map(n=>`<option value="${n}" ${(s.reviewLimit??DEFAULT_REVIEW_LIMIT)===n?'selected':''}>${n} 词</option>`).join('')}</select>${state.active?.config.dailyReview&&!state.active.done?'<span class="field-help">当前复习已排好，更改上限会在下一组生效。</span>':''}</label><label>每日总练习目标（不同单词数）<input class="input" type="number" id="daily-goal" min="1" max="1000" value="${s.dailyGoal}"></label><label>发音速度<select data-setting="speed" aria-label="发音速度">${[0.6,0.75,0.85,1,1.15].map(n=>`<option value="${n}" ${s.speed===n?'selected':''}>${n}× ${n===0.85?' · 推荐':''}</option>`).join('')}</select></label><label>英语语音<select data-setting="voice" aria-label="英语语音"><option value="">内置美式发音 · Microsoft Zira</option>${vs.map(v=>`<option value="${e(v.voiceURI)}" ${s.voice===v.voiceURI?'selected':''}>${e(v.name)} · ${e(v.lang)}${v.localService?' · 设备语音':' · 可能联网'}</option>`).join('')}</select></label><div>${button(icon('sound')+' 试听发音','test-speech','soft')}<p class="field-help">默认使用内置 Microsoft Zira 美式合成发音，首次加载需联网；不是词表配套的真人录音。${vs.length?`也可选用检测到的 ${vs.length} 个设备英语语音。`:'当前未检测到额外设备英语语音。'} 修改英文词头后，发音需要设备语音支持。</p></div></div></section><section class="card"><div class="card-heading"><h2>庆祝动效与反馈</h2>${icon('sparkles')}</div><div class="settings-form"><div class="fx-row"><div class="fx-row-info"><strong>答题成功庆祝动画</strong><span>答对和连击时显示礼花粒子与印章动效</span></div><input type="checkbox" class="check" id="fx-animations" aria-label="答题成功庆祝动画" ${fx.animations?'checked':''}></div><div class="fx-row"><div class="fx-row-info"><strong>庆祝提示音效</strong><span>答对或完成本轮时播放轻柔提示音</span></div><input type="checkbox" class="check" id="fx-sound" aria-label="庆祝提示音效" ${fx.sound?'checked':''}></div><div>${button(icon('sparkles')+' 试看庆祝效果','preview-celebration','soft')}</div></div></section><section class="card"><div class="card-heading"><h2>学习记录与备份</h2>${icon('shield')}</div><p class="small muted">当前浏览器保存 ${state.history.length} 条作答记录。更换设备、浏览器或网址不会自动同步；清理浏览器数据可能删除记录。</p><div class="flex wrap" style="margin-top:20px">${button(icon('download')+' 导出备份','export','primary')}${button(icon('upload')+' 导入备份','import','ghost')}</div><input type="file" id="import-file" accept="application/json,.json" hidden><p class="field-help">导入前会验证内容，并要求确认覆盖。建议先导出当前记录。</p>${unreadableBackup?`<div class="error-box">旧记录无法读取。${button('下载原始记录','export-raw','ghost')}${button('重新初始化','reset-invalid','danger')}</div>`:''}</section></div><div class="stack"><section class="card"><div class="card-heading"><h2>复习是怎样安排的？</h2></div><ol class="help-list"><li>每日复习按本地日期安排，优先复习最早到期的词，超出上限的留到以后。数量不足时，可提前一天巩固已学词。</li><li>同一个词在每日复习中首次作答占一个名额，订正和复测不重复计数。自选练习使用单独的每组词数。</li><li>答错、跳过或使用提示后，约 10 分钟后安排再练。本轮还会穿插一次复测。</li><li>跨天无提示答对，间隔逐步采用 1、3、7、14 天。同一天重复答对和本轮复测不推进阶段。</li><li>听音拼写、看义拼写、词义默写分别保存；词义默写接受参考释义和常见近义表达，旧版自评记录单独保留。</li><li>历史错误不会因为一次答对而消失。“有维度渐稳”表示某个维度达到第 3 阶段，不表示全面掌握。</li></ol><p class="field-help">这是便于开始使用的产品规则，可根据实际学习效果继续调整。</p></section><section class="card"><div class="card-heading"><h2>这份词表</h2><span class="chip">PDF · ${data.source.pages} 页</span></div><p class="small muted">${e(data.source.filename)}</p><div class="audit-row"><span>实际词条</span><strong>${words.length}</strong></div><div class="audit-row"><span>不同词头</span><strong>${new Set(words.map(w=>w.word.toLowerCase())).size}</strong></div><div class="audit-row"><span>原文带疑点</span><strong>${words.filter(w=>w.issues.length).length}</strong></div><p class="field-help">原表缺少编号 677。export、inferior 各出现两次，均按原编号保留。考频仅转录原资料标注。</p><button class="link-button" data-action="audit">查看完整核对说明 ${icon('chevron')}</button></section></div></div>`;
}

function showAudit(){
  modal('词表核对记录',`<p class="small muted">以原 PDF 为准，保留编号、原文和来源页码。</p><div class="audit-list"><p>• 实际 ${words.length} 条，${new Set(words.map(w=>w.word.toLowerCase())).size} 个不同词头；12 页均已解析。</p><p>• 原 PDF 第 8 页编号由 676 跳到 678，第 677 号缺失，未补造。</p><p>• export（79 / 755）、inferior（277 / 620）重复出现，分别保留。</p><p>• ${words.filter(w=>w.issues.length).length} 条含重复、音标或释义疑点，可在词库逐条核对。</p><p>• 原表“考频”只作为原资料信息；未声称是最新官方统计。</p></div><div class="note-box" style="margin-top:17px">例如 #850 deal 的原释义为“理想的；空想的 / 理想”，与词头不对应。原文仍保留在词库，词义默写按 deal 的“交易／协议／处理”练习，并显示核对说明。</div>`,button('查看待核对词条','show-issues','primary'));
}

function showDetail(id){
  const w=wordAt(id),source=byId.get(Number(id));
  modal(`${e(w.word)} <span class="small muted">#${w.id}</span>`,`<div class="detail-grid"><div class="flex between"><span class="phonetic">${e(w.phonetic)}</span>${button(icon('sound')+' 发音','play-word','ghost',`data-id="${w.id}"`)}</div><p>${e(w.meaning)}</p>${w.issues.length?`<div class="issue-banner">${w.issues.map(e).join('<br>')}${state.overrides[id]?'<br>当前展示你的修正，原文仍保留在下方。':''}</div>`:''}<div><span class="field-label">三个维度的记录</span><div class="stat-breakdown">${modeBreakdown(id)}</div><p class="field-help">${dueText(id)} · 历史错误 ${state.stats[id]?.errors??0} 次</p></div><div><span class="field-label">原始内容 · PDF 第 ${w.page} 页</span><div class="source-raw">${e(source.raw)}</div></div></div>`,button('修正词条','edit-word','soft',`data-id="${w.id}"`)+button('关闭','close-modal','ghost'));
}

function editWord(id){
  const w=wordAt(id);
  modal(`修正词条 #${w.id}`,`<form id="edit-form" data-id="${w.id}"><label>英文单词<input class="input" name="word" required value="${e(w.word)}" maxlength="100"></label><label>音标<input class="input" name="phonetic" value="${e(w.phonetic)}" maxlength="300"></label><label>词性与中文释义<textarea name="meaning" required maxlength="2000">${e(w.meaning)}</textarea></label><label>明确可接受的拼写变体（英文逗号分隔）<input class="input" name="variants" value="${e((w.variants??[]).join(', '))}" maxlength="300"></label><p class="field-help">只有明确列出的变体会判对。请核对后填写；原始内容和过去记录会保留。</p><div class="modal-actions">${button('取消','close-modal','ghost')}<button type="submit" class="button primary">保存修正</button></div></form>`);
}

function openPreview(){
  const {ids,error}=selection();if(error){toast(error);return;}
  const selected=ids.map(wordAt);
  modal(`本次范围 · ${selected.length} 个词`,`<p class="small muted" style="margin-bottom:15px">${manual.size?'手动勾选':`原表编号 ${e(state.settings.range)}`} · 按范围内筛选结果展示${ids.includes(676)&&!ids.includes(677)&&ids.includes(678)?'；原表缺 #677':''}。每组最多 ${state.settings.groupSize===1000?'全部':state.settings.groupSize} 词。</p><div class="word-preview">${selected.map(w=>`<div class="preview-word"><div><span>#${w.id}</span> <b>${e(w.word)}</b><p class="small muted">${e(w.meaning)}</p></div></div>`).join('')||'<p class="muted">暂无符合条件的单词。</p>'}</div>`,button('关闭','close-modal','ghost'));
}

function beginSession(ids,config={},reviewItems=null,enter=null){
  if(conflict||unreadableBackup){toast('请先处理页面上方的记录提示。');return;}
  if(!ids.length){toast('没有符合条件的单词，请调整范围或筛选。');return;}
  const proceed=()=>{
    let chosen=[...new Set(ids)].filter(id=>validIds.has(id));
    if(state.settings.order==='random'&&!config.review){for(let i=chosen.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[chosen[i],chosen[j]]=[chosen[j],chosen[i]];}}
    if(!reviewItems)chosen=chosen.slice(0,state.settings.groupSize);
    if(enter)state.settings.mode=config.mode;
    const base={mode:state.settings.mode,feedback:state.settings.feedback,...config};
    state.active=createSession(chosen,base);
    if(reviewItems){
      const modes=new Map(reviewItems.map(item=>[item.id,item.mode]));
      for(const q of state.active.queue)q.mode=modes.get(q.id);
    }else if(config.review){
      for(const q of state.active.queue){
        const modes=Object.entries(state.stats[q.id]?.modes??{}).sort((a,b)=>a[1].due-b[1].due);
        if(modes.length)q.mode=modes[0][0];
      }
    }
    save();document.querySelector('dialog[open]')?.close();navigate('training');
  };
  const start=enter?()=>{document.querySelector('dialog[open]')?.close();enter(proceed);}:proceed;
  if(state.active&&!state.active.done){
    modal('开始新的一组？','<p>上次练习尚未完成。已提交的作答记录会保留，未完成的练习位置将被替换。</p>',button('继续上次练习','resume','ghost')+'<button type="button" id="confirm-new-session" class="button primary">开始新一组</button>');
    document.querySelector('#confirm-new-session').addEventListener('click',start,{once:true});
  }else start();
}

function playWord(id=null){
  const training=view==='training'&&id===null;
  const q=training?state.active.queue[state.active.cursor]:null;
  const w=wordAt(id??q?.id);
  if(!w)return;
  const sessionId=state.active?.id,cursor=state.active?.cursor;
  speak(w.word,state.settings,(status,message)=>{
    if(!training){if(status==='error')toast(message);return;}
    if(view!=='training'||state.active?.id!==sessionId||state.active?.cursor!==cursor)return;
    speechState=status;speechError=status==='error'?message:'';
    const c=state.active.current;
    if(status==='playing'&&currentMode()==='meaning'&&!c.feedback){c.hinted=true;save();}
    if(status==='ended'){c.audioPlayed=true;save();}
    const soundBtn=document.querySelector('.sound-button');
    if(soundBtn){soundBtn.classList.toggle('playing',status==='playing');soundBtn.classList.toggle('sound-button--ready',status!=='playing'&&!c.audioPlayed);}
    const label=document.querySelector('#speech-label');
    if(label){
      if(status==='playing')label.innerHTML='正在播放… <span class="sound-eq" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
      else label.textContent=status==='loading'?'正在准备发音…':status==='ended'?'播放完成，可以输入；点击可重播':'可重新点击播放';
    }
    const errorEl=document.querySelector('#speech-error');
    if(errorEl){errorEl.classList.toggle('hidden',status!=='error');if(status==='error')errorEl.innerHTML=`${e(message)} ${!c.feedback&&currentMode()==='dictation'?button('改为看义拼写','switch-meaning','soft'):''}`;}
    const submit=document.querySelector('#submit-answer');if(submit)submit.disabled=currentMode()==='dictation'&&!c.audioPlayed;
  },w.word===byId.get(w.id).word?`./audio/${w.id}.mp3`:null);
}

async function checkMeaning(word,input){
  const local=assessMeaning(word,input);
  if(['correct','empty'].includes(local.status))return {...local,source:'local'};
  const ticket={session:state.active,current:state.active.current,cursor:state.active.cursor,controller:new AbortController()};
  pendingCheck=ticket;save();render();
  try{
    const check=await assessWithAI(word,input,{signal:ticket.controller.signal,enabled:aiStatus.configured});
    if(pendingCheck!==ticket||state.active!==ticket.session||state.active.current!==ticket.current||state.active.cursor!==ticket.cursor||conflict)return null;
    return check;
  }catch{return null;}
  finally{if(pendingCheck===ticket){pendingCheck=null;if(view==='training')render();}}
}
async function submitAnswer(outcome){
  if(pendingCheck)return;
  if(conflict){toast('请刷新此页后继续。');return;}
  const s=state.active;if(!s||s.done||s.current.feedback)return;
  const mode=currentMode(),word=wordAt(s.queue[s.cursor].id),input=s.current.input;
  if(mode==='dictation'&&!s.current.audioPlayed&&outcome!=='skipped'){toast('先播放单词；若没有声音，可切换到看义拼写。');return;}
  if(mode==='dictation'&&speechError&&outcome==='skipped'){toast('发音故障不会计入答错，请重试或改为看义拼写。');return;}
  let meaningCheck;
  if(mode==='recall'&&!outcome){
    if(!input.trim()){toast('先输入中文释义，或者选择跳过。');return;}
    meaningCheck=await checkMeaning(word,input);if(!meaningCheck)return;
  }
  const result=answerSession(state,word,input,{outcome,meaningCheck});
  if(result==='empty'){toast('先输入单词，或者选择跳过。');return;}
  stopSpeech();speechState='idle';speechError='';save();
  const exam=s.config.feedback==='exam';
  const combo=sessionCombo(s);
  feedbackAnim=true;
  if(!exam&&result==='correct'){
    uiAnim='card-celebrate';comboAnim=combo.current>=2;render();
    celebrateAnswer({level:'correct',combo:combo.current,mode});
  }else if(!exam&&result==='assisted'){
    uiAnim='';render();
    celebrateAnswer({level:'assisted',combo:0,mode});
  }else if(!exam&&['wrong','forgot','uncertain'].includes(result)){
    uiAnim='card-shake';render();
  }else{
    uiAnim='';render();
  }
}
async function submitCorrection(){
  if(pendingCheck||conflict)return;
  const s=state.active;if(!s||s.done||!s.current.correcting)return;
  const w=wordAt(s.queue[s.cursor].id),recall=currentMode()==='recall';
  if(!s.current.correctionInput.trim()){toast('请先输入订正内容。');return;}
  const check=recall?await checkMeaning(w,s.current.correctionInput):{status:grade(w,s.current.correctionInput)};
  if(!check)return;
  if(check.status==='correct'){
    s.current.corrected=true;s.current.correcting=false;save();
    uiAnim='card-celebrate';feedbackAnim=true;render();
    celebrateAnswer({level:'corrected',combo:0,mode:currentMode()});
  }else{
    const card=document.querySelector('.question-card');
    if(card){card.classList.remove('card-shake');void card.offsetWidth;card.classList.add('card-shake');}
    toast(recall?(check.reason??check.fallback??'还未匹配到这个释义，可以再看一次答案。'):'还没拼对，再想想；也可以再看一次答案。');
  }
}

function exportData(raw=false){
  const blob=new Blob([raw?unreadableBackup:JSON.stringify(state,null,2)],{type:'application/json'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`词间-${raw?'原始记录':'学习备份'}-${dayKey()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);toast('备份已下载，请妥善保存。');
}

async function importData(file){
  if(!file)return;
  try{
    if(file.size>25*1024*1024)throw new Error('文件过大，请选择词间导出的 JSON 备份。');
    const imported=validateBackup(JSON.parse(await file.text()),validIds);
    modal('用备份替换当前记录？',`<p>备份包含 ${imported.history.length} 条作答记录。导入后会替换此浏览器的学习进度和设置。</p><p class="field-help">当前有 ${state.history.length} 条记录；建议先导出备份。</p>`,button('取消','close-modal','ghost')+button('先导出当前记录','export','ghost')+'<button class="button primary" id="confirm-import">确认替换</button>');
    document.querySelector('#confirm-import').addEventListener('click',()=>{
      try{localStorage.setItem(STORE,JSON.stringify(imported));}catch{toast('存储空间不足，导入未生效，原记录保留。');return;}
      state=imported;unreadableBackup='';conflict=false;storageError='';manual=new Set(state.settings.selectedIds??[]);document.querySelector('dialog').close();navigate('home');toast('备份已恢复。');
    },{once:true});
  }catch(err){toast(err instanceof SyntaxError?'文件不是有效的 JSON 备份，当前记录未改变。':err.message);}
}

document.addEventListener('click',event=>{
  const target=event.target.closest('[data-action]');if(!target||target.disabled)return;
  const action=target.dataset.action,id=Number(target.dataset.id);
  try{
    if(['home','library','settings','mistakes'].includes(action)){
      if(target.hasAttribute('data-can-portal')&&action!=='home'){
        lastCanKey=action;
        runPortalTransition({themeKey:action,triggerEl:target,onCommit:()=>navigate(action)});
      }else navigate(action);
      return;
    }
    if(action==='skip-content'){event.preventDefault();document.querySelector('#main-content').focus();return;}
    if(action==='view-review'){navigate('review');return;}
    if(action==='close-modal'){document.querySelector('dialog')?.close();return;}
    if(action==='toggle-sound'){const next=setFxSettings({sound:!getFxSettings().sound});syncSoundSetting();toast(next.sound?'已开启庆祝提示音效。':'已静音庆祝提示音效。');return;}
    if(action==='preview-celebration'){celebrateAnswer({level:'correct',combo:5,mode:'dictation',anchorSelector:'.settings-grid .card'});return;}
    if(action==='mode'){state.settings.mode=target.dataset.value;save();render();}
    if(action==='preset'){manual.clear();state.settings.range=target.dataset.value;state.settings.filter='all';save();render();}
    if(action==='preview')openPreview();
    if(action==='audit')showAudit();
    if(action==='detail')showDetail(id);
    if(action==='edit-word')editWord(id);
    if(action==='show-issues'){document.querySelector('dialog')?.close();libraryFilter='issues';search='';page=0;navigate('library');}
    if(action==='clear-manual'){manual.clear();save();render();}
    if(action==='use-selected'){state.settings.filter='all';save();navigate('practice');}
    if(action==='select-page'){target.dataset.ids.split(',').filter(Boolean).forEach(n=>manual.add(Number(n)));save();render();}
    if(action==='page-prev'){page--;render();}
    if(action==='page-next'){page++;render();}
    if(action==='start'){const {ids,error}=selection();if(error)toast(error);else beginSession(ids);}
    if(action==='enter-can-module'){enterCanModule(target.dataset.value,target);return;}
    if(action==='resume'){
      if(target.hasAttribute('data-can-portal')){
        lastCanKey=target.dataset.value||'review';
        runPortalTransition({themeKey:lastCanKey,label:'继续当前复习',triggerEl:target,onCommit:()=>{document.querySelector('dialog[open]')?.close();navigate('training');}});
      }else{document.querySelector('dialog[open]')?.close();navigate('training');}
      return;
    }
    if(action==='pause'){save();navigate('home');toast('练习已暂停，可以随时继续。');}
    if(action==='play')playWord();
    if(action==='play-word')playWord(id);
    if(action==='test-speech')speak('episode',state.settings,(status,message)=>{if(status==='error')toast(message);},'./audio/21.mp3');
    if(action==='review-due'){
      const {items}=dailyReviewPlan(state);
      if(!items.length){render();return;}
      const startReview=()=>beginSession(items.map(item=>item.id),{review:true,dailyReview:true,feedback:'practice',label:'每日复习 · '+items.length+' 词'},items);
      if(target.hasAttribute('data-can-portal')&&!(state.active&&!state.active.done)){
        lastCanKey='review';
        runPortalTransition({themeKey:'review',label:`每日复习 (${items.length} 词)`,triggerEl:target,onCommit:startReview});
      }else startReview();
      return;
    }
    if(action==='practice-setup'){
      if(MODES.includes(target.dataset.value)){state.settings.mode=target.dataset.value;save();}
      navigate('practice');return;
    }
    if(action==='review-settings'){
      const openLimit=()=>navigate('settings',()=>document.querySelector('[data-setting="reviewLimit"]')?.focus());
      if(target.hasAttribute('data-can-portal')){
        lastCanKey='review';
        runPortalTransition({themeKey:'review',label:'配置每日复习上限',triggerEl:target,onCommit:openLimit});
      }else openLimit();
      return;
    }
    if(action==='review-wrong'){
      const wrongIds=Object.keys(state.stats).map(Number).filter(id=>state.stats[id].errors>0).sort((a,b)=>state.stats[b].errors-state.stats[a].errors);
      const goWrong=()=>beginSession(wrongIds,{review:true,feedback:'practice',label:'历史错词复习'});
      if(target.hasAttribute('data-can-portal')&&wrongIds.length&&!(state.active&&!state.active.done)){
        lastCanKey='mistakes';
        runPortalTransition({themeKey:'mistakes',label:`专攻错词 (${wrongIds.length} 词)`,triggerEl:target,onCommit:goWrong});
      }else goWrong();
      return;
    }
    if(action==='review-session')beginSession([...new Set(state.active.answers.filter(a=>a.phase==='initial'&&!['correct','remembered'].includes(a.outcome)).map(a=>a.id))],{feedback:'practice',mode:state.active.config.mode,label:'本轮待巩固词'});
    if(action==='hint'){state.active.current.hinted=true;save();render();}
    if(action==='reveal'){state.active.current.revealed=true;save();render();}
    if(action==='skip')submitAnswer('skipped');
    if(action==='next'){
      if(!state.active.current.feedback)return;
      nextQuestion(state.active);stopSpeech();speechState='idle';speechError='';save();
      if(state.active.done){
        const first=state.active.answers.filter(a=>a.phase==='initial');
        const good=first.filter(a=>a.outcome==='correct').length;
        const accuracy=first.length?Math.round(good/first.length*100):0;
        // Ring first, sparks when it closes.
        resultAnim='is-revealing';
        navigate('results',()=>celebrateCompletion({accuracy,total:first.length,good,delay:880}));
      }else{settleCelebration();uiAnim='card-enter';render();}
    }
    if(action==='correct'){state.active.current.correcting=true;state.active.current.correctionInput='';save();render();}
    if(action==='show-correction'){state.active.current.correcting=false;save();render();}
    if(action==='switch-meaning'&&switchQuestionMode(state.active,'meaning')){stopSpeech();speechError='';speechState='idle';save();render();toast('本题改为看义拼写，发音故障不计错。');}
    if(action==='export')exportData();
    if(action==='export-raw')exportData(true);
    if(action==='import')document.querySelector('#import-file').click();
    if(action==='reload')location.reload();
    if(action==='reset-invalid'){modal('重新初始化学习记录？','<p>请先下载无法读取的原始记录。初始化会替换旧数据，此操作无法撤销。</p>',button('取消','close-modal','ghost')+'<button class="button danger" id="confirm-reset">已保存原始记录，确认初始化</button>');document.querySelector('#confirm-reset').onclick=()=>{unreadableBackup='';state=emptyState();save();document.querySelector('dialog').close();navigate('home');};}
  }catch(err){toast(err.message);}
});

document.addEventListener('input',event=>{
  const el=event.target;
  if(el.id==='range-input'){
    state.settings.range=el.value;manual.clear();save();const {ids,error}=selection();
    const summary=document.querySelector('#range-summary');summary.textContent=error||`原表编号 · 范围内 ${ids.length} 个符合条件的词，本组练 ${Math.min(ids.length,state.settings.groupSize)} 个`;summary.classList.toggle('error',!!error);
    const start=document.querySelector('[data-action="start"]');start.disabled=!!error||!ids.length;
    document.querySelector('#batch-count').textContent=`本组 ${Math.min(ids.length,state.settings.groupSize)} 词`;
  }
  if(el.id==='answer'){state.active.current.input=el.value;save();}
  if(el.id==='correction-answer'){state.active.current.correctionInput=el.value;save();}
  if(el.id==='word-search'){
    search=el.value;page=0;
    const next=document.createElement('template');
    next.innerHTML=libraryView();
    patchDom(app.querySelector('.library-results'),next.content.querySelector('.library-results'));
    app.querySelector('[data-action="select-page"]').dataset.ids=next.content.querySelector('[data-action="select-page"]').dataset.ids;
  }
});

document.addEventListener('change',event=>{
  const el=event.target;
  if(el.dataset.setting){const key=el.dataset.setting;state.settings[key]=['groupSize','speed','reviewLimit'].includes(key)?Number(el.value):el.value;save();render();}
  if(el.id==='exam-mode'){state.settings.feedback=el.checked?'exam':'practice';save();render();}
  if(el.id==='fx-animations'){setFxSettings({animations:el.checked});toast(el.checked?'已开启答题庆祝动画。':'已关闭答题庆祝动画。');}
  if(el.id==='fx-sound'){setFxSettings({sound:el.checked});syncSoundSetting();toast(el.checked?'已开启庆祝提示音效。':'已静音庆祝提示音效。');}
  if(el.id==='library-filter'){libraryFilter=el.value;page=0;render();}
  if(el.dataset.select){const id=Number(el.dataset.select);el.checked?manual.add(id):manual.delete(id);save();render();}
  if(el.id==='daily-goal'){const n=Number(el.value);if(!Number.isInteger(n)||n<1||n>1000){toast('每日目标请填写 1—1000 的整数。');el.value=state.settings.dailyGoal;return;}state.settings.dailyGoal=n;save();render();toast('每日目标已保存。');}
  if(el.id==='import-file')importData(el.files[0]);
});

document.addEventListener('compositionstart',()=>{composing=true;});
document.addEventListener('compositionend',()=>{composing=false;});
document.addEventListener('submit',event=>{
  if(composing){event.preventDefault();return;}
  if(event.target.id==='answer-form'){event.preventDefault();submitAnswer();}
  if(event.target.id==='correction-form'){event.preventDefault();submitCorrection();}
  if(event.target.id==='edit-form'){
    event.preventDefault();const form=new FormData(event.target),id=Number(event.target.dataset.id);
    const word=String(form.get('word')).trim(),meaning=String(form.get('meaning')).trim();
    if(!word||!meaning){toast('单词与释义不能为空。');return;}
    state.overrides[id]={word,meaning,phonetic:String(form.get('phonetic')).trim(),variants:String(form.get('variants')).split(/[,，]/).map(x=>x.trim()).filter(Boolean)};
    save();document.querySelector('dialog').close();render();toast('修正已保存在此浏览器，原文保留。');
  }
});

document.addEventListener('keydown',event=>{
  if(event.isComposing||document.querySelector('dialog[open]'))return;
  if(view==='training'&&event.altKey&&event.code==='KeyP'){event.preventDefault();playWord();}
  if(view==='training'&&event.key==='Enter'&&state.active?.current.feedback&&!state.active.current.correcting){
    if(event.target.closest('button,a,input,textarea,select,[contenteditable="true"]'))return;
    event.preventDefault();
    if(!event.repeat)document.querySelector('[data-action="next"]')?.click();
  }
});
window.addEventListener('hashchange',()=>{
  const next=location.hash.slice(1)||'home',from=view;
  if(next===from)return;
  leaveView();
  view=next;
  showView(from);
});
window.addEventListener('storage',event=>{if(event.key===STORE){clearPortalVeil();cancelAssessment();conflict=true;stopSpeech();render();}});
window.addEventListener('beforeunload',()=>{cancelAssessment();stopSpeech();});
// Let short retries appear even when the learner leaves the home page open.
let lastOverview='';
function refreshVisiblePlan(){
  const overview=document.querySelector('#review-overview');
  if(document.hidden||document.querySelector('dialog[open]'))return;
  if(view==='home'){
    document.querySelector('[data-wordcan-stage]')?.dispatchEvent(new Event('wordcan:review-change'));
    const due=document.querySelector('.hub-status [data-action="view-review"]');
    if(due){
      const count=dailyReviewPlan(state).remainingDue;
      due.hidden=!count;
      due.textContent='待复习 '+count+' 词';
    }
    return;
  }
  if(!overview)return;
  const updated=reviewOverview();
  if(lastOverview===updated)return;
  patchHtml(overview,updated);
  lastOverview=updated;
}
setInterval(refreshVisiblePlan,60000);
document.addEventListener('visibilitychange',refreshVisiblePlan);

// Pressing a hint or the voice orb must not take the caret out of the answer box; on a phone that would fold the keyboard.
document.addEventListener('mousedown',event=>{
  if(document.activeElement?.closest('.answer-form')&&event.target.closest('.question-tools button,.sound-button'))event.preventDefault();
});

// The specular highlight follows the pointer: one listener for the page, at most one write per frame.
const LIT_GLASS='.card,.bento-card,.review-hero,.mode';
let litFrame=0,litPointer=null;
document.addEventListener('pointermove',event=>{
  if(event.pointerType==='touch')return;
  litPointer=event;
  litFrame||=requestAnimationFrame(()=>{
    litFrame=0;
    const panes=[];
    for(let pane=litPointer.target.closest?.(LIT_GLASS);pane;pane=pane.parentElement?.closest(LIT_GLASS))panes.push([pane,pane.getBoundingClientRect()]);
    for(const [pane,box] of panes){
      pane.style.setProperty('--mx',`${Math.round(litPointer.clientX-box.left)}px`);
      pane.style.setProperty('--my',`${Math.round(litPointer.clientY-box.top)}px`);
    }
  });
},{passive:true});
if('speechSynthesis'in window)speechSynthesis.addEventListener('voiceschanged',()=>{if(view==='settings'&&!document.querySelector('dialog'))render();});

async function init(){
  try{
    const [response,recallResponse]=await Promise.all([fetch('./data/words.json'),fetch('./data/recall.json')]);
    if(!response.ok||!recallResponse.ok)throw new Error('词表或记忆例句加载失败，请刷新重试。');
    data=await response.json();words=data.words;byId=new Map(words.map(w=>[w.id,w]));validIds=new Set(byId.keys());
    const recall=await recallResponse.json();
    recallById=new Map(recall.map(a=>[a.id,a]));
    if(recallById.size!==words.length||words.some(w=>!recallAid({...w,recall:recallById.get(w.id)})))throw new Error('记忆例句与词表不一致，请刷新重试。');
    state=emptyState();
    let saved;
    try{saved=localStorage.getItem(STORE);}catch{storageError='当前浏览器不允许保存数据，关闭页面前请导出备份。';}
    if(saved){try{state=validateBackup(JSON.parse(saved),validIds);}catch{unreadableBackup=saved;}}
    manual=new Set(state.settings.selectedIds??[]);
    try{const response=await fetch('./api/ai-status',{signal:AbortSignal.timeout(2000)});if(response.ok){const status=await response.json();aiStatus={configured:status.configured===true};}}catch{}
    render();
    openingSplash?.reveal(stageReady);
  }catch(err){
    openingSplash?.dismiss();
    app.innerHTML=`<div class="boot"><h1>暂时无法打开词表</h1><p>${e(err.message)}</p>${button('重新加载','reload','primary')}</div>`;
  }
}
openingSplash=showOpeningSplash();
init();
