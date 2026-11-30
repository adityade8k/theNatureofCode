import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Serve the very same p5 and sound versions referenced by the class sketches.
// Keep their saved HTML intact, including its original CDN URLs.
const resolve = createRequire(import.meta.url).resolve;
export const runtimeFiles = new Map([
  ['/runtime/p5.min.js', resolve('p5/lib/p5.min.js')],
  ['/runtime/p5.sound.min.js', resolve('p5/lib/addons/p5.sound.min.js')]
]);

export function serveRuntime(req, res, next) {
  const file = runtimeFiles.get(req.url.split('?')[0]);
  if (!file) return next();
  res.setHeader('Content-Type', 'application/javascript');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(readFileSync(file));
}
