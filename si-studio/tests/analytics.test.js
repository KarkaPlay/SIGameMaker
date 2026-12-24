import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initAnalytics} from '../dist/analytics.js';

function fixture(url='https://sigamemaker.cc/',navigator={},throwing=false){
 const calls=[],scripts=[];
 const win={location:new URL(url),navigator,ym(...args){if(throwing)throw Error('Blocked');calls.push(args);}};
 const doc={referrer:'https://example.com/private?secret=1',createElement:()=>({}),head:{append:script=>scripts.push(script)}};
 return {win,doc,calls,scripts,track:initAnalytics(win,doc)};
}
test('analytics counts only known goals, with no pack data or private URL parameters',()=>{
 const {calls,scripts,track}=fixture('https://sigamemaker.cc/?private=1#secret');
 assert.equal(scripts.length,1);
 assert.match(scripts[0].src,/^https:\/\/mc\.yandex\.ru\/metrika\/tag\.js\?id=115554112$/);
 assert.deepEqual(calls[0],[115554112,'init',{defer:true,clickmap:false,trackLinks:false,trackHash:false,webvisor:false,ecommerce:false,sendTitle:false,disableYtm:true,accurateTrackBounce:true}]);
 assert.deepEqual(calls[1],[115554112,'hit','https://sigamemaker.cc/',{referer:'https://example.com/'}]);
 for(const goal of ['pack_create','pack_import','draft_resume','pack_export','merge_export'])track(goal,{pack:'Secret'});
 track('Secret pack');
 assert.deepEqual(calls.slice(2),['pack_create','pack_import','draft_resume','pack_export','merge_export'].map(goal=>[115554112,'reachGoal',goal]));
});
test('only public production pages are tracked; browser privacy signals respected',()=>{
 for(const url of ['https://preview.sigamemaker.cc/','https://sigamemaker.karkaplay.workers.dev/','https://preview-sigamemaker.karkaplay.workers.dev/','http://localhost:4173/','https://sigamemaker.cc/migration/','https://sigamemaker.cc/migration/probe/','https://sigamemaker.cc/404.html']){
  const {calls,scripts,track}=fixture(url);track('pack_create');assert.equal(scripts.length,0);assert.equal(calls.length,0);
 }
 for(const navigator of [{doNotTrack:'1'},{globalPrivacyControl:true}]){
  const {calls,scripts}=fixture('https://sigamemaker.cc/',navigator);assert.equal(scripts.length,0);assert.equal(calls.length,0);
 }
 assert.equal(fixture('https://sigamemaker.cc/about/').calls[1][2],'https://sigamemaker.cc/about/');
});
test('unavailable counter does not interrupt the workflow',()=>{
 const {track}=fixture('https://sigamemaker.cc/',{},true);assert.doesNotThrow(()=>track('pack_export'));
 const ready=fixture();ready.scripts[0].onerror();ready.track('pack_create');assert.equal(ready.calls.length,2);
});
test('production CSP only adds specific Metrica hosts without relaxing inline script or frame protection',()=>{
 const headers=readFileSync(new URL('../dist/_headers',import.meta.url),'utf8');
 const production=headers.split('https://sigamemaker.cc/*\n')[1].split('\n\n')[0];
 assert.match(production,/script-src 'self' https:\/\/mc\.yandex\.ru https:\/\/yastatic\.net;/);
 assert.match(production,/connect-src 'self' https:\/\/mc\.yandex\.ru;/);
 assert.match(production,/frame-ancestors 'none'/);
 assert.doesNotMatch(headers.replace(production,''),/mc\.yandex\.ru/);
});
