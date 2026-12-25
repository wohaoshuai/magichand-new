#!/usr/bin/env node
/**
 * Sync the external ui-component-skill catalog into UILab's bundled snapshot.
 * The external repo is the source of truth; this script validates its schema
 * before replacing uilab/data/catalog.json.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.resolve(process.env.UI_COMPONENT_SKILL_DIR || path.resolve(ROOT, '..', 'ui-component-skill'))
const sourceFile = path.resolve(process.argv[2] || path.join(sourceDir, 'catalog.json'))
const targetFile = path.join(ROOT, 'uilab', 'data', 'catalog.json')

function fail(message) {
  console.error(`[uilab:sync] ${message}`)
  process.exit(1)
}

if (!fs.existsSync(sourceFile)) fail(`catalog not found: ${sourceFile} (run build-catalog.mjs in ui-component-skill first)`)

let catalog
try {
  catalog = JSON.parse(fs.readFileSync(sourceFile, 'utf8'))
} catch (error) {
  fail(`invalid JSON: ${error instanceof Error ? error.message : String(error)}`)
}

if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) fail('catalog must be a JSON object')
if (catalog.schemaVersion !== 1) fail(`unsupported schemaVersion: ${catalog.schemaVersion}`)
if (!Array.isArray(catalog.components) || catalog.components.length === 0) fail('catalog.components must be a non-empty array')
const ids = new Set()
for (const [index, component] of catalog.components.entries()) {
  if (!component || typeof component !== 'object') fail(`components[${index}] must be an object`)
  if (typeof component.id !== 'string' || !/^[a-z0-9][a-z0-9-_]*$/.test(component.id)) fail(`invalid component id at ${index}`)
  if (ids.has(component.id)) fail(`duplicate component id: ${component.id}`)
  ids.add(component.id)
  if (typeof component.name !== 'string' || !component.name.trim()) fail(`${component.id}: missing name`)
  if (!component.preview || typeof component.preview.html !== 'string' || !component.preview.html.trim()) {
    fail(`${component.id}: missing preview.html`)
  }
  if (component.preview.css !== undefined && typeof component.preview.css !== 'string') fail(`${component.id}: preview.css must be a string`)
}
if (catalog.components.length > 40) fail('too many components (max 40)')

fs.mkdirSync(path.dirname(targetFile), { recursive: true })
fs.writeFileSync(targetFile, `${JSON.stringify(catalog, null, 2)}\n`)
console.log(`[uilab:sync] synced ${catalog.components.length} components from ${sourceFile}`)
console.log(`[uilab:sync] wrote ${path.relative(ROOT, targetFile)} (${Buffer.byteLength(fs.readFileSync(targetFile))} bytes)`)
