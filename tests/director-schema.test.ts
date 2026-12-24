import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vitest'
import { kit } from './kit'

// A database from before creators could direct the build gets the new tables and columns, and every row in it stays as it was.

const k = await kit('director-schema')
const { migrate, SCHEMA } = await import('../src/lib/server/schema')
const { cannotWin, settingsOf } = await import('../src/lib/server/lookup')

/** What it looked like before: the new things are taken out again. */
function older(): DatabaseSync {
  const d = new DatabaseSync(':memory:')
  d.exec(SCHEMA); migrate(d)
  d.exec(`DROP TABLE tryouts; DROP TABLE diary; DROP INDEX jobs_card;
    ALTER TABLE jobs DROP COLUMN card; ALTER TABLE jobs DROP COLUMN care; ALTER TABLE jobs DROP COLUMN maker; ALTER TABLE versions DROP COLUMN maker; ALTER TABLE versions DROP COLUMN cost; ALTER TABLE versions DROP COLUMN back_to;
    INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, settings, creator, treasury, target_usd, version_n, created_at)
      VALUES('g','frost','live','p','fps','claude','Frost','FROST','d','/x','{}','{"dials":{"enemySpeed":1.4},"wishes":{"core":"Slow bullets"}}','ann','safe',1,2,1);
    INSERT INTO jobs(id, game_id, kind, milestone, status, budget_usd, spent_usd, created_at, finished_at) VALUES('j','g','milestone','core','passed',5,3,1,2);
    INSERT INTO versions(game_id, n, job_id, status, notes, created_at) VALUES('g',1,NULL,'archived','One',1),('g',2,'j','live','Two',2);`)
  return d
}
const rows = (d: DatabaseSync) => ['games', 'jobs', 'versions'].map((t) => d.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all())

test('an old database opens twice, with the same rows and with everything new', () => {
  const d = older(), before = rows(d)
  for (let i = 0; i < 2; i++) { d.exec(SCHEMA); migrate(d) }
  const after = rows(d)
  // Only the new columns are more, and all of them are empty.
  for (const [t, list] of before.entries()) expect(after[t]).toEqual(list.map((r) => expect.objectContaining(r as object)))
  expect(after[1]).toEqual([expect.objectContaining({ card: null, care: null, maker: null })])
  expect(after[2]).toEqual([1, 2].map(() => expect.objectContaining({ maker: null, cost: null, back_to: null })))
  expect(d.prepare(`SELECT name FROM sqlite_master WHERE name IN ('tryouts','diary','jobs_card','tryouts_one','tryouts_due') ORDER BY name`).all().map((r) => r.name)).toEqual(['diary', 'jobs_card', 'tryouts', 'tryouts_due', 'tryouts_one'])
})

test('a release from before writes its rows as always while both run', () => {
  const d = older(); d.exec(SCHEMA); migrate(d)
  d.exec(`INSERT INTO jobs(id, game_id, kind, milestone, instructions, status, budget_usd, created_at) VALUES('k','g','request',NULL,'Red doors','queued',500000,3);
    INSERT INTO versions(game_id, n, job_id, status, notes, playtest, created_at) VALUES('g',3,'k','archived','Three',NULL,3);`)
  expect(d.prepare(`SELECT card, status FROM jobs WHERE id = 'k'`).get()).toEqual({ card: null, status: 'queued' })
})

test('only one version waits for the creator at a time', () => {
  const d = older(); d.exec(SCHEMA); migrate(d)
  const add = (id: string, status: string) => d.prepare(`INSERT INTO tryouts(id, game_id, job_id, status, base_n, notes, made_at, ends_at) VALUES(?,'g','j',?,2,'',1,2)`).run(id, status)
  add('a', 'live'); add('b', 'open'); add('c', 'back')
  expect(() => add('d', 'open')).toThrow(/UNIQUE/)
})

test('old settings say nothing about a build, and the two wallets that never win are the same for everybody who asks', async () => {
  const g = await k.game()
  expect(settingsOf(k.row(g.id))).not.toHaveProperty('build')
  const row = k.row(g.id)
  expect([...cannotWin(row)]).toEqual([row.creator, row.treasury])
})
