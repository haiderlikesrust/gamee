import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { kit } from './kit'

// A database made by an earlier version gets what is missing, whichever version that was, and looks like a new one afterwards.

await kit('schema')
const { migrate, SCHEMA } = await import('../src/lib/server/schema')

const open = (d: DatabaseSync) => { d.exec(SCHEMA); migrate(d); return d }
const fresh = () => open(new DatabaseSync(':memory:'))
/** Every table with its columns, and every index with what it says. The order of the columns differs in an older table. */
const shape = (d: DatabaseSync) => ({
  columns: d.prepare(`SELECT m.name t, c.name c, c.type, c."notnull" n, c.dflt_value v FROM sqlite_master m, pragma_table_info(m.name) c WHERE m.type = 'table' ORDER BY 1, 2`).all(),
  indexes: d.prepare(`SELECT name, tbl_name t, sql FROM sqlite_master WHERE type IN ('index', 'trigger') ORDER BY name`).all(),
  // Which words a column takes. The rest of the text of a table differs, because columns came later.
  checks: (d.prepare(`SELECT name, sql FROM sqlite_master WHERE type = 'table' ORDER BY name`).all() as { name: string; sql: string }[]).map((t) => [t.name, t.sql.match(/CHECK\s*\((?:[^()]|\([^()]*\))*\)/g)]),
})

/** What a run is measured by, and purchases that the rules have not looked at. */
const measured = (d: DatabaseSync) => d.exec(`DROP INDEX purchases_new; ALTER TABLE purchases DROP COLUMN noticed; ALTER TABLE item_uses DROP COLUMN value;
  ALTER TABLE sessions DROP COLUMN fair; ALTER TABLE sessions DROP COLUMN told; ALTER TABLE runs DROP COLUMN minutes; ALTER TABLE runs DROP COLUMN fair_boost; ALTER TABLE runs DROP COLUMN fair;`)
/** The list of what rules paid. */
const listed = (d: DatabaseSync) => d.exec('DROP INDEX rounds_rules')
const names = (d: DatabaseSync, type: string, like: string) => (d.prepare('SELECT name FROM sqlite_master WHERE type = ? AND name GLOB ?').all(type, like) as { name: string }[]).map((t) => t.name)
/** Winners who are played again. */
const replays = (d: DatabaseSync) => { for (const t of names(d, 'table', 'fair_*')) d.exec(`DROP TABLE ${t}`); d.exec('DROP INDEX sessions_visitor') }
/** Playing together: its tables, its walls, and the kind of round that the prize of a match is. */
const matches = (d: DatabaseSync) => {
  for (const t of names(d, 'trigger', '*')) d.exec(`DROP TRIGGER ${t}`)
  for (const t of ['prize_seats', 'beats', 'seats', 'matches']) d.exec(`DROP TABLE ${t}`)
  d.exec('ALTER TABLE sessions DROP COLUMN room; ALTER TABLE versions DROP COLUMN rooms')
  const { sql } = d.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'rounds'`).get() as { sql: string }, on = d.prepare(`SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'rounds' AND sql IS NOT NULL`).all() as { sql: string }[]
  d.exec(sql.replace(/^CREATE TABLE "?rounds"?/, 'CREATE TABLE was').replace(`,'match')`, ')')); d.exec('INSERT INTO was SELECT * FROM rounds; DROP TABLE rounds; ALTER TABLE was RENAME TO rounds')
  for (const i of on) d.exec(i.sql)
}
/** With rows in it, as a site that has run for a while has them. */
const used = (d: DatabaseSync) => d.exec(`PRAGMA foreign_keys = OFF;
  INSERT INTO purchases(id, game_id, wallet, item_id, coin, signature, created_at) VALUES('p1','g','ann','sword','100','s1',1);
  INSERT INTO rounds(id, game_id, kind, contest_id, rules, status, starts_at, ends_at, created_at, settled_at) VALUES('r1','g','rules','rules','{}','done',0,1,0,1);`)

test.each([['neither part', [measured, listed]], ['only the list of what rules paid', [measured]], ['only what a run is measured by', [listed]], ['no matches', [matches]], ['no replays', [replays]],
  ['matches, and nothing of the rest', [measured, listed, replays]], ['replays, and nothing of the rest', [measured, listed, matches]], ['none of it', [measured, listed, matches, replays]], ['everything', []]])('a database that has %s', (_, without) => {
  const d = fresh()
  used(d)
  for (const drop of without) drop(d)
  open(d)
  expect(shape(d)).toEqual(shape(fresh()))
  // Nothing that was bought before is looked at again, so no rule pays twice for it.
  expect(d.prepare('SELECT id, noticed FROM purchases').all()).toEqual([{ id: 'p1', noticed: 1 }])
  expect(d.prepare(`SELECT id FROM rounds INDEXED BY rounds_rules WHERE game_id = 'g' AND kind = 'rules' AND settled_at IS NOT NULL ORDER BY settled_at DESC`).all()).toEqual([{ id: 'r1' }])
  // The web server and the worker both do this, and every start does it again.
  open(d)
  expect(shape(d)).toEqual(shape(fresh()))
})
