import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PRESET_MARKERS, boardMarkers, freeMarkerSymbol, markerColor, markerCounts, markerSuggestions, markersInUse, markersOf, newMarkerId } from './markers.ts';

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
    const all = ['◆', '●', '▲', '♣', '♠', '♥', '✦', '☾', '✿', '★'].map((mark, i) => ({ id: `m${i}`, label: mark, mark }));
    assert.equal(freeMarkerSymbol(all), '⊘');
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
