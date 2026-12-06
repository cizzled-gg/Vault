#!/usr/bin/env node
// Prints the same code fingerprint the page shows on its unlock screen.
// Usage: node tools/fingerprint.mjs [path-to-site-folder]
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fingerprintOf } from '../js/integrity.js';

const root = path.resolve(process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
const fp = await fingerprintOf(async (f) => new Uint8Array(await fs.readFile(path.join(root, f))));
console.log(fp.short);
console.log(fp.full);
