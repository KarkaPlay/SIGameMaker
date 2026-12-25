import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,step,questions} from '../dist/model.js';
import {migrationPairs,migrationSource,allowedMigration,validNonce,migrationMessage,matchesMigration,prepareMigration} from '../dist/migration-model.js';

test('only exact preview and production origin pairs are allowed, never cross-environment',()=>{
 const [[old,prod],[previewOld,previewNew]]=migrationPairs;
 assert.equal(migrationSource(prod),old);
 assert.equal(migrationSource(previewNew),previewOld);
 assert.equal(allowedMigration(old,prod),true);
 for(const [source,target] of [[old,previewNew],[previewOld,prod],[old,prod+'.evil.test'],[old,'http://sigamemaker.cc'],['https://evil.test',prod],[undefined,undefined]])assert.equal(allowedMigration(source,target),false);
});
test('messages require the actual window, exact origin, protocol and session nonce',()=>{
 const [source]=migrationPairs[0],peer={},nonce='abcdef0123456789abcdef0123456789';
 assert.equal(validNonce(nonce),true);assert.equal(validNonce('invalid'),false);
 const event={source:peer,origin:source,data:migrationMessage(nonce,'snapshot')};
 assert.equal(matchesMigration(event,peer,source,nonce),true);
 for(const bad of [{...event,origin:'https://evil.test'},{...event,source:{}},{...event,data:{...event.data,nonce:'wrong'}},{...event,data:{...event.data,protocol:'wrong'}}])assert.equal(matchesMigration(bad,peer,source,nonce),false);
});
test('prepared draft snapshot preserves media bytes, hidden reveal and independently imported merge sources',async()=>{
 const pack=initial(false),q=questions(pack)[0];
 q.steps.push({...step('image'),mediaId:'image'}, {...step('audio'),mediaId:'audio'});
 q.customRevealSteps=[{...step('video'),mediaId:'video'}];
 const media=new Map(['image','audio','video','orphan'].map(id=>[id,new Blob([id],{type:'application/octet-stream'})]));
 const merge={pack:initial(false),media:new Map(),sources:[{pack,media},null],stage:0};
 const result=prepareMigration(structuredClone({current:pack,media,merge}));
 assert.deepEqual(result.current,pack);assert.deepEqual([...result.media.keys()],['image','audio','video']);
 for(const [id,blob] of result.media)assert.equal(await blob.text(),id);
 assert.equal(await result.merge.sources[0].media.get('video').text(),'video');
 assert.deepEqual(result.merge,merge);
 assert.equal(media.size,4);
 assert.throws(()=>prepareMigration({current:pack,merge:null,media:new Map()}),/отсутствуют медиафайлы/);
 assert.throws(()=>prepareMigration({current:null,merge:{...merge,sources:[{pack,media:new Map()}]},media:new Map()}),/отсутствуют медиафайлы/);
 assert.deepEqual(prepareMigration({current:null,merge:null,media:new Map()}),{current:null,merge:null,media:new Map()});
});

test('the home migration link is only offered on the two destination addresses',async()=>{
 const {welcomeHTML}=await import('../dist/welcome.js');
 const saved=Object.getOwnPropertyDescriptor(globalThis,'location'),pack=initial(false);
 try{
  for(const [source,target] of migrationPairs){
   for(const [origin,visible] of [[source,false],[target,true],['http://localhost:4173',false]]){
    Object.defineProperty(globalThis,'location',{value:{origin},configurable:true});
    assert.equal(welcomeHTML(pack,true,true).includes('href="./migration/"'),visible);
   }
  }
 }finally{if(saved)Object.defineProperty(globalThis,'location',saved);else delete globalThis.location;}
});

test('legacy entry checks both drafts on each old origin, with bypass and fail-closed reading',async()=>{
 const {planLegacyEntry}=await import('../dist/legacy-move.js');
 let reads=0;
 const storage={getDraft:async()=>{reads++;return null;},getMergeDraft:async()=>{reads++;return null;}};
 for(const [source,target] of migrationPairs){
  const before=reads;
  assert.equal(await planLegacyEntry(storage,target,''),null);
  assert.equal(await planLegacyEntry(storage,source,'?stay=1'),null);
  assert.equal(await planLegacyEntry(storage,'http://localhost:4173',''),null);
  assert.equal(reads,before);
  assert.deepEqual(await planLegacyEntry(storage,source,''),{target,hasDrafts:false});
  assert.deepEqual(await planLegacyEntry({...storage,getMergeDraft:async()=>({pack:initial(false)})},source,''),{target,hasDrafts:true});
  assert.deepEqual(await planLegacyEntry({...storage,getDraft:async()=>initial(false)},source,''),{target,hasDrafts:true});
  assert.equal(await planLegacyEntry({...storage,getMergeDraft:async()=>{throw Error('denied');}},source,''),null);
 }
});

test('automatic selection never replaces an existing draft in either workspace',async()=>{
 const {migrationSelection}=await import('../dist/migration-model.js');
 const snapshot={current:initial(false),merge:{pack:initial(false)}};
 assert.deepEqual(migrationSelection(snapshot,{}),{current:true,merge:true});
 assert.deepEqual(migrationSelection(snapshot,{current:initial(false)}),{current:false,merge:true});
 assert.deepEqual(migrationSelection(snapshot,{merge:{pack:initial(false)}}),{current:true,merge:false});
});

for(const [source,target] of migrationPairs)test('old-site modal redirects to '+target+' only after authenticated completion',async()=>{
 const {offerLegacyMove}=await import('../dist/legacy-move.js');
 const nodes=new Map(),handlers=new Map(),dialogHandlers=new Map(),redirects=[],sent=[];
 const peer={closed:false,close(){this.closed=true;},postMessage(data,origin){sent.push({data,origin});}};
 let opened;
 const element=()=>({disabled:false,textContent:'',focus(){}});
 const dialog={setAttribute(){},querySelector(selector){if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector);},addEventListener(name,fn){dialogHandlers.set(name,fn);},showModal(){},close(){dialogHandlers.get('close')?.();},remove(){}};
 const globals={window:{addEventListener(name,fn){handlers.set(name,fn);},removeEventListener(name,fn){if(handlers.get(name)===fn)handlers.delete(name);},open(url){opened=new URL(url);return peer;}},document:{createElement:()=>dialog,body:{append(){}}},location:{origin:source,replace:url=>redirects.push(url)}};
 const previous=Object.fromEntries(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{value,configurable:true});
 try{
  const snapshot={current:initial(false),merge:null,media:new Map()};
  offerLegacyMove({target,storage:{readMigrationSnapshot:async()=>snapshot}});
  nodes.get('[data-move]').onclick();
  const nonce=new URLSearchParams(opened.hash.slice(1)).get('nonce');
  const receive=(type,extra={})=>handlers.get('message')?.({source:peer,origin:target,data:migrationMessage(nonce,type),...extra});
  await receive('saved');assert.deepEqual(redirects,[]);
  await receive('ready',{origin:'https://evil.test'});assert.equal(sent.length,0);
  await receive('ready',{origin:migrationPairs.find(pair=>pair[1]!==target)[1]});assert.equal(sent.length,0);
  await receive('ready');assert.equal(sent.length,1);assert.deepEqual(sent[0].data.snapshot,snapshot);
  assert.deepEqual(redirects,[]);
  await receive('saved',{source:{}});assert.deepEqual(redirects,[]);
  await receive('saved');assert.deepEqual(redirects,[target+'/']);assert.equal(peer.closed,true);
 }finally{dialog.close();for(const [key,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
});

for(const [,target] of migrationPairs)test('direct-entry recovery respects skip and local drafts on '+target,async()=>{
 const {tryAutomaticRecovery}=await import('../dist/legacy-move.js');
 let reads=0,writes=0;
 const storage={getDraft:async()=>{reads++;return initial(false);},getMergeDraft:async()=>null,writeMigrationSnapshot:async()=>{writes++;}};
 const saved=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage'),flags=new Map();
 Object.defineProperty(globalThis,'sessionStorage',{value:{setItem:(k,v)=>flags.set(k,v),getItem:k=>flags.get(k)},configurable:true});
 try{
  assert.equal(await tryAutomaticRecovery(storage,'http://localhost:4173',''),false);
  assert.equal(reads,0);
  assert.equal(await tryAutomaticRecovery(storage,target,''),false);
  assert.equal(reads,1);
  assert.equal(await tryAutomaticRecovery(storage,target,'?skip-migration=1'),false);
  assert.equal(await tryAutomaticRecovery(storage,target,''),false);
  assert.equal(reads,1);assert.equal(writes,0);
 }finally{if(saved)Object.defineProperty(globalThis,'sessionStorage',saved);else delete globalThis.sessionStorage;}
});

for(const [source,target] of migrationPairs)test('direct-entry recovery on '+target+' copies only from its trusted frame and falls back on denial',async()=>{
 const {tryAutomaticRecovery}=await import('../dist/legacy-move.js');
 const snapshot={current:initial(false),merge:null,media:new Map()};
 for(const denied of [false,true]){
  const handlers=new Map(),writes=[];let removed=false;
  const frame={setAttribute(){},remove(){removed=true;},contentWindow:{postMessage(data,origin){
   assert.equal(origin,source);assert.equal(data.type,'request');
   queueMicrotask(()=>handlers.get('message')?.({origin:source,source:frame.contentWindow,data:migrationMessage(data.nonce,denied?'unavailable':'snapshot',{snapshot})}));
  }}};
  const globals={
   sessionStorage:{getItem:()=>null},
   window:{addEventListener(name,fn){handlers.set(name,fn);},removeEventListener(name){handlers.delete(name);}},
   document:{createElement:()=>frame,body:{append(){
    const nonce=new URLSearchParams(new URL(frame.src).hash.slice(1)).get('nonce');
    queueMicrotask(()=>{
     handlers.get('message')?.({origin:'https://evil.test',source:frame.contentWindow,data:migrationMessage(nonce,'ready')});
     handlers.get('message')?.({origin:source,source:frame.contentWindow,data:migrationMessage(nonce,'ready')});
    });
   }}}
  };
  const previous=Object.fromEntries(Object.keys(globals).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{value,configurable:true});
  try{
   const storage={getDraft:async()=>null,getMergeDraft:async()=>null,writeMigrationSnapshot:async(...args)=>writes.push(args)};
   assert.equal(await tryAutomaticRecovery(storage,target),!denied);
   assert.equal(new URL(frame.src).origin,source);
   assert.equal(removed,true);assert.equal(handlers.size,0);
   assert.deepEqual(writes,denied?[]:[[snapshot,{current:true,merge:false}]]);
  }finally{for(const [key,descriptor] of Object.entries(previous)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
 }
});

test('identical drafts including media are skipped, but a missing workspace is copied',async()=>{
 const {planMigration}=await import('../dist/migration-model.js');
 const current=initial(false);
 questions(current)[0].steps.push({...step('image'),mediaId:'image'});
 const snapshot=prepareMigration({current,merge:{pack:initial(false),media:new Map()},media:new Map([['image',new Blob(['abc'],{type:'image/png'})]])});
 const existing=structuredClone(snapshot);
 existing.media.set('orphan',new Blob(['old history']));
 existing.merge=null;
 const plan=await planMigration(snapshot,existing);
 assert.deepEqual(plan,{copy:{current:false,merge:true},conflicts:{current:false,merge:false},identical:{current:true,merge:false}});
 const all=await planMigration(snapshot,structuredClone(snapshot));
 assert.deepEqual(all.copy,{current:false,merge:false});
 assert.deepEqual(all.identical,{current:true,merge:true});
});
test('matching pack titles, media sizes and types cannot hide different content',async()=>{
 const {planMigration}=await import('../dist/migration-model.js');
 const current=initial(false);
 questions(current)[0].steps.push({...step('image'),mediaId:'image'});
 const merge={pack:initial(false),media:new Map(),sources:[{pack:current,media:new Map([['image',new Blob(['abc'])]])},null]};
 const snapshot=prepareMigration({current,merge,media:new Map([['image',new Blob(['abc'])]])});
 const existing=structuredClone(snapshot);
 existing.media.set('image',new Blob(['xyz']));
 existing.merge.sources[0].media.set('image',new Blob(['xyz']));
 const result=await planMigration(snapshot,existing);
 assert.deepEqual(result.conflicts,{current:true,merge:true});
 const changed=structuredClone(snapshot);
 changed.current.rounds[0].themes[0].name='Новая версия';
 assert.equal((await planMigration(snapshot,changed)).conflicts.current,true);
 changed.current=snapshot.current;
 changed.media.delete('image');
 assert.equal((await planMigration(snapshot,changed)).conflicts.current,true);
});
async function receiverFixture(existing,snapshot,{failFirst=false,manual=false,pair=migrationPairs[1]}={}){
 const {readFileSync}=await import('node:fs'),{default:vm}=await import('node:vm');
 const model=await import('../dist/migration-model.js');
 const [origin,target]=pair,nonce='abcdef0123456789abcdef0123456789';
 const writes=[],sent=[],handlers=new Map(),nodes=new Map(),redirects=[];
 let releases=0,sessionNonce=nonce;
 const node=tag=>({tag,children:[],hidden:false,disabled:false,textContent:'',
  append(...children){this.children.push(...children);},
  replaceChildren(...children){this.children=children;}
 });
 const peer={close(){this.closed=true;},postMessage(data,destination){assert.equal(destination,origin);sent.push(data);}};
 const storage={acquireWorkspace:async()=>()=>{releases++;},openDB:async()=>{},
  readMigrationSnapshot:async()=>existing,
  writeMigrationSnapshot:async(data,selection)=>{
   writes.push({data,selection:{...selection}});
   if(failFirst&&writes.length===1)throw Error('quota');
  }};
 const context={...model,storage,URL,URLSearchParams,clearInterval,setInterval:()=>0,Date,
  document:{getElementById(id){if(!nodes.has(id))nodes.set(id,node(id));return nodes.get(id);},createElement:node},
  window:{opener:manual?null:peer,open(url){sessionNonce=new URLSearchParams(new URL(url).hash.slice(1)).get('nonce');return peer;},addEventListener(name,fn){handlers.set(name,fn);},removeEventListener(name){handlers.delete(name);}},
  location:{origin:target,hash:manual?'':'#'+new URLSearchParams({from:origin,nonce}),replace(url){redirects.push(url);}}};
 const code=readFileSync(new URL('../dist/migration.js',import.meta.url),'utf8').replace(/^import .*$/gm,'');
 await vm.runInNewContext(code.slice(0,code.indexOf("if(fragment.has('target'))"))+'receiverPage(migrationSource(origin),'+!manual+');',context);
 if(manual){
  nodes.get('action').onclick();
  await handlers.get('message')({data:migrationMessage(sessionNonce,'ready'),source:peer,origin});
  assert.equal(sent[0].type,'request');
 }else assert.equal(sent[0].type,'ready');
 await handlers.get('message')({data:migrationMessage(sessionNonce,'snapshot',{snapshot}),source:peer,origin});
 return {nodes,writes,sent,redirects,releases:()=>releases};
}

test('receiver closes automatically for an identical draft without rewriting it',async()=>{
 const snapshot={current:initial(false),merge:null,media:new Map()};
 const f=await receiverFixture(structuredClone(snapshot),snapshot);
 assert.equal(f.writes.length,0);
 assert.equal(f.sent.at(-1).type,'saved');
 assert.equal(f.sent.at(-1).resume,undefined);
 assert.equal(f.releases(),1);
 assert.equal(f.nodes.get('action').hidden,true);
});
test('receiver shows one primary action for real conflicts; keeping drafts performs no writes',async()=>{
 const snapshot={current:initial(false),merge:null,media:new Map()};
 const existing=structuredClone(snapshot);existing.current.name='Текущая версия';
 const f=await receiverFixture(existing,snapshot);
 assert.equal(f.nodes.get('action').textContent,'Перенести и продолжить');
 assert.equal(f.nodes.get('action').disabled,false);
 assert.match(f.nodes.get('choices').children[1].textContent,/Текущая версия.*заменена/);
 assert.equal(f.writes.length,0);
 f.nodes.get('back').onclick({preventDefault(){}});
 assert.equal(f.sent.at(-1).type,'kept');
 assert.equal(f.releases(),1);
 assert.equal(f.writes.length,0);
});
test('receiver copies only chosen drafts, retains the selection after write failure and waits for success',async()=>{
 const snapshot={current:initial(false),merge:{pack:initial(false),media:new Map()},media:new Map()};
 const existing=structuredClone(snapshot);existing.current.name='Другой редактор';existing.merge.pack.name='Другое объединение';
 const f=await receiverFixture(existing,snapshot,{failFirst:true});
 const details=f.nodes.get('choices').children.find(x=>x.tag==='details');
 assert.equal(details.open,false);
 const currentInput=details.children[1].children[0];
 currentInput.checked=false;currentInput.onchange();
 await f.nodes.get('action').onclick();
 assert.deepEqual(f.writes[0].selection,{current:false,merge:true});
 assert.equal(f.sent.at(-1).type,'ready');
 const reopened=f.nodes.get('choices').children.find(x=>x.tag==='details');
 assert.equal(reopened.open,true);
 assert.equal(reopened.children[1].children[0].checked,false);
 await f.nodes.get('action').onclick();
 assert.deepEqual(f.writes[1].selection,{current:false,merge:true});
 assert.equal(f.sent.at(-1).type,'saved');
 assert.equal(f.sent.at(-1).resume,undefined);
 assert.equal(f.releases(),1);
});

for(const [old,target] of migrationPairs)test('startup on '+old+' redirects empty storage before rendering, confirms transfer otherwise',async()=>{
 const {readFileSync}=await import('node:fs'),{default:vm}=await import('node:vm');
 const {planLegacyEntry,tryAutomaticRecovery}=await import('../dist/legacy-move.js');
 const {restoreQuestionDraft}=await import('../dist/model.js');
 const {welcomeHTML}=await import('../dist/welcome.js');
 const code=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
 const start=code.indexOf('try{await storage.openDB();const draft=await storage.getDraft();');
 const end=code.indexOf('\n\nfunction fitText',start);
 assert.ok(start>=0&&end>start);
 const startup=code.slice(start,end);
 const pack=initial(false);pack.name='Сохранённый тестовый пак';
 for(const scenario of [
  {origin:old,current:null,merge:null,redirect:target+'/'},
  {origin:old,current:pack,merge:null,modal:true},
  {origin:old,current:null,merge:{pack},modal:true},
  {origin:old,current:null,merge:null,denied:true},
  {origin:old,current:null,merge:null,search:'?stay=1'},
  {origin:'http://localhost:4173',current:null,merge:null},
  {origin:target,current:pack,merge:null}
 ]){
  let rendered='',modals=0,redirects=[];
  const navigation=Error('simulated navigation');
  const storage={openDB:async()=>{},getDraft:async()=>scenario.current,getMergeDraft:async()=>{if(scenario.denied)throw Error('denied');return scenario.merge;},pruneMedia:async()=>{}};
  const context={storage,planLegacyEntry,tryAutomaticRecovery,initial,questions,restoreQuestionDraft,pack:null,hasDraft:false,storageOK:true,
   location:{origin:scenario.origin,search:scenario.search||'',replace(url){redirects.push(url);throw navigation;}},
   toast(){},select(){},render(){rendered=welcomeHTML(context.pack,context.hasDraft,context.storageOK);},
   offerLegacyMove(){modals++;}
  };
  const result=vm.runInNewContext('(async()=>{'+startup+'})()',context);
  if(scenario.redirect){
   await assert.rejects(result,error=>error===navigation);
   assert.deepEqual(redirects,[scenario.redirect]);assert.equal(rendered,'');assert.equal(modals,0);
  }else{
   await result;
   assert.deepEqual(redirects,[]);assert.equal(modals,scenario.modal?1:0);
   assert.match(rendered,/welcome-page/);
   if(scenario.current){assert.match(rendered,/data-action="resume-pack"/);assert.match(rendered,/Сохранённый тестовый пак/);}
   else assert.doesNotMatch(rendered,/data-action="resume-pack"/);
  }
 }
});

for(const pair of migrationPairs)test('manual migration on '+pair[1]+' returns to the main page after saving',async()=>{
 const snapshot={current:initial(false),merge:null,media:new Map()};
 const f=await receiverFixture({current:null,merge:null,media:new Map()},snapshot,{manual:true,pair});
 assert.equal(f.writes.length,1);
 assert.deepEqual(f.sent.at(-1),migrationMessage(f.sent[0].nonce,'saved'));
 assert.deepEqual(f.redirects,['../']);
 assert.equal(f.releases(),1);
});

test('the static header policy allows only the paired read-only probe to be framed, preserving noindex',async()=>{
 const {readFileSync}=await import('node:fs');
 const lines=readFileSync(new URL('../dist/_headers',import.meta.url),'utf8').split(/\r?\n/);
 const rules=new Map();let path;
 for(const line of lines){
  if(!line.trim()||line.trimStart().startsWith('#'))continue;
  if(!/^\s/.test(line)){path=line;rules.set(path,[]);}
  else rules.get(path).push(line.trim());
 }
 // Workers applies relative and absolute rules in UTF-8 byte order, detaching
 // earlier values before adding replacements. This tests the authored policy,
 // not Cloudflare's live response.
 function headersAt(url){
  const result=new Map(),pathname=new URL(url).pathname;
  for(const pattern of [...rules.keys()].sort()){
   const candidate=pattern.startsWith('/')?pathname:url;
   if(!(pattern.endsWith('*')?candidate.startsWith(pattern.slice(0,-1)):candidate===pattern))continue;
   for(const operation of rules.get(pattern)){
    if(operation.startsWith('! ')){result.delete(operation.slice(2).toLowerCase());continue;}
    const colon=operation.indexOf(':'),name=operation.slice(0,colon).toLowerCase(),value=operation.slice(colon+1).trim();
    result.set(name,result.has(name)?result.get(name)+', '+value:value);
   }
  }
  return result;
 }
 for(const [source,target] of migrationPairs){
  const targetHeaders=headersAt(target+'/'),sourceHeaders=headersAt(source+'/');
  assert.ok(targetHeaders.get('content-security-policy').includes('frame-src '+source+';'));
  assert.equal(targetHeaders.get('content-security-policy').split('default-src').length,2);
  assert.ok(targetHeaders.get('content-security-policy').includes("frame-ancestors 'none'"));
  assert.equal(targetHeaders.get('x-frame-options'),'DENY');
  assert.equal(sourceHeaders.get('x-frame-options'),'DENY');
  assert.ok(sourceHeaders.get('content-security-policy').includes("frame-ancestors 'none'"));
  const probeHeaders=headersAt(source+'/migration/probe/');
  assert.equal(probeHeaders.has('x-frame-options'),false);
  assert.ok(probeHeaders.get('content-security-policy').includes('frame-ancestors '+target+';'));
  assert.ok(probeHeaders.get('content-security-policy').startsWith("default-src 'none'; script-src 'self';"));
  assert.equal(probeHeaders.get('content-security-policy').split('default-src').length,2);
  assert.match(probeHeaders.get('x-robots-tag'),/noindex/);
  assert.equal(probeHeaders.get('cache-control'),'no-store');
  for(const origin of [source,target]){
   assert.match(headersAt(origin+'/migration/').get('x-robots-tag'),/noindex/);
   assert.equal(headersAt(origin+'/migration/').get('x-frame-options'),'DENY');
  }
 }
 for(const path of ['/','/about/']){
  for(const origin of migrationPairs[0])assert.equal(headersAt(origin+path).has('x-robots-tag'),false);
  for(const origin of migrationPairs[1])assert.equal(headersAt(origin+path).get('x-robots-tag'),'noindex');
 }
});

test('read-only iframe probe in either environment serves only its paired destination and refuses denied storage',async()=>{
 const {readFileSync}=await import('node:fs'),{default:vm}=await import('node:vm');
 const model=await import('../dist/migration-model.js');
 const code=readFileSync(new URL('../dist/migration-probe.js',import.meta.url),'utf8').replace(/^import .*$/gm,'');
 const nonce='abcdef0123456789abcdef0123456789',snapshot={current:initial(false),merge:null,media:new Map()};
 for(const [source,target] of migrationPairs){
  const otherTarget=migrationPairs.find(pair=>pair[1]!==target)[1];
  for(const variant of ['valid','denied','wrong-target','wrong-sender']){
   let read=0,released=0;const sent=[],handlers=new Map(),requested=variant==='wrong-target'?otherTarget:target;
   const peer={postMessage(data,to){sent.push({data,to});}};
   const context={...model,URLSearchParams,storage:{acquireWorkspace:async()=>()=>released++,openDB:async()=>{},readMigrationSnapshot:async()=>{read++;return snapshot;}},
    document:{hasStorageAccess:async()=>variant!=='denied'},
    window:{parent:peer,addEventListener(name,fn){handlers.set(name,fn);}},
    location:{origin:source,hash:'#'+new URLSearchParams({target:requested,nonce})}};
   vm.runInNewContext(code,context);
   if(variant==='wrong-target'){assert.equal(sent.length,0);assert.equal(handlers.size,0);continue;}
   assert.equal(sent[0].to,target);assert.equal(sent[0].data.type,'ready');
   await handlers.get('message')({source:peer,origin:variant==='wrong-sender'?otherTarget:target,data:migrationMessage(nonce,'request')});
   if(variant==='valid'){
    assert.equal(read,1);assert.equal(released,1);assert.equal(sent.at(-1).data.type,'snapshot');assert.deepEqual(sent.at(-1).data.snapshot,snapshot);assert.equal(sent.at(-1).to,target);
   }else{
    assert.equal(read,0);assert.equal(released,0);
    assert.equal(sent.at(-1).data.type,variant==='denied'?'unavailable':'ready');
   }
  }
 }
});
