import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MARKER_SYMBOLS, PRESET_MARKERS, boardMarkers, freeMarkerSymbol, markerColor, markerCounts, markerNamed, markerSuggestions, markersInUse, markersOf, mergeMarker, newMarkerId, withMarker } from './markers.ts';

describe('markers', () => {
  it('starts a new board with no labels, keeps the old starters a sim carries, and keeps a list the player made', () => {
    assert.deepEqual(boardMarkers({}), []);
    assert.deepEqual(boardMarkers({}, [{ markers: ['wealthy'] }, {}]).map((m) => m.id), ['wealthy']);
    assert.deepEqual(boardMarkers({ markers: [] }, [{ markers: ['wealthy'] }]), []);
    assert.deepEqual(boardMarkers({ markers: PRESET_MARKERS.slice() }), PRESET_MARKERS);
  });

  it('suggests the board’s labels as you type, starting with it first, then the most used, never twice', () => {
    const defs = [
      { id: 'm1', label: 'Criminal', mark: '★' },
      { id: 'm2', label: 'Black sheep', mark: '☾' },
      { id: 'm3', label: 'Crime family', mark: '◆' },
      { id: 'm4', label: 'Wealthy', mark: '§' },
    ];
    const counts = markerCounts([{ markers: ['m1'] }, { markers: ['m1', 'm4'] }, { markers: ['m4', 'm4'] }, { markers: ['m3'] }]);
    assert.deepEqual([...counts].sort(), [['m1', 2], ['m3', 1], ['m4', 2]]);
    const none = new Set<string>();
    // Nothing typed: every label, most used first, then A to Z.
    assert.deepEqual(markerSuggestions(defs, counts, '', none).list.map((d) => d.id), ['m1', 'm4', 'm3', 'm2']);
    // Typed: names holding it, those starting with it first.
    assert.deepEqual(markerSuggestions(defs, counts, 'cri', none).list.map((d) => d.id), ['m1', 'm3']);
    assert.deepEqual(markerSuggestions(defs, counts, 'e', none).list.map((d) => d.id), ['m4', 'm3', 'm2']);
    // Labels the sim has are left out; one named what was typed, any case or accent, is found.
    assert.deepEqual(markerSuggestions(defs, counts, 'cri', new Set(['m1'])).list.map((d) => d.id), ['m3']);
    assert.equal(markerSuggestions(defs, counts, ' CRIMINAL ', none).exact?.id, 'm1');
    assert.equal(markerSuggestions(defs, counts, 'Crim', none).exact, undefined);
  });

  it('gives a new label a symbol no label has yet', () => {
    assert.equal(freeMarkerSymbol([]), '★');
    assert.equal(freeMarkerSymbol([{ id: 'a', label: 'a', mark: '★' }, { id: 'b', label: 'b', mark: '§' }]), '◆');
    const all = ['★', '◆', '●', '▲', '■', '✦', '☾', '✿', '♣', '♠', '♥', '♪', '✚', '⚑'].map((mark, i) => ({ id: `m${i}`, label: mark, mark }));
    assert.equal(freeMarkerSymbol(all), '§');
  });

  it('has sixteen symbols, each once, each with its own colour', () => {
    assert.equal(MARKER_SYMBOLS.length, 16);
    assert.equal(new Set(MARKER_SYMBOLS.map((s) => s.mark)).size, 16);
    assert.equal(new Set(MARKER_SYMBOLS.map((s) => s.color)).size, 16);
  });

  it('gives a label to many sims or takes it off them, changing only who changes', () => {
    const nodes = [
      { id: 'a', markers: ['m1'] },
      { id: 'b' },
      { id: 'c', markers: ['m2'] },
    ];
    const given = withMarker(nodes, new Set(['a', 'b', 'c']), 'm1', true);
    assert.equal(given[0], nodes[0]);
    assert.deepEqual(given.map((n) => n.markers ?? []), [['m1'], ['m1'], ['m2', 'm1']]);
    const taken = withMarker(given, new Set(['a', 'b']), 'm1', false);
    assert.deepEqual(taken.map((n) => n.markers ?? null), [null, null, ['m2', 'm1']]);
    assert.equal('markers' in taken[0]!, false);
  });

  it('merges one label into another, once each, and finds a label by name', () => {
    const merged = mergeMarker([{ markers: ['m1', 'm2'] }, { markers: ['m1'] }, {}], 'm1', 'm2');
    assert.deepEqual(merged.map((n) => n.markers ?? []), [['m2'], ['m2'], []]);
    const defs = [{ id: 'm1', label: 'Criminal', mark: '★' }, { id: 'm2', label: 'Wealthy', mark: '§' }];
    assert.equal(markerNamed(defs, ' wealthy ')?.id, 'm2');
    assert.equal(markerNamed(defs, 'Wealthy', 'm2'), undefined);
  });

  it("lists a sim's markers in the board's order, leaving out removed ones", () => {
    const defs = [...PRESET_MARKERS, { id: 'm3', label: 'Cursed', mark: '☾' }];
    assert.deepEqual(markersOf({ markers: ['m3', 'gone', 'illegitimate'] }, defs).map((m) => m.label), ['Illegitimate', 'Cursed']);
    assert.deepEqual(markersOf({}, defs), []);
    assert.deepEqual(markersInUse([{ markers: ['wealthy'] }, {}], defs).map((m) => m.id), ['wealthy']);
  });

  it('gives a new marker an unused id, and each symbol its colour', () => {
    assert.equal(newMarkerId([...PRESET_MARKERS, { id: 'm3', label: 'x', mark: '★' }]), 'm4');
    assert.equal(markerColor('§'), '#a16207');
    assert.equal(markerColor('?'), '#475569');
  });
});
