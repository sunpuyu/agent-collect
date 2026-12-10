import { build } from 'esbuild';

const result = await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  outfile: 'dist/index.mjs',
  logLevel: 'info',
});
if (result.errors.length) process.exit(1);
