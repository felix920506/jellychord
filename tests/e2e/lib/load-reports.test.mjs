import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadReports } from './load-reports.mjs';

async function withDir(files, fn) {
  const root = await mkdtemp(path.join(tmpdir(), 'e2e-reports-'));
  try {
    for (const [rel, content] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await writeFile(path.join(root, rel), typeof content === 'string' ? content : JSON.stringify(content));
    }
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const report = (track, ok = true) => ({ ok, meta: track ? { track } : {} });

test('one folder per artifact (several artifacts downloaded)', () =>
  withDir(
    {
      'results-image/results/report.json': report('image'),
      'results-image/results/summary.md': 'image summary',
      'results-locked/results/report.json': report('locked', false),
    },
    async (root) => {
      const { reports, technical } = await loadReports(root);
      assert.deepEqual(Object.keys(reports).sort(), ['image', 'locked']);
      assert.equal(reports.locked.ok, false);
      assert.equal(technical.image, 'image summary');
      assert.equal(technical.locked, '');
    },
  ));

test('single artifact downloaded straight into the directory (#96)', () =>
  withDir({ 'results/report.json': report('locked'), 'results/summary.md': 'locked summary' }, async (root) => {
    const { reports, technical } = await loadReports(root);
    assert.deepEqual(Object.keys(reports), ['locked']);
    assert.equal(reports.locked.ok, true);
    assert.equal(technical.locked, 'locked summary');
  }));

test('the failed first attempt of a retried run is not the verdict', () =>
  withDir(
    {
      'results-attempt-1/report.json': report('image', false),
      'results/report.json': report('image', true),
    },
    async (root) => {
      const { reports } = await loadReports(root);
      assert.equal(reports.image.ok, true);
    },
  ));

test('only a failed first attempt: the track counts as missing', () =>
  withDir({ 'results-image/results-attempt-1/report.json': report('image', false) }, async (root) => {
    assert.deepEqual((await loadReports(root)).reports, {});
  }));

test('reports without meta.track fall back to the artifact folder name', () =>
  withDir({ 'results-image/results/report.json': report(null), 'results-locked/report.json': report(null) }, async (root) => {
    assert.deepEqual(Object.keys((await loadReports(root)).reports).sort(), ['image', 'locked']);
  }));

test('missing directory or unreadable report: no reports', async () => {
  assert.deepEqual((await loadReports('/nonexistent/e2e-reports')).reports, {});
  await withDir({ 'results-image/results/report.json': '{not json' }, async (root) => {
    assert.deepEqual((await loadReports(root)).reports, {});
  });
});
