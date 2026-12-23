import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {question,questionType,isAuction,catSettings,catSettingsError} from '../dist/model.js';

// Exercise the actual rendering and live-save functions without opening IndexedDB.
function editor(){
 const source=readFileSync('dist/app.js','utf8'),q=question();q.type='bagcat';
 const summary={innerHTML:''},help={textContent:''},error={textContent:''};
 const context={questionType,isAuction,catSettings,catSettingsError,structuredClone,icon:()=>'',e:value=>String(value??''),
  btn:(action,label,cls,attrs)=>`<button class="${cls}" data-action="${action}" ${attrs||''}>${label}</button>`,
  activeRound:()=>({type:'standard'}),activeTheme:()=>({name:'Исходная тема'}),activeQuestion:()=>q,
  stepWindow:{open:true},panelMotion:{isClosing:()=>false},settingsTarget:()=>q,focused:false,
  snapshot(){},changed(){},syncQuestionState(){},
  $:selector=>selector==='[data-cat-summary]'?summary:selector==='#question-type-help'?help:selector==='#cat-settings-error'?error:null,
  FormData:class{constructor(form){this.values=form.values;}get(key){return this.values.get(key)??null;}has(key){return this.values.has(key);}}
 };
 vm.createContext(context);
 vm.runInContext(source.slice(source.indexOf('const questionTypeChoices='),source.indexOf('function catChoiceButtons')),context);
 vm.runInContext(source.slice(source.indexOf('function saveCatSettings('),source.indexOf('function questionTypePicker(')),context);
 const form={dataset:{question:q.id,round:'round'},values:new Map(),querySelectorAll:()=>[{value:'350',validity:{valid:true}}]};
 return {context,q,summary,help,form,error};
}
test('cat summary updates live for theme, recipient, disclosure and price using its rendered binding',()=>{
 const {context,q,summary,help,form}=editor();
 assert.match(context.questionTypeHTML(q),/data-cat-summary/);
 for(const [field,key,value,expected] of [['theme','theme','Новая тема','Новая тема'],['selectionMode','selectionMode','any','Любому, включая себя'],['showBeforeTransfer','showBeforeTransfer','on','До передачи']]){
  form.values.set(key,value);context.saveCatSettings(form,field);assert.ok(summary.innerHTML.includes(expected));
 }
 assert.match(help.textContent,/известны до передачи/);
 form.values.set('priceMode','fixed');form.values.set('fixed','350');context.saveCatSettings(form,'fixed');assert.match(summary.innerHTML,/>350</);
 const saved=summary.innerHTML;form.querySelectorAll=()=>[{value:'',validity:{valid:false}}];context.saveCatSettings(form,'fixed');assert.equal(summary.innerHTML,saved);assert.match(context.$('#cat-settings-error').textContent,/не сохранена/);
});
test('settings action precedes the heading and auction mode is not repeated in its details',()=>{
 const {context,q}=editor();
 const cat=context.questionTypeHTML(q);assert.match(cat,/data-action="cat-settings"/);assert.ok(!cat.includes('Параметры кота'));
 q.type='stake';const auction=context.questionTypeHTML(q);assert.match(auction,/studio-auction-switch studio-binary-switch/);assert.ok(!auction.includes('data-action="auction-settings"'));assert.ok(!auction.includes('Параметры аукциона'));
 assert.equal((auction.match(/Открытые торги/g)||[]).length,1);
 assert.equal((auction.match(/data-action="select-auction-mode"/g)||[]).length,2);assert.match(auction,/data-second="false"/);
 q.type='stakeAll';assert.match(context.questionTypeHTML(q),/data-second="true"/);assert.equal((context.questionTypeHTML(q).match(/Скрытые ставки/g)||[]).length,1);
});

test('no-risk editor explains the chooser and reward without auction or cat settings',()=>{
 const {context,q}=editor();q.type='noRisk';q.price=350;const html=context.questionTypeHTML(q);
 assert.match(html,/Тип вопроса: Без риска/);assert.match(html,/Отвечает выбравший вопрос/);assert.match(html,/700/);assert.match(html,/без потери очков/);
 assert.doesNotMatch(html,/studio-mode-panel|select-auction-mode|data-action="cat-settings"/);
});

test('forAll has its own scoring switch independent of auctions',()=>{
 const {context,q}=editor();q.type='forAll';
 for(const mode of ['all','firstCorrect']){
  if(mode==='firstCorrect')q.completionMode=mode;
  const html=context.questionTypeHTML(q);
  assert.match(html,/Тип вопроса: Отвечают все/);assert.match(html,/без кнопки и ставок/);
  assert.ok(html.includes(`data-type="${mode}" aria-pressed="true"`));assert.doesNotMatch(html,/select-auction-mode/);
 }
});

test('forAll switch records only changes, restores focus and supports undo and redo',async()=>{
 const {initial,questions}=await import('../dist/model.js');
 const {ensureAnswerStep}=await import('../dist/scenario.js');
 const source=readFileSync('dist/app.js','utf8'),pack=initial(),focus=[];
 const context={pack,questions,ensureAnswerStep,questionType,structuredClone,history:[],future:[],stepPanelMode:null,focused:false,
  activeRound:()=>context.pack.rounds[0],activeQuestion:()=>questions(context.pack)[0],
  closeStepEditor(){},changed(){},matchMedia:()=>({matches:true}),
  $:()=>({querySelector:selector=>({focus:()=>focus.push(selector)})})};
 vm.createContext(context);
 const line=start=>source.split('\n').find(l=>l.startsWith(start));
 vm.runInContext([line('function snapshot()'),source.slice(source.indexOf('function focusMode('),source.indexOf('function allModeHTML(')),
  'var actions={',line(" 'undo':"),source.slice(source.indexOf(" 'select-all-mode':"),source.indexOf(" 'select-auction-mode':")),'}'].join('\n'),context);
 const select=type=>context.actions['select-all-mode']({dataset:{type}});
 context.activeQuestion().type='forAll';const before=structuredClone(context.pack);
 select('firstCorrect');select('firstCorrect');
 assert.equal(context.history.length,1);assert.equal(context.activeQuestion().completionMode,'firstCorrect');
 assert.deepEqual(focus,['[data-type="firstCorrect"]']);
 context.actions.undo();assert.deepEqual(context.pack,before);
 context.actions.redo();assert.equal(context.activeQuestion().completionMode,'firstCorrect');
 select('all');assert.deepEqual(context.pack,before);
});
