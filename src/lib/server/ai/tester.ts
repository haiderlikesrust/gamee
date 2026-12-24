import { SourceMap } from 'node:module'
import { parse, type AnyNode, type Program } from 'acorn'
import * as esbuild from 'esbuild'
import { withoutSecrets } from '../env'

// Takes the test player out of a game. A build is two files: test.js has it and only our own tests open that one, main.js
// has not and is what every browser can load. Whoever had the test player could let it play for prizes.
//
// It works on the finished bundle, so main.js is test.js without a few things and nothing else:
//   - `bot` of defineGame({ ... })
//   - ctx.bot.active, which is false for everybody who plays, with what stands behind it: if (ctx.bot.active) { ... }
//   - variables and fields that only the test player reads, when what goes into them belongs to it: bot = createBot(ctx)
//   - and then everything that nobody uses any more
// The engine in public/ has no test player either. ctx.bot is there and does nothing.

const ENGINE = '@ploot/engine'
/** Parts of the engine that are a test player themselves. */
const ENGINE_BOTS = ['trooper']
const HANDS = ['move', 'look', 'hold', 'press', 'aimAt', 'goTo']

type Node = AnyNode
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string'
/** Every node with the ones around it, from the outside in. Return false to go no deeper. */
function walk(n: Node, see: (n: Node, around: Node[]) => boolean | void, around: Node[] = []) {
  if (see(n, around) === false) return
  around.push(n)
  for (const v of Object.values(n)) for (const c of Array.isArray(v) ? v : [v]) if (isNode(c)) walk(c, see, around)
  around.pop()
}
const read = (code: string): Program => parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true })
const nameOf = (n: Node | null | undefined) => (n?.type === 'Identifier' ? n.name : null)
const keyOf = (p: { key: Node; computed: boolean }) => (p.computed ? null : p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null)
/** x.bot, whatever x is. */
const isBotOf = (n: Node): n is Extract<Node, { type: 'MemberExpression' }> => n.type === 'MemberExpression' && !n.computed && nameOf(n.property as Node) === 'bot'
const isCtx = (n: Node): boolean => /ctx\d*$/i.test(nameOf(n) ?? (n.type === 'MemberExpression' && !n.computed ? nameOf(n.property as Node) ?? '' : ''))
/** Names whose hands are moved somewhere: b in b.press('jump'). */
function handsIn(tree: Node): Set<string> {
  const names = new Set<string>()
  walk(tree, (n) => { if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed && HANDS.includes(nameOf(n.callee.property as Node) ?? '')) { const name = nameOf(n.callee.object as Node); if (name) names.add(name) } })
  return names
}
/** ctx.bot, x.bot.press, const b = x.bot, or ({ bot }) => bot.press(). Not seat.bot of a computer player in a match, and not an enemy called bot. */
function usesBot(n: Node, around: Node[], hands: Set<string>): boolean {
  if (isBotOf(n)) {
    const up = around.at(-1)
    return isCtx(n.object as Node) || (up?.type === 'MemberExpression' && up.object === n && !up.computed && HANDS.includes(nameOf(up.property as Node) ?? '')) || (up?.type === 'VariableDeclarator' && hands.has(nameOf(up.id) ?? ''))
  }
  return n.type === 'ObjectPattern' && n.properties.some((p) => p.type === 'Property' && keyOf(p) === 'bot' && hands.has(nameOf(p.value.type === 'AssignmentPattern' ? p.value.left as Node : p.value as Node) ?? ''))
}
/** What a condition always is when nobody is a test player. Null: that depends. */
function always(n: Node): boolean | null {
  if (n.type === 'MemberExpression') return !n.computed && nameOf(n.property as Node) === 'active' && isBotOf(n.object as Node) ? false : null
  if (n.type === 'UnaryExpression' && n.operator === '!') { const x = always(n.argument as Node); return x === null ? null : !x }
  if (n.type === 'LogicalExpression' && n.operator !== '??') { const stop = n.operator === '||', a = always(n.left as Node), b = always(n.right as Node); return a === stop || b === stop ? stop : a !== null && b !== null ? !stop : null }
  return null
}
/** Whether a name stands for the thing itself here, and is not only the name of a property. */
function isUse(n: Node, up: Node | undefined): boolean {
  if (!up) return true
  if (up.type === 'MemberExpression') return up.object === n || up.computed
  if (up.type === 'Property' || up.type === 'MethodDefinition' || up.type === 'PropertyDefinition') return up.value === n || up.computed
  return up.type !== 'LabeledStatement' && up.type !== 'BreakStatement' && up.type !== 'ContinueStatement'
}

/** The same text without the test player. Everything else stays in its line and column, so a source map still fits. */
function strip(code: string): string {
  const tree = read(code), cuts: { from: number; to: number; put: string }[] = []
  const gone = (n: { start: number; end: number }) => cuts.some((c) => n.start >= c.from && n.end <= c.to)
  const define = new Set<string>(), bots = new Set<string>(), top = new Map<string, Node | null>(), hands = handsIn(tree)
  for (const s of tree.body) {
    if (s.type === 'ImportDeclaration' && s.source.value === ENGINE) for (const i of s.specifiers) {
      const what = i.type === 'ImportSpecifier' ? (i.imported.type === 'Identifier' ? i.imported.name : String(i.imported.value)) : ''
      if (what === 'defineGame') define.add(i.local.name)
      if (ENGINE_BOTS.includes(what)) bots.add(i.local.name)
    }
    const d = s.type === 'ExportNamedDeclaration' || s.type === 'ExportDefaultDeclaration' ? s.declaration as Node | null : s
    if ((d?.type === 'FunctionDeclaration' || d?.type === 'ClassDeclaration') && d.id) top.set(d.id.name, d)
    if (d?.type === 'VariableDeclaration') for (const v of d.declarations) if (v.id.type === 'Identifier') top.set(v.id.name, v.init ?? null)
  }

  /** One property of { ... } with the comma behind it, if there is one. */
  const property = (n: Extract<Node, { type: 'ObjectExpression' }>, i: number) => ({ from: n.properties[i]!.start, to: n.properties[i + 1]?.start ?? n.end - 1, put: '' })

  // What defineGame gets, also when it was put together before.
  const seen = new Set<Node>()
  const clean = (n: Node | null | undefined): void => {
    if (!n || seen.has(n)) return
    seen.add(n)
    if (n.type === 'Identifier') return clean(top.get(n.name))
    if (n.type === 'CallExpression') { if (n.callee.type === 'MemberExpression' && nameOf(n.callee.property as Node) === 'assign') n.arguments.forEach((a) => clean(a)); return }
    if (n.type !== 'ObjectExpression') return
    n.properties.forEach((p, i) => {
      if (p.type === 'SpreadElement') return clean(p.argument)
      if (keyOf(p) === 'bot') cuts.push(property(n, i))
    })
  }
  walk(tree, (n) => { if (n.type === 'CallExpression' && (define.has(nameOf(n.callee) ?? '') || (n.callee.type === 'MemberExpression' && nameOf(n.callee.property as Node) === 'defineGame'))) n.arguments.forEach((a) => clean(a)) })

  const cut = (n: Node | null | undefined, put: string) => { if (n) cuts.push({ from: n.start, to: n.end, put }) }
  walk(tree, (n) => {
    if (gone(n)) return false
    // The side of a condition where nobody ever comes.
    if (n.type === 'IfStatement' || n.type === 'ConditionalExpression') {
      const is = always(n.test as Node)
      if (is !== null) cut((is ? n.alternate : n.consequent) as Node | null, n.type === 'IfStatement' ? '{}' : '0')
    }
    if (n.type === 'LogicalExpression' && n.operator !== '??' && always(n.left as Node) === (n.operator === '||')) cut(n.right as Node, '0')
    if (n.type === 'MemberExpression' && always(n) === false) { cut(n, 'false'); return false }
  })

  // Functions and classes that are a part of the test player, because they move its hands.
  const KINDS = ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression', 'ClassDeclaration', 'ClassExpression']
  for (const [name, n] of top) if (n && KINDS.includes(n.type)) walk(n, (x, around) => { if (!gone(x) && usesBot(x, around, hands)) bots.add(name) })
  /** Whether this makes a part of the test player. Not a function that would do it later. */
  const calls = (n: Node) => { let yes = false; walk(n, (x) => { if (KINDS.includes(x.type)) return false; if ((x.type === 'CallExpression' || x.type === 'NewExpression') && bots.has(nameOf(x.callee as Node) ?? '')) yes = true }); return yes }
  // Variables, and fields like g.pilot, that nobody reads but the test player.
  const reads = new Set<string>(), writes = new Map<string, { from: number; to: number; put: string; what: Node }[]>()
  const wrote = (name: string, w: { from: number; to: number; put: string; what: Node }) => { writes.set(name, [...(writes.get(name) ?? []), w]) }
  walk(tree, (n, around) => {
    if (gone(n)) return false
    const up = around.at(-1)
    if (n.type === 'AssignmentExpression' && n.operator === '=' && up?.type === 'ExpressionStatement') {
      const left = n.left as Node, field = left.type === 'MemberExpression' && !left.computed ? nameOf(left.property as Node) : null, name = nameOf(left)
      if (field || (name && top.has(name))) wrote(field ? `.${field}` : name!, { from: n.start, to: n.end, put: 'void 0', what: n.right as Node })
    }
    if (n.type === 'ObjectExpression') n.properties.forEach((p, i) => {
      const key = p.type === 'Property' ? keyOf(p) : null
      if (p.type === 'Property' && key) wrote(`.${key}`, { ...property(n, i), what: p.value as Node })
    })
    const name = nameOf(n)
    if (!name || !up) return
    const target = around.at(-2)?.type === 'AssignmentExpression' || up.type === 'AssignmentExpression' ? (up.type === 'AssignmentExpression' ? up : around.at(-2)) as Extract<Node, { type: 'AssignmentExpression' }> : null
    const written = target?.operator === '=' && around.at(up === target ? -2 : -3)?.type === 'ExpressionStatement' && target.left === (up === target ? n : up)
    // Whatever takes a field out by its name counts, also { pilot } = g.
    if (up.type === 'MemberExpression' && up.property === n && !up.computed) { if (!written) reads.add(`.${name}`) }
    else if (up.type === 'Property' && around.at(-2)?.type === 'ObjectPattern' && up.key === n) reads.add(`.${name}`)
    if (top.has(name) && isUse(n, up) && !(up.type === 'VariableDeclarator' && up.id === n) && !(written && up === target)) reads.add(name)
  })
  for (const [name, list] of writes) if (!reads.has(name)) for (const w of list) if (calls(w.what) && !gone({ start: w.from, end: w.to })) cuts.push(w)

  const blank = (s: string) => s.replace(/[^\n]/g, ' ')
  let out = code
  for (const c of cuts.sort((a, b) => b.from - a.from)) { const was = code.slice(c.from, c.to); out = out.slice(0, c.from) + c.put + blank(was).slice(c.put.length) + out.slice(c.to) }
  return out
}

export interface Left { file: string; line?: number }
/**
 * main.js of a build. code and map: its test.js. left: places where something still uses ctx.bot although players can reach
 * it. The hands of the test player do nothing there, but whoever reads the file can see how it plays.
 */
export async function withoutTester(code: string, map: string): Promise<{ code: string; map: string; left: Left[] }> {
  const r = await withoutSecrets(() => esbuild.build({
    stdin: { contents: `${strip(code)}\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(map).toString('base64')}\n`, loader: 'js', sourcefile: 'test.js' },
    bundle: true, write: false, format: 'esm', target: 'es2022', platform: 'browser', external: [ENGINE], legalComments: 'none', logLevel: 'silent', charset: 'utf8', tsconfigRaw: '{}',
    supported: { 'exponent-operator': false }, treeShaking: true, minify: false, sourcemap: 'external', sourcesContent: false, outfile: 'main.js',
  }))
  const out = r.outputFiles.find((f) => f.path.endsWith('.js'))!.text, outMap = r.outputFiles.find((f) => f.path.endsWith('.map'))!.text
  const left: Left[] = [], sources = new SourceMap(JSON.parse(outMap)), tree = read(out), hands = handsIn(tree)
  walk(tree, (n, around) => {
    if (!usesBot(n, around, hands)) return
    const line = out.slice(0, n.start).split('\n'), at = sources.findEntry(line.length - 1, line.at(-1)!.length)
    left.push('originalSource' in at && at.originalSource ? { file: at.originalSource, line: at.originalLine + 1 } : { file: 'main.js' })
  })
  return { code: out, map: outMap, left }
}
