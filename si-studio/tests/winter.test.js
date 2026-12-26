import test from 'node:test';
import assert from 'node:assert/strict';
import { WINTER_START, WINTER_END, isWinterSeason } from '../dist/winter.js';
import { installSeasonalDecoration, isSeasonalPreview } from '../dist/seasonal.js';

test('New Year period includes all of January 1 in Moscow and does not recur', () => {
  assert.equal(WINTER_START, Date.parse('2026-12-27T03:00:00Z'));
  assert.equal(WINTER_END, Date.parse('2027-01-01T21:00:00Z'));
  assert.equal(isWinterSeason(WINTER_START - 1), false);
  assert.equal(isWinterSeason(WINTER_START), true);
  assert.equal(isWinterSeason(WINTER_END - 1), true);
  assert.equal(isWinterSeason(WINTER_END), false);
  assert.equal(isWinterSeason(Date.parse('2027-12-28T12:00:00Z')), false);
});

function fixture(origin, time, savedMode = null) {
  let pending, observe, footer;
  const events = () => {
    const listeners = new Map();
    return {
      addEventListener: (name, fn) => listeners.set(name, fn),
      removeEventListener: name => listeners.delete(name),
      dispatch: name => listeners.get(name)?.(),
    };
  };
  const element = () => ({
    ...events(), children: [], style: {
      values: new Map(),
      setProperty(key, value) { this.values.set(key, value); },
    },
    append(...children) { for (const child of children) { child.parentElement && child.remove(); this.children.push(child); child.parentElement = this; } },
    remove() { this.parentElement.children = this.parentElement.children.filter(child => child !== this); },
    setAttribute(key, value) { this[key] = value; },
  });
  footer = element();
  const doc = {
    ...events(), body: element(), createElement: element,
    querySelector: selector => selector === '#app' ? {} : footer,
  };
  const win = {
    ...events(), location: { origin },
    sessionStorage: {
      getItem: () => savedMode,
      setItem: (key, value) => { savedMode = value; },
    },
    MutationObserver: class {
      constructor(fn) { observe = fn; }
      observe() {}
      disconnect() { observe = null; }
    },
    setTimeout(fn, delay) { pending = { fn, delay }; return 1; },
    clearTimeout() { pending = undefined; },
  };
  const dispose = installSeasonalDecoration(doc, win, () => time);
  return {
    doc, win, dispose, get pending() { return pending; }, get footer() { return footer; },
    get savedMode() { return savedMode; },
    setTime(value) { time = value; },
    rerender() { footer = element(); observe?.(); },
    select(mode) { const select = footer.children[0]; select.value = mode; select.dispatch('change'); },
  };
}

test('decoration starts and stops in an already open production tab without duplicates', () => {
  const f = fixture('https://sigamemaker.cc', WINTER_START - 1000, 'winter');
  const { doc, win } = f;
  assert.equal(doc.body.children.length, 0);
  assert.equal(f.footer.children.length, 0, 'no manual override even with a stored preview mode');
  assert.equal(f.pending.delay, 1000);
  f.setTime(WINTER_START);
  f.pending.fn();
  assert.equal(doc.body.children.length, 1);
  const [layer] = doc.body.children;
  assert.equal(layer.inert, true);
  assert.equal(layer['aria-hidden'], 'true');
  const [forest, snow, garland] = layer.children;
  assert.equal(forest.className, 'winter-forest');
  assert.equal(forest.children.length, 6);
  assert.equal(snow.className, 'winter-snow');
  assert.equal(snow.children.length, 48);
  assert.ok(snow.children.every(flake => ['❄︎', '❅︎', '❆︎'].includes(flake.textContent)));
  const sizes = snow.children.map(flake => parseInt(flake.style.values.get('--size'), 10));
  assert.ok(sizes.every(size => size >= 14 && size <= 24));
  assert.ok(new Set(sizes).size > 5, 'snowflakes vary in size');
  const positions = snow.children.map(flake => parseInt(flake.style.values.get('--x'), 10));
  for (let start = 0; start < 100; start += 10) {
    assert.ok(positions.some(x => x >= start && x < start + 10), 'snow spans the full width');
  }
  assert.equal(garland.children.length, 10);
  assert.ok(garland.children.every(wire => wire.children.length === 3));
  win.dispatch('pageshow');
  assert.deepEqual(doc.body.children, [layer]);

  f.setTime(WINTER_END - 1000);
  doc.dispatch('visibilitychange');
  assert.equal(f.pending.delay, 1000);
  f.setTime(WINTER_END);
  f.pending.fn();
  assert.equal(doc.body.children.length, 0);
  assert.equal(f.pending, undefined);
  f.dispose();
});

test('only exact preview origins receive the seasonal selector', () => {
  for (const origin of ['https://preview.sigamemaker.cc', 'https://preview-sigamemaker.karkaplay.workers.dev']) {
    assert.equal(isSeasonalPreview(origin), true);
    const f = fixture(origin, WINTER_START - 1000);
    assert.deepEqual(f.footer.children[0].children.map(option => option.value), ['auto', 'none', 'winter']);
    f.dispose();
  }
  for (const origin of ['https://sigamemaker.cc', 'https://sigamemaker.karkaplay.workers.dev', 'https://preview.sigamemaker.cc.example.com', 'http://preview.sigamemaker.cc', 'http://localhost:4173']) {
    assert.equal(isSeasonalPreview(origin), false);
    const f = fixture(origin, WINTER_START - 1000, 'winter');
    assert.equal(f.footer.children.length, 0);
    assert.equal(f.doc.body.children.length, 0);
    f.dispose();
  }
});

test('preview can force winter out of season, turn it off in season and restore the automatic schedule', () => {
  const f = fixture('https://preview.sigamemaker.cc', WINTER_START - 1000);
  assert.equal(f.doc.body.children.length, 0);
  f.select('winter');
  assert.equal(f.doc.body.children.length, 1);
  assert.equal(f.pending, undefined);
  assert.equal(f.savedMode, 'winter');
  f.rerender();
  assert.equal(f.footer.children[0].value, 'winter');
  f.setTime(WINTER_START);
  f.select('none');
  assert.equal(f.doc.body.children.length, 0);
  assert.equal(f.savedMode, 'none');
  f.select('auto');
  assert.equal(f.doc.body.children.length, 1);
  assert.equal(f.savedMode, 'auto');
  f.setTime(WINTER_END);
  f.pending.fn();
  assert.equal(f.doc.body.children.length, 0);
  f.dispose();
});

test('preview restores a valid choice after reload and ignores obsolete theme IDs', () => {
  const forced = fixture('https://preview.sigamemaker.cc', WINTER_END + 1000, 'winter');
  assert.equal(forced.doc.body.children.length, 1);
  assert.equal(forced.footer.children[0].value, 'winter');
  forced.dispose();
  const obsolete = fixture('https://preview.sigamemaker.cc', WINTER_END + 1000, 'unknown-theme');
  assert.equal(obsolete.doc.body.children.length, 0);
  assert.equal(obsolete.footer.children[0].value, 'auto');
  obsolete.dispose();
});
