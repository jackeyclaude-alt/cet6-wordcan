import {emptyState,parseRange,grade,createSession,answerSession,nextQuestion,dueIds,dailyReviewPlan,DEFAULT_REVIEW_LIMIT,effectiveDue,validateBackup,diffLetters,dayKey,MODES,switchQuestionMode} from './core.js';
import {escapeHtml as e,icon,modeNames,outcomeNames,outcomeBadge,button} from './ui.js';
import {speak,stopSpeech,voices} from './speech.js';
import {assessMeaning,recallAid} from './meaning.js';
import {assessWithAI} from './ai-meaning.js';
import {recallReference,memoryCard,meaningFeedback} from './recall-ui.js';
import {getFxSettings,setFxSettings,celebrateAnswer,celebrateCompletion} from './celebrate.js';

const STORE='cet6-wordspace-v1';
const app=document.querySelector('#app');
let data,words,byId,validIds,state,recallById=new Map();
let view=location.hash.slice(1)||'home';
let manual=new Set(),search='',libraryFilter='all',page=0;
let toastTimer,storageError='',unreadableBackup='',conflict=false,composing=false;
let speechState='idle',speechError='';
let aiStatus={configured:false},pendingCheck=null;
let uiAnim='',feedbackAnim=false,comboAnim=false;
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
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
}
function cancelAssessment(){pendingCheck?.controller.abort();pendingCheck=null;}
function navigate(next){cancelAssessment();stopSpeech();speechState='idle';speechError='';view=next;location.hash=next;render();window.scrollTo({top:0,behavior:'instant'});}
function fxToggleButton(){
  const fx=getFxSettings();
  return `<button type="button" class="fx-toggle ${fx.sound?'':'muted-fx'}" data-action="toggle-sound" aria-label="${fx.sound?'关闭庆祝音效':'开启庆祝音效'}" title="${fx.sound?'关闭庆祝音效':'开启庆祝音效'}">${icon(fx.sound?'sound':'soundOff')}<span class="fx-label">${fx.sound?'音效开':'静音'}</span></button>`;
}

function render(){
  if(!state)return;
  if(!['home','library','mistakes','settings','training','results'].includes(view))view='home';
  if(view==='training'&&(!state.active||state.active.done))view=state.active?.done?'results':'home';
  if(view==='results'&&!state.active)view='home';
  if(view==='results'&&state.active&&!state.active.done)view='training';
  const wrong=Object.values(state.stats).filter(s=>s.errors>0).length;
  const seen=Object.keys(state.stats).length;
  const seenPct=words.length?Math.round(seen/words.length*100):0;
  const nav=[['home','home','今日学习'],['library','book','我的词库'],['mistakes','repeat','错词本'],['settings','settings','学习设置']];
  const activeNav=['training','results'].includes(view)?'home':view;
  app.innerHTML=`<div class="shell"><aside class="sidebar"><a href="#home" class="brand"><span class="brand-mark">${icon('book')}</span><div><div class="brand-name">词间</div><div class="brand-sub">WORDSPACE</div></div></a><div class="book-tag"><strong>CET-6</strong> <span class="muted">/ 我的六级词表</span><div class="book-progress"><div class="book-progress-bar"><span style="width:${seenPct}%"></span></div><div class="book-progress-meta"><span>已学 ${seen}</span><span>共 ${words.length} 词</span></div></div></div><div class="nav-label">学习空间</div><nav class="nav" aria-label="主要导航">${nav.map(([id,ic,label])=>`<a href="#${id}" class="${activeNav===id?'active':''}" ${activeNav===id?'aria-current="page"':''}>${icon(ic)}<span>${label}</span>${id==='mistakes'&&wrong?`<span class="count">${wrong}</span>`:''}</a>`).join('')}</nav><div class="sidebar-bottom"><div class="save-note">${icon('shield')}记录保存在此浏览器</div></div></aside><main class="main"><header class="topbar"><span class="location">我的学习空间 <span style="margin:0 4px;color:#9eb3b5">/</span> ${nav.find(x=>x[0]===activeNav)?.[2]}</span><a class="mobile-brand" href="#home">${icon('book')}词间</a><div class="topbar-right">${fxToggleButton()}<span>${new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'})}</span></div></header>${storageError?`<div class="error-box">${e(storageError)}</div>`:''}${unreadableBackup?`<div class="error-box">已有记录无法读取，为避免覆盖，当前练习不会保存。请在设置下载原始记录后处理。</div>`:''}${conflict?`<div class="error-box">另一标签页更新了学习记录。请刷新此页后继续，以免覆盖进度。${button('刷新','reload','soft')}</div>`:''}${view==='home'?homeView():view==='library'?libraryView():view==='mistakes'?mistakesView():view==='settings'?settingsView():view==='training'?trainingView():resultsView()}</main></div>`;
  document.title=`${view==='training'?'专注练习':view==='results'?'本轮结果':nav.find(x=>x[0]===activeNav)?.[2]} · 词间`;
  if(view==='training'&&pendingCheck){
    const card=document.querySelector('.question-card');card.setAttribute('aria-busy','true');
    card.querySelectorAll('input,button').forEach(el=>{el.disabled=true;});
    card.insertAdjacentHTML('beforeend','<p class="ai-pending" role="status">DeepSeek 正在复核词义，请稍候…</p>');
  }
  if(view==='training'&&!pendingCheck)requestAnimationFrame(()=>{document.querySelector('#answer, #correction-answer')?.focus({preventScroll:true});});
  uiAnim='';feedbackAnim=false;comboAnim=false;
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
  return `<section class="review-hero" aria-labelledby="review-title"><div class="review-copy"><p class="review-kicker">${icon('calendar')} 每日复习</p><h1 id="review-title">${title}</h1><p class="review-note">${detail}</p><div class="review-actions">${button(label,action,'primary')}${button('每日上限 '+plan.limit+' 词','review-settings','ghost')}</div></div><div class="review-art" aria-hidden="true"><i></i><i></i><i></i></div></section>
    <div class="progress-strip"><div class="strip-item"><span>今日已复习</span><strong>${plan.completed} <small>词</small></strong></div><div class="strip-item"><span>顺延待复习</span><strong>${plan.backlog} <small>词</small></strong></div><div class="strip-item"><span>累计练过</span><strong>${seen} <small>/ ${words.length}</small></strong></div></div>`;
}

function homeView(){
  const todayCount=new Set(daily().map(h=>h.id)).size;
  const {ids,error}=selection();const s=state.settings,n=Math.min(ids.length,s.groupSize);
  const pending=state.active&&!state.active.done&&!state.active.config.dailyReview;
  const pct=Math.min(100,Math.round(todayCount/s.dailyGoal*100));
  const ringCirc=2*Math.PI*26;
  const ringOffset=ringCirc*(1-pct/100);
  const goalReached=todayCount>=s.dailyGoal;
  lastOverview=reviewOverview();
  return `<div id="review-overview">${lastOverview}</div>
    ${pending?`<div class="resume-banner"><p><strong>上次的练习还在这里</strong><br>${modeNames[state.active.config.mode]} · 已完成 ${state.active.cursor} / ${state.active.queue.length} 题</p>${button('继续练习','resume','soft')}</div>`:''}
    <div class="home-grid"><section class="card practice-card"><div class="card-heading"><h2>自选练习</h2><span class="step-pill">自由组卷</span></div>
      <label class="field-label" for="range-input">这次想练哪些词？</label><div class="range-row"><input class="input mono" id="range-input" name="range" value="${e(s.range)}" placeholder="例如 1-50, 101-120" aria-describedby="range-summary">${button('预览词单','preview')}</div>
      <div class="presets">${['1-50','51-100','101-150'].map(r=>`<button class="preset ${!manual.size&&s.range.trim()===r?'active':''}" data-action="preset" data-value="${r}">${r.replace('-','—')}</button>`).join('')}<button class="preset ${manual.size?'active':''}" data-action="library">${icon('search')} 手动选词</button>${manual.size?`<button class="preset" data-action="clear-manual">取消手选 ${manual.size} 词</button>`:''}</div>
      <div class="range-summary ${error?'error':''}" id="range-summary">${error?e(error):`${manual.size?'手动选择':'原表编号'} · 范围内 ${ids.length} 个符合条件的词，本组练 ${n} 个`}</div>
      <div class="divider"></div><span class="field-label">选择练习方式</span><div class="mode-grid" role="group" aria-label="练习方式">${[['dictation','headphones','听发音，写单词'],['meaning','pen','看释义，想拼写'],['recall','layers','看英文，写词义']].map(([mode,ic,sub])=>`<button class="mode ${s.mode===mode?'selected':''}" data-action="mode" data-value="${mode}" aria-pressed="${s.mode===mode}"><span class="mode-icon-box">${icon(ic)}</span><strong>${modeNames[mode]}</strong><span>${sub}</span></button>`).join('')}</div>
      <div class="option-grid"><label>每组词数<select data-setting="groupSize" aria-label="每组词数">${[10,20,30,50,100,1000].map(n=>`<option value="${n}" ${s.groupSize===n?'selected':''}>${n===1000?'范围内全部':n+' 个单词'}</option>`).join('')}</select></label><label>练习顺序<select data-setting="order" aria-label="练习顺序"><option value="sequential" ${s.order==='sequential'?'selected':''}>原表顺序</option><option value="random" ${s.order==='random'?'selected':''}>随机顺序</option></select></label><label>范围内筛选<select data-setting="filter" aria-label="范围内筛选">${[['all','全部单词'],['new','尚未练习'],['wrong','历史错词'],['due','现在待复习']].map(([v,t])=>`<option value="${v}" ${s.filter===v?'selected':''}>${t}</option>`).join('')}</select></label></div>
      <div class="flex between wrap"><label class="small flex"><input type="checkbox" class="check" id="exam-mode" ${s.feedback==='exam'?'checked':''}>测验模式：整组结束后反馈</label><span class="small muted">${s.mode==='recall'?'中文输入 · 接受常见近义表达':'默认逐题纠错'}</span></div>
      <div class="start-line">${button(`开始练习`,'start','primary full',error||!ids.length?'disabled':'')}<span class="small" id="batch-count">本组 ${n} 词</span></div>
    </section><aside class="home-aside"><div class="stack"><section class="card daily-card ${goalReached?'goal-reached':''}"><div class="card-heading"><h2 class="daily-title">今日总练习量</h2>${icon(goalReached?'sparkles':'chart')}</div><div class="daily-card-body"><div class="daily-progress"><strong>${todayCount}</strong><span>/ ${s.dailyGoal} 词</span></div><div class="goal-ring" aria-hidden="true"><svg viewBox="0 0 64 64"><circle class="goal-ring-bg" cx="32" cy="32" r="26"/><circle class="goal-ring-fg" cx="32" cy="32" r="26" stroke-dasharray="${ringCirc.toFixed(1)}" stroke-dashoffset="${ringOffset.toFixed(1)}"/></svg><span class="goal-ring-pct">${pct}%</span></div></div><div class="track" role="progressbar" aria-label="今日练习进度" aria-valuenow="${Math.min(todayCount,s.dailyGoal)}" aria-valuemin="0" aria-valuemax="${s.dailyGoal}"><span style="width:${pct}%"></span></div><p class="small">自选练习和复习合计，同一词只计一次。</p>${goalReached?`<span class="goal-badge">${icon('sparkles')} 今日目标已达成</span>`:''}</section>
      <section class="card"><div class="card-heading"><h2>我的词表</h2>${icon('book')}</div><p>六级 1000 高频词</p><p class="field-help">收录 ${words.length} 个词条，沿用原表编号。</p>${button('浏览词库','library','soft')}</section></div></aside></div>`;
}

function libraryView(){
  const all=words.map(w=>wordAt(w.id)).filter(w=>(`${w.id} ${w.word} ${w.meaning}`).toLowerCase().includes(search.toLowerCase())).filter(w=>libraryFilter==='issues'?w.issues.length:libraryFilter==='new'?!state.stats[w.id]:libraryFilter==='selected'?manual.has(w.id):true);
  const pages=Math.max(1,Math.ceil(all.length/PAGE_SIZE));page=Math.min(page,pages-1);const shown=all.slice(page*PAGE_SIZE,(page+1)*PAGE_SIZE);
  return `<div class="page-head"><div><h1>我的词库</h1><p>${words.length} 个原表词条。保留编号，按照自己的节奏学习。</p></div>${button(icon('info')+' 导入核对','audit','ghost')}</div><div class="card table-card"><div class="toolbar"><div class="search-field">${icon('search')}<input class="input" id="word-search" aria-label="搜索词库" placeholder="搜索单词、中文或原表编号" value="${e(search)}"></div><select id="library-filter" aria-label="词库筛选">${[['all','全部词条'],['new','未练习'],['issues','源文待核对'],['selected','已勾选']].map(([v,t])=>`<option value="${v}" ${libraryFilter===v?'selected':''}>${t}</option>`).join('')}</select>${button('勾选本页','select-page','ghost',`data-ids="${shown.map(w=>w.id).join(',')}"`)}</div><div class="table-wrap"><table class="word-table"><thead><tr><th>选词</th><th>编号 / 单词</th><th class="meaning-col">中文释义</th><th class="frequency-col">原表考频</th><th>学习状态</th><th>查看</th></tr></thead><tbody>${shown.map(w=>`<tr><td><input type="checkbox" class="check" data-select="${w.id}" aria-label="选择 ${e(w.word)} 第 ${w.id} 词" ${manual.has(w.id)?'checked':''}></td><td><span class="number">#${String(w.id).padStart(3,'0')}</span> <strong class="word">${e(w.word)}</strong><div class="phonetic">${e(w.phonetic)}</div>${w.issues.length?`<div class="issue">${state.overrides[w.id]?'已手动修正':'源文待核对'}</div>`:''}</td><td class="meaning meaning-col">${e(w.meaning)}</td><td class="frequency-col muted">${w.frequency} 次</td><td>${statStatus(w.id)}</td><td><button class="icon-button" data-action="detail" data-id="${w.id}" aria-label="查看 ${e(w.word)} 详情">${icon('chevron')}</button></td></tr>`).join('')}</tbody></table></div>${!all.length?'<div class="empty"><p>没有符合条件的单词，试试其他搜索或筛选条件。</p></div>':''}<div class="pagination"><span>共 ${all.length} 词 · 第 ${page+1} / ${pages} 页</span><div class="flex">${button('上一页','page-prev','ghost',page===0?'disabled':'')}${button('下一页','page-next','ghost',page>=pages-1?'disabled':'')}</div></div></div>${manual.size?`<div class="selection-bar"><span>已选 <strong>${manual.size}</strong> 个词</span><button class="link-button" data-action="clear-manual">清空</button>${button('用这些词练习 '+icon('arrow'),'use-selected','primary')}</div>`:''}`;
}

function mistakesView(){
  const wrong=words.filter(w=>(state.stats[w.id]?.errors??0)>0).sort((a,b)=>state.stats[b.id].errors-state.stats[a.id].errors);
  return `<div class="page-head"><div><h1>错词本</h1><p>留下错误，也记录每一次进步。</p></div>${wrong.length?button('复习历史错词 '+icon('arrow'),'review-wrong','primary'):''}</div>${!wrong.length?`<div class="card empty"><span class="empty-icon">${icon('check')}</span><h2>错词本还是空的</h2><p>练习中答错或自评模糊、忘记的词会自动来到这里。订正后，隔一会儿再想一次。</p>${button('开始一组练习','home','primary')}</div>`:`<div class="note-box" style="margin-bottom:20px">按历史错误次数排序；本入口从全词库练习，每组最多 ${state.settings.groupSize===1000?'全部':state.settings.groupSize} 词。答对后保留历史，不等于仍未掌握。</div><div class="card">${wrong.map(source=>{const w=wordAt(source.id),st=state.stats[w.id],last=[...state.history].reverse().find(h=>h.id===w.id&&['wrong','uncertain','forgot'].includes(h.outcome));return `<div class="result-row"><div><strong>${e(w.word)}</strong> <span class="small muted">#${w.id}</span><p>${e(w.meaning)}</p><div class="stat-breakdown">${modeBreakdown(w.id)}</div></div><div class="result-input"><span class="small muted">${last?.answer?`上次错误：${e(last.answer)}`:e(outcomeNames[last?.outcome]??'')}</span><p>${dueText(w.id)} · ${st.errors} 次错误</p></div><button class="icon-button" data-action="detail" data-id="${w.id}" aria-label="查看 ${e(w.word)}">${icon('chevron')}</button></div>`;}).join('')}</div>`}`;
}

function currentMode(){return state.active?.queue[state.active.cursor]?.mode??state.active?.config.mode;}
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
  }
  let body='';
  if(c.correcting&&!c.corrected){
    body=`<div class="question-title">${recall?'把这个词的意思，再想一次。':'把正确拼写，再想一次。'}</div><p class="muted small">答案已隐藏。订正不计独立答对，后面还会再次复测。</p><div class="${recall?'question-word':'question-hint'}">${e(recall?w.word:w.meaning)}</div><form id="correction-form" class="answer-form"><input id="correction-answer" class="input answer-input ${recall?'meaning-input':''}" aria-label="${recall?'订正中文释义':'订正拼写'}" value="${e(c.correctionInput)}" placeholder="${recall?'用自己的话重写中文释义':'重新输入单词'}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="200"><div class="answer-actions">${button('再看一次答案','show-correction','ghost')}<button class="button primary" type="submit">检查订正</button></div></form>`;
  }else{
    if(mode==='dictation'){
      body=`<button type="button" class="sound-button ${speechState==='playing'?'playing':''}" data-action="play" aria-label="播放当前单词发音">${icon('sound')}</button><h2>听一听，这是什么单词？</h2><p class="field-help" id="speech-label">${speechLabelHtml}</p>${homophones.has(w.word.toLowerCase())?`<p class="question-hint">消歧释义：${e(w.meaning)}</p><p class="field-help">此词可能有同音词，释义属于题目信息。</p>`:''}${c.hinted?`<p class="question-hint">${e(w.meaning)}</p>`:''}`;
    }else if(mode==='meaning'){
      body=`<div class="question-title">${e(w.meaning)}</div><p class="muted small">根据原表释义，回忆对应单词</p><p class="field-help">多义或歧义时可查看提示；会单独记录提示使用。</p>`;
    }else{
      body=`<div class="question-word">${e(w.word)}</div><div class="phonetic">${e(w.phonetic)}</div><p class="question-hint">写出一个你记得的中文含义，常见近义表达也可以。</p><p class="field-help">${aiStatus.configured?'复杂表述由 DeepSeek 复核，仅发送当前单词与答案。':'AI 尚未配置，当前使用本地近义词库。'}</p>`;
    }
    body+=`<div id="speech-error" class="${speechError?'error-box':'hidden'}">${e(speechError)} ${!hasFeedback&&mode==='dictation'?button('改为看义拼写','switch-meaning','soft'):''}</div>`;
    if(c.revealed&&!hasFeedback)body+=`<div class="reveal-card">${recall?recallReference(w):`<strong class="correct-word">${e(w.word)}</strong><div class="phonetic">${e(w.phonetic)}</div><p class="small">${e(w.meaning)}</p>`}<p class="field-help">已经查看答案，本题最多记为“提示后完成”。</p></div>`;
    if(recall&&c.hinted&&!c.revealed&&!hasFeedback&&aid)body+=`<div class="context-hint"><span class="eyebrow">例句提示 · 已使用提示</span><p lang="en">${e(aid.example)}</p></div>`;
    if(!hasFeedback){
      body+=`<form id="answer-form" class="answer-form"><label for="answer" class="hidden">${recall?'输入中文释义':'输入英文单词'}</label><input id="answer" aria-label="${recall?'输入中文释义':'输入英文单词'}" class="input answer-input ${recall?'meaning-input':''}" value="${e(c.input)}" placeholder="${recall?'输入中文释义，不必逐字照背':'输入英文单词'}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="${recall?200:100}"><div class="answer-actions">${button('跳过','skip','ghost')}<button id="submit-answer" type="submit" class="button primary" ${mode==='dictation'&&!c.audioPlayed?'disabled':''}>${exam?'保存答案':'提交答案'} ${icon('arrow')}</button></div></form><div class="question-tools">${recall?(aid?'<button type="button" data-action="hint">看例句提示</button>':''):mode==='dictation'?'<button type="button" data-action="hint">看中文提示</button>':'<button type="button" data-action="hint">首字母提示</button>'}<button type="button" data-action="reveal">${recall?'查看词义':'查看答案'}</button></div>${c.hinted&&mode==='meaning'?`<p class="field-help">首字母：${e(w.word[0])} · ${w.word.length} 个字符（已使用提示）</p>`:''}`;
    }
    if(hasFeedback){
      const f=c.feedback,need=['wrong','assisted','forgot','uncertain','skipped'].includes(f.outcome);
      if(exam)body+=`<div class="feedback ${feedbackAnim?'pop-in':''}"><h3>答案已保存</h3><p class="small muted">完成整组后，统一查看结果。</p></div><div class="answer-form">${button(s.cursor===s.queue.length-1?'查看本轮结果':'下一词 '+icon('arrow'),'next','primary full')}</div>`;
      else{
        const isGood=f.outcome==='correct'||c.corrected;
        const isAssisted=!c.corrected&&f.outcome==='assisted';
        const title=c.corrected?'订正完成':recall&&f.meaningCheck?(f.outcome==='correct'?'词义正确':f.outcome==='assisted'?'提示后完成':f.meaningCheck.status==='partial'?'部分意思接近，还需巩固':'这个表达还需核对'):outcomeNames[f.outcome];
        const seal=isGood||isAssisted?`<span class="check-seal" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path class="seal-path" d="m5 12.5 4.2 4.3L19 7"/></svg></span>`:'';
        body+=`<div class="feedback ${need&&!c.corrected?'wrong':isGood?'correct':isAssisted?'assisted':''} ${feedbackAnim?'pop-in':''}"><div class="feedback-head"><div class="feedback-title-wrap">${seal}<h3>${title}</h3></div>${outcomeBadge(f.outcome,mode)}</div>${recall?recallReference(w)+meaningFeedback(w,f):`<div class="correct-word">${e(w.word)}</div><div class="phonetic">${e(w.phonetic)}</div><p class="small">${e(w.meaning)}</p>${f.outcome==='wrong'?`<p class="small muted" style="margin-top:12px">你的输入：${e(f.answer)}</p><div class="diff" aria-label="拼写差异">${diffLetters(f.answer,w.word).map(x=>`<span class="${x.type}">${e(x.char)}</span>`).join('')}</div><p class="field-help">绿色是缺少的字母，红色划线是多写的字母。</p>`:''}`}${q.phase==='retest'?'<p class="field-help">这是本轮复测，保留最初的答题结果。</p>':''}${c.corrected?'<p class="field-help">已完成订正；这次不计独立答对。</p>':''}</div>${recall&&need?memoryCard(w):''}<div class="answer-form"><div class="answer-actions">${need&&!c.corrected?button(recall?'隐藏答案，重写词义':'隐藏答案，重新拼写','correct','primary'):''}${button(s.cursor===s.queue.length-1?'查看本轮结果':need&&!c.corrected?'稍后再练':'下一词 '+icon('arrow'),'next',need&&!c.corrected?'ghost':'primary full')}</div></div>`;
      }
    }
  }
  const doneCount=s.cursor+(hasFeedback?1:0);
  return `<div class="training-wrap"><div class="training-top"><div><span class="eyebrow">FOCUS SESSION</span><h1 style="margin-top:6px">${modeNames[mode]}</h1></div><div class="training-controls">${!exam&&combo.current>=2?`<span class="combo-pill ${combo.current>=5?'hot':''} ${comboAnim?'pop':''}">${icon(combo.current>=5?'sparkles':'flame')} ${combo.current} 连对</span>`:''}${button(icon('pause')+' 暂停并保存','pause','ghost')}</div></div><div class="flex between small muted"><span>${s.config.label?e(s.config.label):`本组 ${s.ids.length} 个词`} · ${exam?'测验模式':'逐题练习'}</span><span>第 ${s.cursor+1} / ${s.queue.length} 题${s.config.dailyReview&&s.queue.length>s.ids.length?`（含 ${s.queue.length-s.ids.length} 次复测）`: ''}</span></div><div class="training-progress"><span style="width:${doneCount/s.queue.length*100}%"></span></div><section class="card question-card ${cardTone} ${uiAnim}"><div class="question-meta"><span>原表 #${w.id}</span><span>${q.phase==='retest'?'间隔复测':'首次作答'}${c.hinted?' · 已提示':''}</span></div>${body}</section><div class="training-footer"><kbd>Enter</kbd> 提交 / 下一词 <span style="margin:0 10px">·</span><kbd>Alt</kbd> +<kbd>P</kbd> 重播<br>退出或刷新后，可以从当前题继续。</div></div>`;
}

function resultsView(){
  const s=state.active,first=s.answers.filter(a=>a.phase==='initial'),retests=s.answers.filter(a=>a.phase==='retest');
  const good=first.filter(a=>a.outcome==='correct').length,help=first.filter(a=>a.outcome==='assisted').length,bad=first.filter(a=>['wrong','forgot','uncertain'].includes(a.outcome)).length,skip=first.filter(a=>a.outcome==='skipped').length;
  const recall=first.filter(a=>a.mode==='recall'&&['remembered','uncertain','forgot'].includes(a.outcome)).length;
  const mistakeIds=[...new Set(first.filter(a=>!['correct','remembered'].includes(a.outcome)).map(a=>a.id))];
  const accuracy=first.length?Math.round(good/first.length*100):0;
  const combo=sessionCombo(s);
  const ringCirc=2*Math.PI*42;
  const ringOffset=ringCirc*(1-accuracy/100);
  const headline=accuracy===100&&first.length>=3?'全对通关，漂亮！':accuracy>=80?'这一组，发挥很稳。':accuracy>=50?'这一组，练完了。':'本轮已完成，继续巩固。';
  return `<div class="training-wrap"><div class="result-header result-hero-card"><div class="result-emblem" aria-label="独立正确率 ${accuracy}%"><svg class="result-ring-svg" viewBox="0 0 100 100" aria-hidden="true"><circle class="result-ring-bg" cx="50" cy="50" r="42"/><circle class="result-ring-fg" cx="50" cy="50" r="42" stroke-dasharray="${ringCirc.toFixed(1)}" stroke-dashoffset="${ringOffset.toFixed(1)}"/></svg><div class="result-emblem-center"><strong>${accuracy}%</strong><span>独立正确</span></div></div><h1>${headline}</h1><p class="muted small">完成 ${first.length} 个词${retests.length?`，另做了 ${retests.length} 次间隔复测`:''}。${s.config.dailyReview&&dailyReviewPlan(state).backlog?'其余到期词会在以后的复习中优先安排。':''}</p>${(accuracy>=80||combo.best>=3)?`<div class="result-badges">${accuracy===100&&first.length>=2?`<span class="achievement-pill">${icon('trophy')} 全对达成</span>`:accuracy>=80?`<span class="achievement-pill teal">${icon('sparkles')} 正确率 ${accuracy}%</span>`:''}${combo.best>=3?`<span class="achievement-pill">${icon('flame')} 最高连对 ${combo.best} 词</span>`:''}</div>`:''}</div><div class="card"><div class="result-metrics"><div><strong class="blue">${good}</strong><span>首次独立答对</span></div><div><strong>${help}</strong><span>提示后完成</span></div><div><strong style="color:var(--red)">${bad}</strong><span>答错 / 待巩固</span></div><div><strong>${skip}</strong><span>跳过</span></div></div>${recall?`<div class="note-box">旧版词义回忆 ${recall} 词，其中自评记得 ${first.filter(a=>a.outcome==='remembered').length} 词；自评不计入独立拼写正确率。</div>`:''}<div class="flex wrap" style="margin-bottom:24px">${mistakeIds.length?button('只练本轮待巩固词 ('+mistakeIds.length+')','review-session','primary'):''}${button('返回今日学习','home','ghost')}</div><div class="card-heading"><h2>逐词回顾</h2><span class="small muted">统计以首次作答为准</span></div>${first.map(a=>{const w=wordAt(a.id);const again=retests.filter(r=>r.id===a.id);return `<div class="result-row"><div><strong>${e(w.word)}</strong> <span class="small muted">#${w.id}</span>${a.mode==='recall'?recallReference(w):`<p>${e(w.meaning)}</p>`}</div><div class="result-input"><p>${modeNames[a.mode]}${a.answer?` · 你的输入：${e(a.answer)}`:''}</p>${again.length?`<p>复测：${outcomeNames[again.at(-1).outcome]}</p>`:''}<p>${dueText(w.id)}</p></div>${outcomeBadge(a.outcome,a.mode)}${a.mode==='recall'&&!['correct','remembered'].includes(a.outcome)?`<details class="recall-result"><summary>查看释义与记忆方法</summary>${meaningFeedback(w,a)}${memoryCard(w)}</details>`:''}</div>`;}).join('')}</div></div>`;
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

function beginSession(ids,config={},reviewItems=null){
  if(conflict||unreadableBackup){toast('请先处理页面上方的记录提示。');return;}
  if(!ids.length){toast('没有符合条件的单词，请调整范围或筛选。');return;}
  const proceed=()=>{
    let chosen=[...new Set(ids)].filter(id=>validIds.has(id));
    if(state.settings.order==='random'&&!config.review){for(let i=chosen.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[chosen[i],chosen[j]]=[chosen[j],chosen[i]];}}
    if(!reviewItems)chosen=chosen.slice(0,state.settings.groupSize);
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
    save();document.querySelector('dialog')?.close();uiAnim='card-enter';navigate('training');
  };
  if(state.active&&!state.active.done){
    modal('开始新的一组？','<p>上次练习尚未完成。已提交的作答记录会保留，未完成的练习位置将被替换。</p>',button('继续上次练习','resume','ghost')+'<button type="button" id="confirm-new-session" class="button primary">开始新一组</button>');
    document.querySelector('#confirm-new-session').addEventListener('click',proceed,{once:true});
  }else proceed();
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
    document.querySelector('.sound-button')?.classList.toggle('playing',status==='playing');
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
    if(['home','library','settings','mistakes'].includes(action)){navigate(action);return;}
    if(action==='close-modal'){document.querySelector('dialog')?.close();return;}
    if(action==='toggle-sound'){const next=setFxSettings({sound:!getFxSettings().sound});render();toast(next.sound?'已开启庆祝提示音效。':'已静音庆祝提示音效。');return;}
    if(action==='preview-celebration'){celebrateAnswer({level:'correct',combo:5,mode:'dictation',anchorSelector:'.settings-grid .card'});return;}
    if(action==='mode'){state.settings.mode=target.dataset.value;save();render();}
    if(action==='preset'){manual.clear();state.settings.range=target.dataset.value;state.settings.filter='all';save();render();}
    if(action==='preview')openPreview();
    if(action==='audit')showAudit();
    if(action==='detail')showDetail(id);
    if(action==='edit-word')editWord(id);
    if(action==='show-issues'){document.querySelector('dialog')?.close();libraryFilter='issues';search='';page=0;navigate('library');}
    if(action==='clear-manual'){manual.clear();save();render();}
    if(action==='use-selected'){state.settings.filter='all';save();navigate('home');}
    if(action==='select-page'){target.dataset.ids.split(',').filter(Boolean).forEach(n=>manual.add(Number(n)));save();render();}
    if(action==='page-prev'){page--;render();}
    if(action==='page-next'){page++;render();}
    if(action==='start'){const {ids,error}=selection();if(error)toast(error);else beginSession(ids);}
    if(action==='resume'){document.querySelector('dialog')?.close();uiAnim='card-enter';navigate('training');}
    if(action==='pause'){save();navigate('home');toast('练习已暂停，可以随时继续。');}
    if(action==='play')playWord();
    if(action==='play-word')playWord(id);
    if(action==='test-speech')speak('episode',state.settings,(status,message)=>{if(status==='error')toast(message);},'./audio/21.mp3');
    if(action==='review-due'){
      const {items}=dailyReviewPlan(state);
      if(items.length)beginSession(items.map(item=>item.id),{review:true,dailyReview:true,feedback:'practice',label:'每日复习 · '+items.length+' 词'},items);
      else render();
    }
    if(action==='practice-setup'){document.querySelector('#range-input').focus();document.querySelector('.practice-card').scrollIntoView({block:'start'});}
    if(action==='review-settings'){navigate('settings');document.querySelector('[data-setting="reviewLimit"]').focus();}
    if(action==='review-wrong')beginSession(Object.keys(state.stats).map(Number).filter(id=>state.stats[id].errors>0).sort((a,b)=>state.stats[b].errors-state.stats[a].errors),{review:true,feedback:'practice',label:'历史错词复习'});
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
        navigate('results');
        celebrateCompletion({accuracy,total:first.length,good});
      }else{uiAnim='card-enter';render();}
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
    const pos=el.selectionStart;search=el.value;page=0;render();const input=document.querySelector('#word-search');input.focus({preventScroll:true});input.setSelectionRange(pos,pos);
  }
});

document.addEventListener('change',event=>{
  const el=event.target;
  if(el.dataset.setting){const key=el.dataset.setting;state.settings[key]=['groupSize','speed','reviewLimit'].includes(key)?Number(el.value):el.value;save();render();}
  if(el.id==='exam-mode'){state.settings.feedback=el.checked?'exam':'practice';save();render();}
  if(el.id==='fx-animations'){setFxSettings({animations:el.checked});toast(el.checked?'已开启答题庆祝动画。':'已关闭答题庆祝动画。');}
  if(el.id==='fx-sound'){setFxSettings({sound:el.checked});render();toast(el.checked?'已开启庆祝提示音效。':'已静音庆祝提示音效。');}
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
  if(view==='training'&&event.key==='Enter'&&state.active?.current.feedback&&!state.active.current.correcting){event.preventDefault();document.querySelector('[data-action="next"]')?.click();}
});
window.addEventListener('hashchange',()=>{const next=location.hash.slice(1)||'home';if(next!==view){cancelAssessment();view=next;stopSpeech();speechState='idle';speechError='';render();window.scrollTo(0,0);}});
window.addEventListener('storage',event=>{if(event.key===STORE){cancelAssessment();conflict=true;stopSpeech();render();}});
window.addEventListener('beforeunload',()=>{cancelAssessment();stopSpeech();});
// Let short retries appear even when the learner leaves the home page open.
let lastOverview='';
function refreshVisiblePlan(){
  const overview=document.querySelector('#review-overview');
  if(!overview||document.hidden||document.querySelector('dialog'))return;
  const updated=reviewOverview();
  if(lastOverview===updated)return;
  const focused=overview.contains(document.activeElement)?document.activeElement.dataset.action:null;
  overview.innerHTML=updated;
  lastOverview=updated;
  if(focused)overview.querySelector(`[data-action="${focused}"]`)?.focus({preventScroll:true});
}
setInterval(refreshVisiblePlan,60000);
document.addEventListener('visibilitychange',refreshVisiblePlan);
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
  }catch(err){app.innerHTML=`<div class="boot"><h1>暂时无法打开词表</h1><p>${e(err.message)}</p>${button('重新加载','reload','primary')}</div>`;}
}
init();
