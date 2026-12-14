// Finds the E2E reports in the directory the `report` job downloaded the
// `results-<track>` artifacts into.
//
// The layout is not stable: actions/download-artifact puts each artifact in its
// own `<artifact name>/` folder only when the pattern matches more than one
// artifact. When just one track managed to upload (e.g. the other's upload
// failed), its files land directly in the directory. So reports are found by
// searching and identified by the track recorded inside them (meta.track), with
// the `results-<track>` folder name only as a fallback.
//
// Within an artifact, results/ holds the final attempt and results-attempt-1/
// the failed first attempt of a retried run; the latter is never the verdict.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const MAX_DEPTH = 3;

async function findReportDirs(dir, depth = 0) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const found = entries.some((e) => e.isFile() && e.name === 'report.json') ? [dir] : [];
  if (depth >= MAX_DEPTH) return found;
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('results-attempt-')) continue;
    found.push(...(await findReportDirs(path.join(dir, entry.name), depth + 1)));
  }
  return found;
}

function trackFromPath(reportDir, root) {
  const folder = path.relative(root, reportDir).split(path.sep).find((p) => p.startsWith('results-'));
  return folder?.slice('results-'.length);
}

// Returns { reports: { [track]: report }, technical: { [track]: summary.md text } }.
export async function loadReports(root) {
  const reports = {};
  const technical = {};
  for (const reportDir of await findReportDirs(root)) {
    let report;
    try {
      report = JSON.parse(await readFile(path.join(reportDir, 'report.json'), 'utf8'));
    } catch {
      continue; // unreadable report: the track is treated as missing
    }
    const track = report?.meta?.track ?? trackFromPath(reportDir, root);
    if (!track || track in reports) continue;
    reports[track] = report;
    technical[track] = await readFile(path.join(reportDir, 'summary.md'), 'utf8').catch(() => '');
  }
  return { reports, technical };
}
