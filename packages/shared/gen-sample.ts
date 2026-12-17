import { writeFileSync } from 'node:fs'
import { buildSampleTrip } from './src/sample'
const trip = buildSampleTrip()
const out = process.argv[2] ?? 'trip.json'
writeFileSync(out, JSON.stringify(trip, null, 2))
console.log('wrote', out, trip.days.length, 'days')
