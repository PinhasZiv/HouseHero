import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

// The redesign changes colours by editing tokens.css alone. That only works
// while no rule anywhere else hard-codes a colour, and while every name a
// rule reads is actually defined - an undefined var() fails silently, the
// browser just drops the declaration.

const SRC = join(import.meta.dirname ?? __dirname, '..')
const TOKENS = join(SRC, 'styles', 'tokens.css')

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return cssFiles(path)
    return name.endsWith('.css') ? [path] : []
  })
}

const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/

const tokens = stripComments(readFileSync(TOKENS, 'utf8'))
const defined = new Set([...tokens.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1]))
// Set per element from script (lib/celebrate.ts gives each confetti piece
// its own direction and spin), so no stylesheet defines them.
const RUNTIME = new Set(['--dx', '--dy', '--rot'])
const others = cssFiles(SRC).filter((path) => path !== TOKENS)

describe('design tokens', () => {
  it('finds the stylesheets it checks', () => {
    expect(others.map((path) => relative(SRC, path))).toContain('styles.css')
  })

  it.each(others.map((path) => [relative(SRC, path), path]))('%s has no raw colour', (_name, path) => {
    const lines = stripComments(readFileSync(path, 'utf8')).split('\n')
    const offending = lines.filter((line) => RAW_COLOUR.test(line)).map((line) => line.trim())
    expect(offending).toEqual([])
  })

  it.each(others.map((path) => [relative(SRC, path), path]))('%s only reads defined tokens', (_name, path) => {
    const css = stripComments(readFileSync(path, 'utf8'))
    const local = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((match) => match[1]))
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1])
    const missing = [...new Set(used)].filter((name) => !defined.has(name) && !local.has(name) && !RUNTIME.has(name))
    expect(missing).toEqual([])
  })

  it('gives the dark theme a value for every colour the light theme changes in it', () => {
    const dark = tokens.slice(tokens.indexOf('@media (prefers-color-scheme: dark)'))
    // These carry meaning (late, due, success) and must stay readable on the
    // dark surfaces, so each one has its own dark value.
    for (const name of ['--accent', '--bg', '--surface', '--text', '--late', '--due', '--success', '--success-mark-soft']) {
      expect(dark).toContain(`${name}:`)
    }
  })
})
