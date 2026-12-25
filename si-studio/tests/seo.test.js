import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { welcomeHTML } from '../dist/welcome.js';

const read = path => readFileSync(new URL('../dist/' + path, import.meta.url), 'utf8');
const origin = 'https://sigamemaker.cc';
const pages = ['index.html', 'about/index.html'];
const head = html => html.match(/<head>([\s\S]*?)<\/head>/)[1];
const title = html => head(html).match(/<title>([^<]+)<\/title>/)[1];
const meta = (html, attribute, name) => head(html).match(new RegExp('<meta\\s+' + attribute + '="' + name + '"\\s+content="([^"]+)"'))[1];
const canonical = html => head(html).match(/<link rel="canonical" href="([^"]+)">/)[1];

test('public pages use their own canonical and unique consistent search and social metadata', () => {
  const [home, about] = pages.map(read);
  assert.equal(title(home), 'SIGameMaker — бесплатный онлайн-редактор паков для SIGame');
  assert.notEqual(title(home), title(about));
  assert.notEqual(meta(home, 'name', 'description'), meta(about, 'name', 'description'));
  for (const [html, path] of [[home, '/'], [about, '/about/']]) {
    assert.equal(canonical(html), origin + path);
    assert.equal(meta(html, 'property', 'og:url'), canonical(html));
    assert.equal(meta(html, 'property', 'og:site_name'), 'SIGameMaker');
    assert.equal(meta(html, 'property', 'og:title'), title(html));
    assert.equal(meta(html, 'property', 'og:description'), meta(html, 'name', 'description'));
    assert.doesNotMatch(head(html), /<meta name="(?:robots|googlebot|yandex)"[^>]*noindex/i);
    assert.equal([...html.matchAll(/<h1\b/g)].length, 1);
  }
  assert.deepEqual([...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]), [canonical(home), canonical(about)]);
  assert.match(read('robots.txt'), /^User-agent: \*\nAllow: \/\n/m);
  assert.ok(read('robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'));
});

test('home declares WebSite and retains the product description and navigation after JS renders', () => {
  const html = read('index.html');
  const website = JSON.parse(head(html).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(website, { '@context': 'https://schema.org', '@type': 'WebSite', name: 'SIGameMaker', url: origin + '/' });
  const rendered = welcomeHTML(null, false, true);
  for (const version of [html, rendered]) {
    assert.ok(version.includes('SIGameMaker — бесплатный редактор паков для SIGame'));
    assert.ok(version.includes('Открывайте и скачивайте паки .siq прямо в браузере'));
    assert.match(version, /<a href="\.\/about\/">О редакторе<\/a>/);
  }
  assert.match(read('about/index.html'), /<a[^>]+href="\.\.\/"[^>]*>Открыть редактор/);
});

test('all user-facing documents reference the same real 96x96 PNG favicon', () => {
  const png = readFileSync(new URL('../dist/assets/favicon-96.png', import.meta.url));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.subarray(12, 16).toString(), 'IHDR');
  assert.equal(png.readUInt32BE(16), 96);
  assert.equal(png.readUInt32BE(20), 96);
  for (const path of [...pages, '404.html', 'migration/index.html']) {
    assert.match(head(read(path)), /<link rel="icon" type="image\/png" sizes="96x96" href="\/assets\/favicon-96\.png">/);
  }
});
