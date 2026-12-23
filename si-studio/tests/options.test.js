import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {FixtureDOMParser} from './helpers/xml-parser.js';
import {answerFormat,setAnswerFormat,numericAnswerRange,numericAnswerError,isAnswerInteger,renameOption,optionMode,selectOption,selectedOptionIndex,setOptionMode,invalidOptionLabels,duplicateOptionIndices,initial,issues,optionLabel,orderOptionLabels,optionError,setChoiceMode,step} from '../dist/model.js';
import {siqFilename,contentXML,exportSIQ,importSIQ,SIQImportError} from '../dist/siq.js';
import {createPreviewDemo} from '../dist/preview-demo.js';
import {zipSync,strToU8} from '../dist/vendor/fflate.js';
globalThis.DOMParser=FixtureDOMParser;
const labelHelpers={answerFormat,setAnswerFormat,numericAnswerRange,numericAnswerError,isAnswerInteger,optionMode,selectOption,selectedOptionIndex,setOptionMode,invalidOptionLabels};
const first=p=>p.rounds[0].themes[0].questions[0];
function fixture(){
 const p=initial(),q=first(p);setChoiceMode(q,true);
 q.options=[{label:'А',text:'Рим'},{label:'Б',text:'Париж & <Франция>'},{label:'В',text:'Прага'}];
 q.correctOption='Б';q.answer=q.options[1].text;q.steps[1].duration=16;
 return p;
}
test('select exports a group of content options and the right label across question rules',async()=>{
 for(const type of ['simple','forAll','stake','stakeAll','noRisk','bagcat','final']){
  const p=fixture(),q=first(p),round=p.rounds[0];
  if(type==='final'){round.type='final';for(const t of round.themes)t.questions.length=1;}
  else q.type=type;
  if(type==='forAll')q.completionMode='firstCorrect';
  const media=new Map([['img',new Blob(['test'])]]);
  q.steps.unshift({...step('image'),filename:'pic.png',mediaId:'img'});q.steps.push(step('text','Объяснение'));
  const xml=contentXML(p);
  assert.match(xml,/<param name="answerType">select<\/param><param name="answerOptions" type="group"><param name="А" type="content">/);
  assert.match(xml,/<right><answer>Б<\/answer><\/right>/);
  execFileSync('xmllint',['--noout','--schema','docs/siq_5.xsd','-'],{input:xml});
  const result=importSIQ(await exportSIQ(p,media)),copy=first(result.pack);
  assert.deepEqual(copy.options,q.options);assert.equal(copy.answer,q.answer);assert.equal(copy.correctOption,'Б');
  assert.equal(copy.type,q.type);assert.equal(copy.completionMode,q.completionMode);
  assert.equal(copy.steps[2].duration,16);assert.equal(copy.steps.at(-1).value,'Объяснение');
  assert.equal(await result.media.get(copy.steps[0].mediaId).text(),'test');
  assert.deepEqual(issues(result.pack,result.media),[]);
 }
});
test('draft toggles keep options and free answer data separate',()=>{
 const p=initial(),q=first(p);q.wrong='Неверно';q.alternatives='Зачёт';
 setChoiceMode(q,true);assert.equal(q.options.length,4);assert.equal(q.options[0].text,q.answer);
 q.options[1].text='Второй';q.options.length=2;
 assert.doesNotMatch(contentXML(p),/Неверно|Зачёт/);
 setChoiceMode(q,false);assert.doesNotMatch(contentXML(p),/answerOptions/);assert.match(contentXML(p),/Зачёт/);
 setChoiceMode(q,true);assert.equal(q.options[1].text,'Второй');
});
test('bad options block both readiness and export',()=>{
 for(const invalidate of [q=>q.options.length=1,q=>q.options[0].text=' ',q=>q.options[0].text=' праГА ',q=>q.correctOption=null,q=>q.options[0].label='Б']){
  const p=fixture(),q=first(p);invalidate(q);assert.ok(optionError(q));assert.ok(issues(p).length);assert.throws(()=>contentXML(p));
 }
});
test('import never guesses an unknown label or flattens non-text options',()=>{
 const xml=contentXML(fixture());
 for(const bad of [xml.replace('>Б</answer>','>X</answer>'),xml.replace('type="text"','type="image"'),xml.replace('>Рим</item>','>Рим</item><item>2</item>'),xml.replace('>select</param>','>text</param>')]){
  assert.throws(()=>importSIQ(zipSync({'content.xml':strToU8(bad)})),SIQImportError);
 }
});
test('preview uses actual answers and preserves the original question',()=>{
 const p=fixture(),q=first(p),copy=structuredClone(q),r=p.rounds[0];
 const frames=createPreviewDemo(q,r,r.themes[0]).frames;
 assert.equal(frames.find(f=>f.answerWindow).title,'Выбор из вариантов');
 assert.ok(frames.find(f=>f.answerWindow).events.some(ev=>ev.popup?.text==='Рим'));
 assert.equal(frames.find(f=>f.reveal).scene,q.answer);assert.deepEqual(q,copy);
});

test('editor updates the correct label, blocks accidental reassignment and preserves both drafts',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
 const src=readFileSync('dist/app.js','utf8'),q=first(fixture()),snapshots=[];
 const ctx={...labelHelpers,activeQuestion:()=>q,duplicateOptionIndices,optionLabel,orderOptionLabels,snapshot:()=>snapshots.push(structuredClone(q)),changed(){},focused:false,$:selector=>selector==='[data-option-error]'?{}:null,optionError,
  btn:()=>'',e:String,syncQuestionState(){},};
 vm.runInNewContext(src.slice(src.indexOf('function formatHTML('),src.indexOf('function editor()')),ctx);
 assert.match(ctx.optionsHTML(q),/Верный вариант 2" checked/);
 ctx.editOptions('choose',2);assert.equal(q.answer,'Прага');
 ctx.editOptions('remove',0);assert.equal(q.correctOption,'В');assert.equal(optionError(q),'');
 ctx.editOptions('remove',1);assert.equal(q.options.length,2);
 ctx.editOptions('add');ctx.editOptions('remove',1);
 assert.equal(q.correctOption,null);assert.equal(q.answer,'');
 assert.equal(q.options[1].label,'');renameOption(q,1,'Г');
 q.options[1].text='Токио';assert.match(optionError(q),/Отметьте/);
 ctx.editOptions('choose',1);assert.equal(q.answer,'Токио');
 setChoiceMode(q,false);q.answer='Другой текст';setChoiceMode(q,true);
 assert.equal(q.answer,'Токио');setChoiceMode(q,false);assert.equal(q.answer,'Другой текст');
 assert.equal(snapshots.length,5);
});

test('answer format keeps the selector, focuses it and animates only the answer panel',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
 const src=readFileSync('dist/app.js','utf8'),q=first(fixture()),renders=[],focus=[],panels=[],history=[];
 const panel={querySelector:()=>null},buttons=['text','select','number'].map(type=>({
  dataset:{type},setAttribute(name,value){this[name]=value;},
  focus(opts){assert.equal(opts.preventScroll,true);focus.push(type);}
 }));
 const control={dataset:{},querySelectorAll:()=>buttons,querySelector:()=>buttons.find(b=>b['aria-pressed']==='true')};
 const ctx={...labelHelpers,activeQuestion:()=>q,duplicateOptionIndices,optionLabel,orderOptionLabels,snapshot:()=>history.push(structuredClone(q)),focused:false,
  $:selector=>({'[data-answer-panel]':panel,'.studio-format-switch':control})[selector],
  setChoiceMode,optionError,btn:()=>'',e:String,answerExtraHTML:()=>'',syncQuestionState(){},
  changed:redraw=>renders.push(redraw),revealMotion:{run(el,update){panels.push(el);update();}}};
 vm.runInNewContext(src.slice(src.indexOf('function formatHTML('),src.indexOf('function editor()')),ctx);
 ctx.changeFormat("text");assert.match(panel.innerHTML,/id="correct-answer"/);
 assert.equal(control.dataset.mode,'text');assert.equal(buttons[0]['aria-pressed'],'true');
 ctx.changeFormat("text");ctx.changeFormat("select");assert.match(panel.innerHTML,/Верный вариант 2" checked/);
 assert.equal(control.dataset.mode,'select');assert.equal(buttons[1]['aria-pressed'],'true');
 ctx.changeFormat('number');assert.match(panel.innerHTML,/id="numeric-answer"/);
 assert.match(panel.innerHTML,/id="answer-deviation"/);
 assert.equal(control.dataset.mode,'number');assert.equal(buttons[2]['aria-pressed'],'true');
 q.answer='100';q.answerDeviation='5';assert.match(ctx.numericAnswerHTML(q),/от 95 до 105 включительно/);
 ctx.changeFormat('select');assert.match(panel.innerHTML,/Верный вариант 2" checked/);
 ctx.changeFormat('number');assert.match(panel.innerHTML,/от 95 до 105 включительно/);
 assert.deepEqual(focus,['text','text','select','number','select','number']);assert.deepEqual(renders,[false,false,false,false,false]);
 assert.deepEqual(panels,[panel,panel,panel,panel,panel]);assert.equal(history.length,5);
});

test('preserve imported keys and repair out-of-order legacy drafts on deletion and addition',async()=>{
 const p=fixture(),q=first(p);
 q.options=['B','D','C','E','A'].map((label,i)=>({label,text:String(i+1)}));
 q.correctOption='D';q.answer='2';
 const imported=first(importSIQ(await exportSIQ(p,new Map())).pack);
 assert.deepEqual(imported.options,q.options);
 const copy=structuredClone(q);
 orderOptionLabels(copy);
 assert.deepEqual(copy.options.map(o=>o.label),['A','B','C','D','E']);
 assert.equal(copy.correctOption,'B');assert.equal(copy.answer,'2');
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
 const src=readFileSync('dist/app.js','utf8');
 const ctx={...labelHelpers,activeQuestion:()=>copy,optionLabel,orderOptionLabels,optionError,snapshot(){},changed(){},syncQuestionState(){},$:s=>s==='[data-option-error]'?{}:null};
 vm.runInNewContext(src.slice(src.indexOf('function editOptions('),src.indexOf('function editor()')),ctx);
 ctx.editOptions('remove',0);assert.equal(copy.correctOption,'A');assert.equal(copy.answer,'2');
 ctx.editOptions('add');assert.deepEqual(copy.options.map(o=>o.label),['A','B','C','D','E']);
 ctx.editOptions('remove',0);assert.equal(copy.correctOption,null);assert.equal(copy.answer,'');
 assert.equal(optionLabel(26),'AA');assert.equal(optionLabel(52),'BA');
});

test('SIQ text and numeric option identifiers survive import',async()=>{
 const p=fixture(),q=first(p);
 q.options=[{label:'north',text:'Север'},{label:'2',text:'Юг'}];
 q.correctOption='north';q.answer='Север';
 const copy=first(importSIQ(await exportSIQ(p,new Map())).pack);
 assert.deepEqual(copy.options,q.options);assert.equal(copy.correctOption,'north');
});

test('SIQ filenames use local time and a single final extension on repeated exports',()=>{
 const now=new Date(2026,11,23,13,36,2,15);
 const name=siqFilename('Тимбилдинг Объединятрикс',now);
 assert.equal(name,'Тимбилдинг Объединятрикс (2026-12-23 13-36-02-015).siq');
 assert.equal(siqFilename('Тимбилдинг Объединятрикс.siq-2',now),name);
 assert.notEqual(siqFilename('Тимбилдинг Объединятрикс',new Date(+now+1)),name);
 assert.match(siqFilename('А/Б.siq',now),/^А_Б .*\.siq$/);
});

test('all duplicate fields are marked on render and while typing, even with empty options',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
 const src=readFileSync('dist/app.js','utf8'),q=first(fixture());
 q.options=['Рим','  рИМ ','',' ','Рим','Café','Cafe\u0301','Прага'].map((text,i)=>({label:optionLabel(i),text}));
 q.correctOption='A';q.answer='Рим';
 const ctx={...labelHelpers,duplicateOptionIndices,btn:()=>'',e:String};
 vm.runInNewContext(src.slice(src.indexOf('function formatHTML('),src.indexOf('function editor()')),ctx);
 const html=ctx.optionRowsHTML(q);
 assert.deepEqual([...html.matchAll(/data-option="(\d+)" aria-invalid="true"/g)].map(m=>Number(m[1])),[0,1,4,5,6]);
 const fields=q.options.map((_,i)=>({dataset:{option:String(i)},getAttribute(k){return this[k];},setAttribute(k,v){this[k]=v;}}));
 const sync=()=>{ctx.syncOptionDuplicates(q.options,{querySelectorAll:()=>fields});return fields.flatMap((f,i)=>f['aria-invalid']==='true'?[i]:[]);};
 assert.deepEqual(sync(),[0,1,4,5,6]);
 q.options[1].text='Париж';assert.deepEqual(sync(),[0,4,5,6]);
 q.options[4].text='';assert.deepEqual(sync(),[5,6]);
 q.options[5].text='Осло';assert.deepEqual(sync(),[]);
 q.options[1].text='Рим';assert.deepEqual(sync(),[0,1]);
 q.options.splice(1,1);assert.doesNotMatch(ctx.optionRowsHTML(q),/aria-invalid="true"/);
 assert.equal(q.correctOption,'A');
});

test('custom keys survive duplicate edits, draft toggles, numbering and SIQ export',async()=>{
 const p=fixture(),q=first(p);
 setOptionMode(q,'numbers');
 assert.deepEqual(q.options.map(o=>o.label),['1','2','3']);
 assert.equal(q.correctOption,'2');
 const numbered=first(importSIQ(await exportSIQ(p,new Map())).pack);
 assert.equal(optionMode(numbered),'numbers');assert.equal(numbered.correctOption,'2');
 setOptionMode(q,'custom');
 renameOption(q,1,q.options[0].label);
 assert.equal(selectedOptionIndex(q),1);
 assert.deepEqual([...invalidOptionLabels(q.options)],[0,1]);
 assert.throws(()=>contentXML(p));
 setChoiceMode(q,false);orderOptionLabels(q);setChoiceMode(q,true);
 assert.equal(q.answer,q.options[1].text);
 renameOption(q,0,'');
 assert.ok(optionError(q));
 renameOption(q,0,' Запад ');
 renameOption(q,1,'Юг & Восток');
 renameOption(q,2,'Север');
 setOptionMode(q,'letters');
 assert.equal(q.correctOption,'B');
 setOptionMode(q,'custom');
 assert.deepEqual(q.options.map(o=>o.label),['Запад','Юг & Восток','Север']);
 assert.equal(q.correctOption,'Юг & Восток');
 execFileSync('xmllint',['--noout','--schema','docs/siq_5.xsd','-'],{input:contentXML(p)});
 const copy=first(importSIQ(await exportSIQ(p,new Map())).pack);
 assert.deepEqual(copy.options,q.options);assert.equal(copy.correctOption,q.correctOption);
 assert.equal(optionMode(copy),'custom');
});

test('numbering follows positions and custom keys follow surviving rows',async()=>{
 const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
 const src=readFileSync('dist/app.js','utf8'),q=first(fixture());
 const ctx={...labelHelpers,activeQuestion:()=>q,orderOptionLabels,optionError,snapshot(){},changed(){},syncQuestionState(){},$:s=>s==='[data-option-error]'?{}:null};
 vm.runInNewContext(src.slice(src.indexOf('function editOptions('),src.indexOf('function editor()')),ctx);
 setOptionMode(q,'numbers');ctx.editOptions('remove',0);ctx.editOptions('add');
 assert.deepEqual(q.options.map(o=>o.label),['1','2','3']);assert.equal(q.correctOption,'1');
 setOptionMode(q,'custom');
 assert.deepEqual(q.options.map(o=>o.label),['Б','В','3']);
 renameOption(q,1,'Б');ctx.editOptions('choose',1);
 assert.equal(q.answer,'Прага');
 ctx.editOptions('remove',0);
 assert.equal(q.correctOption,'Б');assert.equal(q.answer,'Прага');
});
