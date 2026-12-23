import test from 'node:test';
import assert from 'node:assert/strict';
import {welcomeHTML} from '../dist/welcome.js';

test('home feedback opens a prefilled email using a native mailto link in every home state',()=>{
 const pack={name:'Мой черновик',rounds:[{themes:[{questions:[{}]}]}]};
 const before=structuredClone(pack);
 for(const hasDraft of [false,true])for(const storageOK of [false,true]){
  const html=welcomeHTML(pack,hasDraft,storageOK);
  const footer=html.match(/<footer class="welcome-footer">([\s\S]*?)<\/footer>/)[1];
  const links=[...footer.matchAll(/<a class="welcome-feedback" href="([^"]+)"([^>]*)>([\s\S]*?)<\/a>/g)];
  assert.equal(links.length,1);
  const [,href,attrs,label]=links[0];
  assert.match(label,/Есть предложения\?/);
  const mail=new URL(href.replace(/&amp;/g,'&'));
  assert.equal(mail.protocol,'mailto:');
  assert.equal(mail.pathname,'c1e2r3g@gmail.com');
  assert.equal(mail.searchParams.get('subject'),'Предложение по SIGameMaker');
  assert.equal(mail.searchParams.get('body'),'Здравствуйте!\r\n\r\nХочу предложить улучшение для SIGameMaker:\r\n\r\n');
  assert.doesNotMatch(attrs,/\btarget=|\bdata-action=|\bonclick=/);
  assert.ok(!href.includes(encodeURIComponent(pack.name)));
 }
 assert.deepEqual(pack,before);
});
