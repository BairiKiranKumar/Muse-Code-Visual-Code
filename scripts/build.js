'use strict';
/** Builds the webview: React + BoardUI into media/dist, which the extension loads. */
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const webview = path.join(root, 'webview');
const out = path.join(root, 'media', 'dist');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
for (const [family, file] of [
  ['inter', 'inter-latin-wght-normal.woff2'],
  ['inter', 'inter-latin-ext-wght-normal.woff2'],
  ['jetbrains-mono', 'jetbrains-mono-latin-wght-normal.woff2'],
]) {
  fs.copyFileSync(path.join(root, 'node_modules', '@fontsource-variable', family, 'files', file), path.join(out, 'fonts', file));
}

const webviewBuild = esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: ['webview/app/main.tsx'],
  outfile: 'media/dist/webview.js',
  tsconfig: 'tsconfig.json',
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome120',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
  metafile: true,
});

const tailwind = path.join(root, 'node_modules', '@tailwindcss', 'cli', 'dist', 'index.mjs');
cp.execFileSync(process.execPath, [tailwind, '-i', 'app/app.css', '-o', '../media/dist/webview.css', '--minify'], { cwd: webview, stdio: 'inherit' });

fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const extensionBuild = esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: ['extension.js'],
  outfile: 'dist/extension.js',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  external: ['vscode'],
  sourcemap: true,
  logLevel: 'warning',
  metafile: true,
});

esbuild.buildSync({
  absWorkingDir: root,
  entryPoints: ['uninstall.js'],
  outfile: 'dist/uninstall.js',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node18',
  logLevel: 'warning',
});

require('./notices').writeNotices(root, [webviewBuild.metafile, extensionBuild.metafile]);
