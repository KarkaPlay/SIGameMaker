import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {FixtureDOMParser} from './helpers/xml-parser.js';
import {initial,step,issues,answerFormat,setAnswerFormat,restoreQuestionDraft,questionChecklist,questionTypes} from '../dist/model.js';
import {pointImage,pointAt,pointAnswerError,pointMarker,pointRadius,pointValue} from '../dist/point.js';
import {exportSIQ,contentXML,importSIQ,SIQImportError} from '../dist/siq.js';
import {zipSync,unzipSync,strFromU8,strToU8} from '../dist/vendor/fflate.js';
import {createPreviewDemo} from '../dist/preview-demo.js';
import {copyMergeItem} from '../dist/merge-model.js';

globalThis.DOMParser=FixtureDOMParser;
const first=p=>p.rounds[0].themes[0].questions[0];
function fixture(){
 const p=initial(),q=first(p);
 const image={...step('image'),mediaId:'photo',filename:'Фото.png',point:pointAt(.25,.75,1600,900)};
 q.steps.splice(1,0,image);q.steps[2].duration=17;
 q.alternatives='Другой вариант';q.wrong='Ответ мимо';
 setAnswerFormat(q,'point');
 return {p,q,image,media:new Map([['photo',new Blob([new Uint8Array([1,2,3])],{type:'image/png'})]])};
}

test('point is an independent answer format with separate text, numeric and multiple-choice drafts',()=>{
 const {q,image}=fixture();
 assert.equal(questionTypes.point,undefined);
 setAnswerFormat(q,'text');
 const text=q.answer;
 for(const format of ['number','select','text']){
  setAnswerFormat(q,format);
  if(format==='number'){q.answer='123';q.answerDeviation='6';}
  if(format==='select'){q.options[0].text=q.answer='Альфа';q.options[1].text='Бета';q.options.length=2;}
  const old=q.answer;
  setAnswerFormat(q,'point');
  assert.equal(answerFormat(q),'point');assert.equal(q.options,undefined);
  q.type='bagcat';assert.equal(answerFormat(q),'point');
  assert.equal(pointImage(q),image);assert.equal(pointRadius(q),.05);
  setAnswerFormat(q,format);assert.equal(q.type,'bagcat');assert.equal(answerFormat(q),format);assert.equal(q.answer,old);
  assert.equal(q.answerDeviation,'6');
 }
 assert.equal(q.answer,text);assert.equal(q.alternatives,'Другой вариант');assert.equal(q.wrong,'Ответ мимо');
});

test('SIQ 5 uses simple + point with just one right answer, preserving image, radius, timing and caption',async()=>{
 for(const caption of ['', 'Где это? < & >']){
  const {p,q,image,media}=fixture();
  image.caption=caption;image.duration=7;q.pointDeviation=.075;
  const data=await exportSIQ(p,media),files=unzipSync(data),xml=strFromU8(files['content.xml']);
  execFileSync('xmllint',['--noout','--schema','docs/siq_5.xsd','-'],{input:xml});
  assert.match(xml,/<question price="100" type="simple">/);
  assert.match(xml,/<param name="answerType">point<\/param><param name="answerDeviation">0.075<\/param>/);
  assert.match(xml,/photo.png<\/item><\/param><param name="answerDuration">17/);
  assert.ok(xml.includes('<right><answer>'+pointValue(q)+'</answer></right>'));
  assert.doesNotMatch(xml,/Другой вариант|Ответ мимо|Япония|type="point"/);
  const back=importSIQ(data),copy=first(back.pack),pic=pointImage(copy);
  assert.equal(copy.type,'simple');assert.equal(copy.answerType,'point');assert.equal(copy.pointDeviation,.075);assert.equal(copy.steps[2].duration,17);
  assert.deepEqual(pic.point,image.point);assert.equal(pic.duration,7);assert.equal(pic.caption||'',caption);
  assert.deepEqual([...new Uint8Array(await back.media.get(pic.mediaId).arrayBuffer())],[1,2,3]);
  assert.deepEqual(issues(back.pack,back.media),[]);
  const merged=copyMergeItem(copy,back.media);
  assert.notEqual(pointImage(merged.item).mediaId,pic.mediaId);assert.equal(pointValue(merged.item),pointValue(q));
  assert.ok(merged.media.has(pointImage(merged.item).mediaId));
  delete files['SIStudio-captions.json'];
  assert.equal(pointValue(first(importSIQ(zipSync(files)).pack)),pointValue(q));
 }
});

test('point import handles two coordinates and minimum engine tolerance, rejects invalid or incompatible data',async()=>{
 const {p,q,media}=fixture(),files=unzipSync(await exportSIQ(p,media)),xml=strFromU8(files['content.xml']);
 const load=source=>first(importSIQ(zipSync({...files,'content.xml':strToU8(source)})).pack);
 const radius='<param name="answerDeviation">0.05</param>';
 const pair=load(xml.replace(pointValue(q),'0,1').replace(radius,''));
 assert.equal(pointValue(pair),'0,1,1');assert.equal(pointRadius(pair),.02);
 assert.equal(pointRadius(load(xml.replace('>0.05</param>','>0.01</param>'))),.02);
 for(const value of ['0.5','',',1','-1,0','0,1.01','NaN,0','0x1,0','0,0,0','0,0,Infinity','0,0,1,2']){
  assert.throws(()=>load(xml.replace(pointValue(q),value)),SIQImportError);
 }
 for(const value of ['-1','NaN','','Infinity','1e999','1,2'])assert.throws(()=>load(xml.replace('>0.05</param>','>'+value+'</param>')),SIQImportError);
 for(const bad of [xml.replace(radius,radius+'<param name="answerOptions" type="group"/>'),xml.replace('</right>','<answer>0,0</answer></right>'),xml.replace('photo.png</item>','photo.png</item><item type="text">X</item>'),xml.replace(radius,'<param name="answerDeviation" isRef="True">0.1</param>')])assert.throws(()=>load(bad),SIQImportError);
});

test('only a marked screen image immediately before the answer can make a point question ready',()=>{
 const {p,q,media,image}=fixture();
 const invalid=()=>{assert.ok(issues(p,media).length);assert.throws(()=>contentXML(p));};
 assert.deepEqual(issues(p,media),[]);
 q.steps.splice(2,0,step('text','Подсказка'));invalid();
 q.steps.splice(2,1);image.placement='background';invalid();delete image.placement;
 const mark=image.point;delete image.point;invalid();
 assert.ok(questionChecklist(q,p.rounds[0],media).some(c=>c.target==='answer'&&!c.passed));
 image.point=mark;assert.deepEqual(issues(p,media),[]);
 delete image.mediaId;invalid();
});

test('standard preview shows the image during the timer and the marked answer only on reveal',()=>{
 const {p,q}=fixture(),r=p.rounds[0],frames=()=>createPreviewDemo(q,r,r.themes[0]).frames;
 const before=structuredClone(q),demo=frames(),answer=demo.find(f=>f.answerWindow);
 assert.equal(answer.title,'Укажите точку');assert.equal(answer.contentIndex,1);assert.equal(answer.clockSeconds,17);
 assert.equal(demo.filter(f=>f.showPoint).length,1);assert.ok(demo.find(f=>f.reveal).showPoint);
 assert.ok(!JSON.stringify(demo).includes('Япония'));assert.deepEqual(q,before);
 q.steps.push(step('text','Своё раскрытие'));
 assert.ok(!frames().some(f=>f.showPoint));assert.equal(frames().find(f=>f.reveal).contentIndex,3);
});

test('editor converts clicks and keyboard movements to normalized points and scales the marker with the image',()=>{
 const source=readFileSync('dist/app.js','utf8');
 for(const [width,height] of [[480,240],[200,300]]){
  const {q,image}=fixture();delete image.point;
  const img={naturalWidth:width*3,naturalHeight:height*3,getBoundingClientRect:()=>({width,height,left:90,top:30})};
  let marker='',snapshots=0,saves=0;
  const map={querySelector:sel=>sel==='img'?img:null,insertAdjacentHTML:(where,html)=>{marker=html;}};
  const ctx={pointAt,pointImage,pointRadius,pointMarker,pointAnswerError,activeQuestion:()=>q,focused:false,
   $:s=>s==='[data-point-map]'?map:{},snapshot(){snapshots++;},changed(){saves++;},syncQuestionState(){},
   url:()=> 'blob:test',btn:(action,label,cls,attrs)=>label+attrs,e:String,answerFormat};
  vm.runInNewContext(source.slice(source.indexOf('function pointSummary('),source.indexOf('function numericAnswerHint(')),ctx);
  assert.match(ctx.formatHTML(q),/Указание точкиdata-type="point" aria-pressed="true"/);assert.match(ctx.pointAnswerHTML(q),/data-point-map/);
  const target={closest:()=>map};
  ctx.placePoint({target,type:'click',detail:1,clientX:90+width*.25,clientY:30+height*.75});
  assert.deepEqual(image.point,{x:.25,y:.75,ratio:width/height});
  assert.match(marker,/left:25%;top:75%/);
  const [,w,h]=marker.match(/width:([\d.]+)%;height:([\d.]+)%/);
  assert.ok(Math.abs(Number(w)*width-Number(h)*height)<.00001);
  ctx.placePoint({target,type:'keydown',key:'ArrowRight',shiftKey:true,preventDefault(){}});
  assert.equal(image.point.x,.3);assert.equal(snapshots,2);assert.equal(saves,2);
  ctx.placePoint({target,type:'click',detail:1,clientX:0,clientY:height+60});
  assert.equal(image.point.x,0);assert.equal(image.point.y,1);
 }
});

test('radius control updates the zone and saves one undo snapshot per slider gesture',()=>{
 const source=readFileSync('dist/app.js','utf8'),{q}=fixture();
 const handlers={},snapshots=[],saved=[],control={id:'point-radius',dataset:{},nextElementSibling:{},setAttribute(key,value){this[key]=value;}};
 const ctx={document:{addEventListener:(type,fn)=>{handlers[type]=fn;}},placePoint(){},activeQuestion:()=>q,focused:false,
  snapshot(){snapshots.push(q.pointDeviation);},syncPoint(){saved.push(pointRadius(q));},changed(redraw){assert.equal(redraw,false);},syncQuestionState(){}};
 vm.runInNewContext(source.slice(source.indexOf("document.addEventListener('click',placePoint)"),source.indexOf("document.addEventListener('focusin',ev=>{if(ev.target.matches('[data-option")),ctx);
 for(const value of ['8','12.5','14']){control.value=value;handlers.input({target:control});}
 handlers.change({target:control});
 control.value='2';handlers.input({target:control});
 assert.deepEqual(snapshots,[.05,.14]);assert.deepEqual(saved,[.08,.125,.14,.02]);
 assert.equal(control.nextElementSibling.textContent,'2%');assert.equal(control['aria-valuetext'],'2% высоты изображения');
});

test('point works with every question rule and final through SIQ, XSD and preview',async()=>{
 for(const rule of ['simple','stake','stakeAll','bagcat','secretPublicPrice','noRisk','forAll','firstCorrect','final']){
  const {p,q,media}=fixture(),r=p.rounds[0];
  if(rule==='final'){r.type='final';for(const t of r.themes)t.questions.length=1;}
  else if(rule==='firstCorrect'){q.type='forAll';q.completionMode='firstCorrect';}
  else if(rule==='secretPublicPrice'){q.type='bagcat';q.cat={theme:'Город',selectionMode:'any',price:{minimum:200,maximum:200,step:0},showBeforeTransfer:true};}
  else q.type=rule;
  const xml=contentXML(p);
  execFileSync('xmllint',['--noout','--schema','docs/siq_5.xsd','-'],{input:xml});
  const result=importSIQ(await exportSIQ(p,media)),copy=first(result.pack);
  assert.equal(copy.type,q.type);assert.equal(copy.completionMode,q.completionMode);
  assert.equal(answerFormat(copy),'point');assert.equal(pointValue(copy),pointValue(q));
  assert.deepEqual(issues(result.pack,result.media),[]);
  const {frames}=createPreviewDemo(copy,r,r.themes[0]);
  assert.equal(frames.find(f=>f.answerWindow).title,'Укажите точку');
  assert.ok(frames.some(f=>f.showPoint));
  if(q.type==='bagcat')assert.ok(frames.some(f=>f.title==='Передача кота'));
  if(['stakeAll','final'].includes(rule))assert.ok(frames.some(f=>f.title==='Скрытые ставки'));
  if(rule==='forAll')assert.equal(frames.find(f=>f.answerWindow).events.filter(e=>e.popup?.text==='Ответ записан').length,3);
 }
});
test('older point drafts keep their mark, radius, text and saved number after migration',()=>{
 const {q}=fixture();
 q.type='point';delete q.answerType;q.answer=q.freeAnswer;delete q.freeAnswer;
 q.savedAnswerFormat='number';q.savedNumericAnswer='92';q.answerDeviation='3';
 const old=pointValue(q),text=q.answer;
 restoreQuestionDraft(q);restoreQuestionDraft(q);
 assert.equal(q.type,'simple');assert.equal(answerFormat(q),'point');assert.equal(pointValue(q),old);
 setAnswerFormat(q,'number');assert.equal(q.answer,'92');assert.equal(q.answerDeviation,'3');
 setAnswerFormat(q,'text');assert.equal(q.answer,text);
 setAnswerFormat(q,'point');assert.equal(pointValue(q),old);assert.equal(q.pointDeviation,.05);
});
