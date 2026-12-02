import assert from 'node:assert/strict';
import test from 'node:test';
import { readTextareaSelection, restoreTextareaSelection } from '../../src/editor-selection.js';

for (const [direction, start, end, anchor, head] of [
  ['none', 3, 3, 3, 3],
  ['forward', 1, 5, 1, 5],
  ['backward', 1, 5, 5, 1],
]) {
  test(`round-trips a ${direction} textarea selection`, () => {
    const input = { selectionStart: start, selectionEnd: end, selectionDirection: direction };
    const range = readTextareaSelection(input);
    assert.deepEqual(range, { anchor, head });
    let restored;
    restoreTextareaSelection({ setSelectionRange(...args) { restored = args; } }, range);
    assert.deepEqual(restored, [start, end, direction]);
  });
}
