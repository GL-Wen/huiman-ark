import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_STRIP_AREA, MAX_STRIP_HEIGHT, planStripChunks } from './stitchComics.ts';

test('long webtoon exports are split so every canvas stays within browser limits', () => {
  // 30 portrait pages at 1080px wide (1920px each) would be ~58,000px tall in one canvas.
  const width = 1080;
  const maxHeight = Math.min(MAX_STRIP_HEIGHT, Math.floor(MAX_STRIP_AREA / width));
  const heights = Array(30).fill(1920);
  const chunks = planStripChunks(heights, 16, maxHeight);
  assert.ok(chunks.length > 1);
  assert.deepEqual(chunks.flat(), heights.map((_, index) => index));
  for (const chunk of chunks) {
    const total = chunk.reduce((acc, index) => acc + heights[index] + 16, 16);
    assert.ok(total <= maxHeight, `strip height ${total} exceeds ${maxHeight}`);
    assert.ok(total * width <= MAX_STRIP_AREA);
  }
  assert.deepEqual(planStripChunks([500, 500], 16, maxHeight), [[0, 1]]);
});
