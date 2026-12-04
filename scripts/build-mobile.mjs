// Builds the phone/tablet version into ./mobile (server.mjs, mcp.mjs, public/).
// The output is committed, so Termux only needs Node and Claude Code (no npm install).
import { build } from 'esbuild'
import { cpSync, mkdirSync, rmSync } from 'node:fs'

rmSync('mobile', { recursive: true, force: true })
mkdirSync('mobile', { recursive: true })

const common = { bundle: true, logLevel: 'warning', legalComments: 'none' }
const node = { ...common, platform: 'node', format: 'esm', target: 'node22', packages: 'bundle',
  banner: { js: '// Built by scripts/build-mobile.mjs from src/mobile and src/main. Do not edit.' } }

await build({ ...node, entryPoints: ['src/mobile/server.ts'], outfile: 'mobile/server.mjs' })
await build({ ...node, entryPoints: ['src/main/mcp/server.ts'], outfile: 'mobile/mcp.mjs' })
cpSync('src/mobile/public', 'mobile/public', { recursive: true })
await build({ ...common, entryPoints: ['src/mobile/client/app.ts'], outfile: 'mobile/public/app.js', platform: 'browser', format: 'iife', target: 'es2022', minify: true })
console.log('Built mobile/')
