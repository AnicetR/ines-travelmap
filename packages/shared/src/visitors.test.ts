import { describe, expect, it } from 'vitest'
import { buildSampleTrip } from './sample'
import { forVisitors, hideAddresses } from './stats'
import type { Place, Trip } from './schema'

const places = (t: Trip) => t.days.flatMap((d) => d.items.flatMap((i) => (i.type === 'place' ? [i.place] : [])))

describe('addresses on the customer site', () => {
  const base = buildSampleTrip()
  const [a, b] = places(base)
  const withAddresses = (hideFirst: boolean): Trip => {
    const t = structuredClone(base)
    const ps = places(t)
    ps[0].address = '1-2-3 Yumoto'; ps[0].hideAddress = hideFirst || undefined
    ps[1].address = '4-5-6 Gora'
    return t
  }

  it('removes the address of places set to hide it, and only those', () => {
    const ps = places(hideAddresses(withAddresses(true)))
    expect(ps[0].address).toBeUndefined()
    expect('address' in ps[0]).toBe(false)
    expect(ps[1].address).toBe('4-5-6 Gora')
  })

  it('shows addresses by default and does not touch the editor copy', () => {
    const t = withAddresses(true)
    hideAddresses(t)
    expect(places(t)[0].address).toBe('1-2-3 Yumoto')
    expect(places(forVisitors(withAddresses(false)))[0].address).toBe('1-2-3 Yumoto')
  })

  it('combines with the hidden figures', () => {
    const t = withAddresses(true)
    const out = forVisitors(t)
    expect(places(out)[0].address).toBeUndefined()
    void a; void b; void ({} as Place)
  })
})
