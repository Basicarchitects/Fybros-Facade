// Headless openness report: per facade aperture size, hole count, open area, openness vs target.
// Run: npx esbuild tools/openness_report.ts --bundle --platform=node --outfile=tools/tmp/openness.cjs && node tools/tmp/openness.cjs [preset ...]
import { buildBuilding } from '../src/geometry/buildBuilding';
import { presets, resolveConfig, type PresetId } from '../src/model/presets';

const ids = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(presets)) as PresetId[];
for (const id of ids) {
  const cfg = resolveConfig(id, {});
  const b = buildBuilding(cfg);
  const a = b.stats.apertures;
  console.log(`\n== ${id} · ${presets[id].label}`);
  console.log(JSON.stringify({ holes: a.holes, dRange: a.dRange, openness: a.opennessPerFace, facades: a.facades }, null, 1));
}
