import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {FixtureDOMParser} from './helpers/xml-parser.js';
import {answerFormat,initial,issues,isAnswerInteger,numericAnswerError,numericAnswerRange,setAnswerFormat} from '../dist/model.js';
import {contentXML,exportSIQ,importSIQ,SIQImportError} from '../dist/siq.js';
import {createPreviewDemo} from '../dist/preview-demo.js';
import {zipSync,strToU8} from '../dist/vendor/fflate.js';
globalThis.DOMParser=FixtureDOMParser;
const first=p=>p.rounds[0].themes[0].questions[0];
const archive=xml=>zipSync({'content.xml':strToU8(xml)});
function fixture(){
 const p=initial(),q=first(p);
 setAnswerFormat(q,'number');
 q.answer='100';q.answerDeviation='5';
 q.steps[1].duration=16;
 return p;
}

test('numeric mode is independent of question rules and survives SIQ round trips',async()=>{
 for(const type of ['simple','forAll','stake','stakeAll','noRisk','bagcat','final']){
  const p=fixture(),q=first(p),r=p.rounds[0];
  if(type==='final'){r.type='final';for(const t of r.themes)t.questions.length=1;}
  else q.type=type;
  if(type==='forAll')q.completionMode='firstCorrect';
  q.alternatives='Alternative';q.wrong='Wrong';
  const xml=contentXML(p);
  assert.match(xml,/<param name="answerType">number<\/param><param name="answerDeviation">5<\/param>/);
  assert.match(xml,/<right><answer>100<\/answer><\/right>/);
  assert.doesNotMatch(xml,/answerOptions|Alternative|Wrong/);
  execFileSync('xmllint',['--noout','--schema','docs/siq_5.xsd','-'],{input:xml});
  const imported=importSIQ(await exportSIQ(p,new Map())),copy=first(imported.pack);
  assert.equal(answerFormat(copy),'number');
  assert.equal(copy.answer,'100');assert.equal(copy.answerDeviation,'5');
  assert.equal(copy.type,q.type);assert.equal(copy.completionMode,q.completionMode);
  assert.equal(copy.steps[1].duration,16);
  assert.deepEqual(issues(imported.pack,imported.media),[]);
 }
});

test('integer limits, absolute inclusive range, exact and invalid numeric answers',()=>{
 const p=fixture(),q=first(p);
 assert.deepEqual(numericAnswerRange(q),[95,105]);
 q.answer='-20';q.answerDeviation='3';assert.deepEqual(numericAnswerRange(q),[-23,-17]);
 q.answerDeviation='0';assert.deepEqual(numericAnswerRange(q),[-20,-20]);
 q.answer='2147483647';q.answerDeviation='5';assert.deepEqual(numericAnswerRange(q),[2147483642,2147483647]);
 q.answer='-2147483648';assert.deepEqual(numericAnswerRange(q),[-2147483648,-2147483643]);
 for(const value of ['',' ','1.5','1,5','1e2','0x10','NaN','Infinity','2147483648','-2147483649']){
  q.answer=value;assert.ok(numericAnswerError(q));assert.equal(numericAnswerRange(q),null);assert.ok(issues(p).length);assert.throws(()=>contentXML(p));
 }
 q.answer='0';
 for(const value of ['','-1','1.5','1e2','2147483648','5%']){
  q.answerDeviation=value;assert.ok(numericAnswerError(q));assert.ok(issues(p).length);assert.throws(()=>contentXML(p));
 }
 assert.equal(isAnswerInteger(' -025 '),true);assert.equal(isAnswerInteger('+12'),true);
});

test('import defaults to zero deviation and rejects unsupported numeric parameter combinations',()=>{
 const xml=contentXML(fixture()),deviation='<param name="answerDeviation">5</param>';
 const load=source=>first(importSIQ(archive(source)).pack);
 assert.equal(load(xml.replace(deviation,'')).answerDeviation,'0');
 assert.equal(load(xml.replace(deviation,'<param name="answerDeviation" type="simple">0</param>')).answerDeviation,'0');
 for(const replacement of [
  '<param name="answerDeviation">-1</param>',
  '<param name="answerDeviation">0.5</param>',
  '<param name="answerDeviation" isRef="true">5</param>',
  '<param name="answerDeviation" type="content"><item>5</item></param>',
  '<param name="answerOptions" type="group"/>',
  deviation+deviation,
 ])assert.throws(()=>load(xml.replace(deviation,replacement)),SIQImportError);
 assert.throws(()=>load(xml.replace('<answer>100</answer>','<answer>100.5</answer>')),SIQImportError);
 assert.throws(()=>load(xml.replace('<answer>100</answer>','<answer>100</answer><answer>105</answer>')),SIQImportError);
 assert.throws(()=>load(xml.replace('>number</param>','>text</param>')),SIQImportError);
});

test('all three answer formats keep their own drafts, including empty free answers',()=>{
 const p=initial(),q=first(p);
 q.answer='';q.alternatives='Another';q.wrong='Wrong';
 setAnswerFormat(q,'number');
 assert.equal(q.answer,'');assert.equal(q.answerDeviation,'0');
 q.answer='-10';q.answerDeviation='2';
 setAnswerFormat(q,'select');q.options[1].text='B';q.options[0].text='A';q.options.length=2;
 q.correctOption='B';q.answer='B';
 setAnswerFormat(q,'text');assert.equal(q.answer,'');q.answer='Text';
 assert.equal(numericAnswerError(q),'');
 assert.doesNotMatch(contentXML(p),/answerDeviation|answerType/);
 setAnswerFormat(q,'number');assert.equal(q.answer,'-10');assert.equal(q.answerDeviation,'2');assert.equal(q.options,undefined);
 setAnswerFormat(q,'select');assert.equal(q.answer,'B');assert.equal(q.correctOption,'B');
 assert.doesNotMatch(contentXML(p),/answerDeviation|>number<\/param>/);
 setAnswerFormat(q,'text');assert.equal(q.answer,'Text');assert.equal(q.alternatives,'Another');assert.equal(q.wrong,'Wrong');
});

test('preview uses numeric answers instead of unrelated text for incorrect attempts',()=>{
 const p=fixture(),q=first(p),r=p.rounds[0],frames=createPreviewDemo(q,r,r.themes[0]).frames;
 const answer=frames.find(f=>f.answerWindow);
 assert.equal(answer.title,'Числовой ответ');
 assert.ok(answer.events.some(e=>e.popup?.text==='106'));
 assert.equal(frames.find(f=>f.reveal).scene,'100');
});
