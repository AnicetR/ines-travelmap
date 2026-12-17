import type { Coord, Day, DayItem, Leg, LegMode, LngLat, Place, PlaceKind, Trip } from './schema'
import { ascentDescent, greatCircle, hikeDurationS, legInputHash, pathDistance, googleMapsUrl } from './geo'

/** Hand-written sample trip used to design the viewer (straight-line legs, no photos). */

let n = 0
const id = (p: string) => `${p}${++n}`

function place(kind: PlaceKind, name: string, coord: LngLat, extra: Partial<Place> = {}): Place {
  return { id: id('pl'), kind, name, coord, photoIds: [], googleMapsUrl: googleMapsUrl(name), ...extra }
}

function leg(mode: LegMode, from: Place, to: Place, extra: Partial<Leg> & { shape?: LngLat[]; climb?: number } = {}): Leg {
  const { shape, climb, ...rest } = extra
  const via = shape ?? []
  let coords: Coord[] = mode === 'flight'
    ? (greatCircle(from.coord, to.coord) as Coord[])
    : ([from.coord, ...via, to.coord] as Coord[])
  if (mode === 'hike' && climb !== undefined) {
    // synthetic, smooth elevation profile for the sample
    const dense: Coord[] = []
    for (let i = 0; i < coords.length - 1; i++) {
      for (let s = 0; s < 12; s++) {
        const f = s / 12
        dense.push([coords[i][0] + (coords[i + 1][0] - coords[i][0]) * f, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * f])
      }
    }
    dense.push(coords[coords.length - 1])
    const base = 800
    coords = dense.map((c, i) => {
      const t = i / (dense.length - 1)
      const z = base + climb * (t < 0.7 ? t / 0.7 : 1 - (t - 0.7) / 3) + Math.sin(t * 18) * 6
      return [c[0], c[1], Math.round(z)] as Coord
    })
  }
  const distanceM = pathDistance(coords)
  const { ascent, descent } = ascentDescent(coords)
  const isHike = mode === 'hike'
  return {
    id: id('lg'), mode, fromPlaceId: from.id, toPlaceId: to.id, via,
    path: { source: 'straight', coords, inputHash: legInputHash({ mode, via }, from.coord, to.coord) },
    distanceM,
    durationS: isHike ? hikeDurationS(distanceM, ascent, descent) : undefined,
    ascentM: isHike ? ascent : undefined,
    descentM: isHike ? descent : undefined,
    ...rest
  }
}

const P = (p: Place): DayItem => ({ type: 'place', place: p })
const L = (l: Leg): DayItem => ({ type: 'leg', leg: l })

export function buildSampleTrip(): Trip {
  n = 0
  // Day 1
  const odawara = place('station', 'Odawara Station', [139.1552, 35.2563], { nameLocal: '小田原駅',  description: 'Shinkansen and Tokaido Line hub. Meet your driver here.' })
  const yumoto = place('station', 'Hakone-Yumoto Station', [139.1070, 35.2325], { nameLocal: '箱根湯本駅',  description: 'Gateway to Hakone. Local shops and manju bakeries line the street towards the river.' })
  const gora = place('station', 'Gora Station', [139.0536, 35.2506], { nameLocal: '強羅駅',  description: 'Top of the Hakone Tozan Railway, where the funicular starts.' })
  const owakudani = place('viewpoint', 'Owakudani Valley', [138.9984, 35.2440], { nameLocal: '大涌谷', 
    highlight: 'Volcanic valley',
    description: 'Sulphur vents, a short boardwalk, and the famous black eggs. On a clear morning **Mount Fuji** rises straight behind the steam.',
    website: 'https://www.hakone-ropeway.com'
  })
  const togendai = place('station', 'Togendai Port', [138.9857, 35.2266], { nameLocal: '桃源台港',  description: 'Board the Lake Ashi sightseeing ship here.' })
  const motohakone = place('checkpoint', 'Moto-Hakone Port', [139.0230, 35.1999], { nameLocal: '元箱根港',  description: 'Arrival point across the lake, close to the old cedar avenue.' })
  const cedar = place('viewpoint', 'Old Tokaido Cedar Avenue', [139.0300, 35.2030], { nameLocal: '旧東海道杉並木',  highlight: 'Edo-period road', description: 'Four hundred year old cedars line a stretch of the original Tokaido highway.' })
  const ryokan = place('ryokan', 'Hakone Lakeside Ryokan', [139.0262, 35.2020], {
    highlight: 'Selected lodging',
    description: 'Traditional ryokan with a private onsen and kaiseki dinner. Rooms face the lake, with Fuji visible on clear evenings.',
    website: 'https://example.com/ryokan', phone: '+81 460 00 0000', address: 'Moto-Hakone, Hakone, Kanagawa'
  })
  const day1: Day = {
    id: id('d'), title: 'ODAWARA–HAKONE', date: '2027-04-12',
    summary: '- Meet at **Odawara Station** and head into the mountains\n- Ropeway over the steaming **Owakudani** valley\n- Lake Ashi cruise, then a quiet walk under the cedars\n- Dinner and onsen at the ryokan',
    items: [
      P(odawara),
      L(leg('train', odawara, yumoto, { label: 'Hakone Tozan Line', note: 'Departs 09:12 · 15 min', shape: [[139.1350, 35.2480]], durationS: 900 })),
      P(yumoto),
      L(leg('train', yumoto, gora, { label: 'Hakone Tozan Railway', note: 'Switchbacks through hydrangea slopes', shape: [[139.0900, 35.2350], [139.0700, 35.2420]], durationS: 2400 })),
      P(gora),
      L(leg('cablecar', gora, owakudani, { label: 'Funicular and Hakone Ropeway', shape: [[139.0300, 35.2480], [139.0050, 35.2470]], durationS: 1500 })),
      P(owakudani),
      L(leg('cablecar', owakudani, togendai, { label: 'Hakone Ropeway', durationS: 1000 })),
      P(togendai),
      L(leg('ferry', togendai, motohakone, { label: 'Lake Ashi cruise', note: 'Pirate-ship style sightseeing boat', shape: [[139.0000, 35.2150]], durationS: 1500 })),
      P(motohakone),
      L(leg('walk', motohakone, cedar, { label: 'Cedar avenue', shape: [[139.0262, 35.2012]] })),
      P(cedar),
      L(leg('walk', cedar, ryokan, { shape: [[139.0285, 35.2025]] })),
      P(ryokan)
    ]
  }

  // Day 2
  const gotemba = place('restaurant', 'Gotemba Soba Lunch', [138.9344, 35.3076], { highlight: 'Lunch stop', description: 'Handmade soba with a view of Fuji across the plain.' })
  const kawaguchiko = place('station', 'Kawaguchiko Station', [138.7686, 35.4985], { nameLocal: '河口湖駅',  description: 'Main station for the Five Lakes area. Rental bikes and buses leave from here.' })
  const hotel = place('lodging', 'Lakeside Fuji View Hotel', [138.7576, 35.5086], {
    highlight: 'Selected lodging',
    description: 'Every room faces Mount Fuji across Lake Kawaguchi. Rooftop open-air bath.',
    website: 'https://example.com/fuji-hotel', phone: '+81 555 00 0000'
  })
  const cafe = place('cafe', 'Lakeside Coffee', [138.7640, 35.5040], { description: 'Small roaster by the water. Good spot for the late afternoon light.' })
  const day2: Day = {
    id: id('d'), title: 'HAKONE–KAWAGUCHIKO', date: '2027-04-13',
    summary: '- Private car through the **Gotemba** plain\n- Soba lunch with a view of the mountain\n- Arrive at Lake Kawaguchi in time for sunset\n- Evening free to walk the lakeshore',
    items: [
      P(ryokan),
      L(leg('taxi', ryokan, gotemba, { label: 'Private taxi', note: 'About 1 h', shape: [[139.0010, 35.2400], [138.9600, 35.2800]], durationS: 3600 })),
      P(gotemba),
      L(leg('car', gotemba, kawaguchiko, { label: 'Private taxi', note: 'About 1 h 15', shape: [[138.8700, 35.3600], [138.8200, 35.4300]], durationS: 4500 })),
      P(kawaguchiko),
      L(leg('walk', kawaguchiko, cafe, { shape: [[138.7660, 35.5010]] })),
      P(cafe),
      L(leg('walk', cafe, hotel, { shape: [[138.7600, 35.5060]] })),
      P(hotel)
    ]
  }

  // Day 3
  const shimoyoshida = place('station', 'Shimoyoshida Station', [138.8040, 35.4960], { nameLocal: '下吉田駅',  description: 'Small local station. The pagoda path starts 5 minutes away.' })
  const chureito = place('viewpoint', 'Chureito Pagoda', [138.8010, 35.5013], { nameLocal: '忠霊塔', 
    highlight: 'Iconic view',
    description: 'A 400-step climb ends at the classic postcard: five-storey pagoda, cherry blossom (in April) and Mount Fuji behind. Go early to avoid crowds.'
  })
  const arakura = place('shrine', 'Arakura Sengen Shrine', [138.8000, 35.4990], { nameLocal: '新倉富士浅間神社',  description: 'Quiet shrine at the foot of the steps.' })
  const oishi = place('viewpoint', 'Oishi Park', [138.7475, 35.5208], { nameLocal: '大石公園',  highlight: 'Lakeshore gardens', description: 'Flower fields with the most open view of Fuji from the north shore.' })
  const day3: Day = {
    id: id('d'), title: 'KAWAGUCHIKO', date: '2027-04-14',
    summary: '- Morning train to **Shimoyoshida**\n- Climb to **Chureito Pagoda** for the classic view\n- Afternoon at **Oishi Park** on the lake',
    items: [
      P(hotel),
      L(leg('train', hotel, shimoyoshida, { label: 'Fujikyu Line', note: '15 min', shape: [[138.7700, 35.4990]], durationS: 900 })),
      P(shimoyoshida),
      L(leg('walk', shimoyoshida, arakura, { shape: [[138.8020, 35.4975]] })),
      P(arakura),
      L(leg('hike', arakura, chureito, { label: '398 steps to the pagoda', shape: [[138.8003, 35.5000]], climb: 140 })),
      P(chureito),
      L(leg('car', chureito, oishi, { label: 'Private taxi', shape: [[138.7800, 35.5100]], durationS: 1200 })),
      P(oishi)
    ]
  }

  return {
    id: 'sample-fuji', slug: 'fuji-sample', showStats: { distance: true, duration: true, elevation: true },
    title: '100 Views of Mount Fuji',
    intro: 'A slow journey around the mountain: ropeways over Hakone, a lake cruise, ryokan evenings, and the classic views from **Chureito Pagoda**.\n\nThis is sample data for the viewer, with straight-line routes.',
    cta: { label: 'View Quote', url: 'https://example.com/quote' },
    days: [day1, day2, day3],
    updatedAt: new Date().toISOString()
  }
}
