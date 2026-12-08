// Writes the demo EV documents into MongoDB so the "Database" source shows a full report.
//
//   npm run seed:demo                 -> ATSDB.ev_demo (or the collection in src/config.json "ev")
//   npm run seed:demo -- my_coll      -> another collection
//
// Only documents whose _id starts with "demo-" are replaced; nothing else in the collection is
// touched. Dates are relative to today, so re-run it to bring the sessions up to date.
// Uses MONGO_URL / MONGO_DB like the app (defaults mongodb://localhost:27017, ATSDB).

import { readFileSync } from 'node:fs'
import { MongoClient } from 'mongodb'
import { makeDemoDocs } from '../src/ev/demoData.ts'

const MONGO_URL = process.env.MONGO_URL ?? 'mongodb://localhost:27017'
const MONGO_DB = process.env.MONGO_DB ?? 'ATSDB'

const config = JSON.parse(readFileSync(new URL('../src/config.json', import.meta.url), 'utf8'))
const collectionName: string = process.argv[2] ?? config.ev?.collection ?? 'ev_demo'
if (!/^[A-Za-z0-9_.-]+$/.test(collectionName)) {
  console.error(`"${collectionName}" is not a valid collection name.`)
  process.exit(1)
}

const docs = makeDemoDocs(config.dbQuery?.projects, config.dbQuery?.phases)
const client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 5000 })
try {
  await client.connect()
  const coll = client.db(MONGO_DB).collection(collectionName)
  const removed = await coll.deleteMany({ _id: { $regex: '^demo-' } as never })
  const inserted = await coll.insertMany(docs as never[], { ordered: true })
  await coll.createIndex({ project: 1, phase: 1, start_time: 1 })
  await coll.createIndex({ spec_name: 1, start_time: 1 })
  const total = await coll.countDocuments()
  console.log(
    `${MONGO_DB}.${collectionName}: replaced ${removed.deletedCount} old demo documents with ${inserted.insertedCount} new ones (${total} documents in the collection).`,
  )
} catch (err) {
  console.error(`Seeding failed: ${err instanceof Error ? err.message : String(err)}. Check that MongoDB is running at ${MONGO_URL}.`)
  process.exitCode = 1
} finally {
  await client.close()
}
