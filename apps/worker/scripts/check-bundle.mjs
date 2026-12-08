import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerRoot = path.resolve(__dirname, '..');
const entry = path.join(workerRoot, 'src', 'index.ts');

const result = await esbuild.build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  minify: true,
  metafile: true,
  mainFields: ['module', 'main'],
  conditions: ['worker', 'browser', 'import', 'default'],
});

const outFile = result.outputFiles[0];
const code = outFile.text;
const rawBytes = outFile.contents.byteLength;
const gzipBytes = gzipSync(outFile.contents).byteLength;

const rawKb = (rawBytes / 1024).toFixed(2);
const gzipKb = (gzipBytes / 1024).toFixed(2);

const inputPaths = Object.keys(result.metafile.inputs);
const forbiddenImports = inputPaths.filter(
  (p) =>
    p.includes('@noble/curves') ||
    p.includes('@noble/hashes') ||
    p.includes('packages/crypto') ||
    p.includes('packages\\crypto') ||
    p.includes('blst'),
);

console.log(`Worker bundle check: ${rawKb} KB raw | ${gzipKb} KB gzipped (limit: 150.00 KB gzipped)`);
console.log(`Bundled modules (${inputPaths.length}): ${inputPaths.join(', ')}`);

if (forbiddenImports.length > 0) {
  console.error(`FAIL: Forbidden crypto imports found in worker bundle: ${forbiddenImports.join(', ')}`);
  process.exit(1);
}
if (
  /from\s*["']@noble\/curves/.test(code) ||
  code.includes('SHUTTER_V01_BLS12381G1') ||
  code.includes('bls12_381') ||
  code.includes('fp12ToBendian')
) {
  console.error('FAIL: BLS12-381 crypto code leaked into worker bundle!');
  process.exit(1);
}
if (gzipBytes > 150 * 1024) {
  console.error(`FAIL: Worker gzipped bundle ${gzipKb} KB exceeds 150 KB cap!`);
  process.exit(1);
}

console.log('PASS: Worker bundle is < 150 KB gzipped and contains ZERO @noble/curves / BLS12-381 imports.');
