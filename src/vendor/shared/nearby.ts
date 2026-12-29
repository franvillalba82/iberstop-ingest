// Copied by `npm run ingest-public:sync`. Do not edit here.
/** Places to eat or shop next to a station, worked out from OpenStreetMap. */
export const SERVICE_KINDS = ['cafe', 'food', 'shop'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

export interface NearbyPlace {
  kind: ServiceKind;
  name: string | null;
  /** To the edge of the building, in tens. Zero is on the spot. */
  meters: number;
}

/** GeoJSON order: longitude first. */
type Position = [number, number];

export interface OsmFeature {
  tags: Record<string, string>;
  point?: Position;
  line?: Position[];
  /** Outer outlines, closed. */
  rings?: Position[][];
}

const RADIUS_M = 200;
/** Beside a motorway, what lies further is usually reached by another exit. */
const MOTORWAY_RADIUS_M = 120;
const METERS_PER_DEGREE = 111_195;
const CELL = 0.005;
const MAX_NAME = 80;

const BITS: Record<ServiceKind, number> = { cafe: 1, food: 2, shop: 4 };

const AMENITIES: Record<string, ServiceKind> = {
  cafe: 'cafe',
  bar: 'cafe',
  pub: 'cafe',
  restaurant: 'food',
  fast_food: 'food',
  food_court: 'food',
};
const SHOPS: Record<string, ServiceKind> = { bakery: 'cafe', supermarket: 'shop', mall: 'shop', convenience: 'shop' };
const STATION_SHOPS = ['yes', 'convenience', 'kiosk', 'supermarket'];

export const servicesMask = (places: NearbyPlace[]) => places.reduce((mask, p) => mask | BITS[p.kind], 0);
export const serviceKinds = (mask: number | undefined) => SERVICE_KINDS.filter((kind) => ((mask ?? 0) & BITS[kind]) !== 0);
export const canEat = (mask: number | undefined) => ((mask ?? 0) & (BITS.cafe | BITS.food)) !== 0;

export function serviceKind(tags: Record<string, string>): ServiceKind | null {
  const { amenity = '', shop = '' } = tags;
  if (tags['opening_hours'] === 'closed') return null;
  if (amenity === 'fuel') return STATION_SHOPS.includes(shop) ? 'shop' : null;
  return AMENITIES[amenity] ?? SHOPS[shop] ?? null;
}

/** A road nobody crosses on foot, nor by car without leaving it. */
function isBarrier(tags: Record<string, string>): boolean {
  if (tags['tunnel'] && tags['tunnel'] !== 'no') return false;
  return tags['highway'] === 'motorway' || (tags['highway'] === 'trunk' && tags['oneway'] === 'yes');
}

class Grid<T> {
  private readonly cells = new Map<string, Set<T>>();

  add(positions: Position[], item: T) {
    for (const key of this.keys(positions, 0)) {
      const cell = this.cells.get(key);
      if (cell) cell.add(item);
      else this.cells.set(key, new Set([item]));
    }
  }

  /** Everything in the cells the positions cover, and those around them. */
  near(positions: Position[]): Set<T> {
    return new Set(this.keys(positions, 1).flatMap((key) => [...(this.cells.get(key) ?? [])]));
  }

  private keys(positions: Position[], margin: number): string[] {
    const range = (axis: 0 | 1) => {
      const cells = positions.map((p) => Math.floor(p[axis] / CELL));
      return [cells.reduce((a, b) => Math.min(a, b)) - margin, cells.reduce((a, b) => Math.max(a, b)) + margin] as const;
    };
    const [west, east] = range(0);
    const [south, north] = range(1);
    const keys: string[] = [];
    for (let x = west; x <= east; x += 1) for (let y = south; y <= north; y += 1) keys.push(`${x},${y}`);
    return keys;
  }
}

type Metres = [number, number];
const ORIGIN: Metres = [0, 0];

function nearestOnSegment([ax, ay]: Metres, [bx, by]: Metres): Metres {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
  return [ax + along * dx, ay + along * dy];
}

/** Whether the ring surrounds the origin. */
function surrounds(ring: Metres[]): boolean {
  let inside = false;
  ring.forEach(([x, y], i) => {
    const [px, py] = ring[(i || ring.length) - 1]!;
    if (y > 0 !== py > 0 && ((px - x) * -y) / (py - y) + x > 0) inside = !inside;
  });
  return inside;
}

function crosses(a: Metres, b: Metres, c: Metres, d: Metres): boolean {
  const side = (p: Metres, q: Metres, r: Metres) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

interface Place {
  kind: ServiceKind;
  name: string | null;
  shape: Position[][];
  closed: boolean;
}

/** Prepares the features once, to ask about many stations. */
export function nearbyIndex(features: Iterable<OsmFeature>) {
  const places = new Grid<Place>();
  const areas = new Grid<Position[]>();
  const barriers = new Grid<[Position, Position]>();

  for (const { tags, point, line, rings } of features) {
    if (line && isBarrier(tags)) {
      line.slice(1).forEach((end, i) => barriers.add([line[i]!, end], [line[i]!, end]));
      continue;
    }
    if (tags['highway'] === 'services') for (const ring of rings ?? []) areas.add(ring, ring);
    const kind = serviceKind(tags);
    const shape = rings ?? (point ? [[point]] : null);
    if (!kind || !shape) continue;
    // The name of a fuel station is not that of its shop.
    const name = (tags['amenity'] !== 'fuel' && tags['name']?.trim().slice(0, MAX_NAME)) || null;
    places.add(shape.flat(), { kind, name, shape, closed: rings !== undefined });
  }

  return ({ lat, lng }: { lat: number; lng: number }): NearbyPlace[] => {
    const east = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
    const metres = ([x, y]: Position): Metres => [(x - lng) * east, (y - lat) * METERS_PER_DEGREE];
    const here: Position = [lng, lat];

    const area = [...areas.near([here])].filter((ring) => surrounds(ring.map(metres)));
    const window = [here, ...area.flat()];
    const roads = [...barriers.near(window)].map(([a, b]) => [metres(a), metres(b)] as const);
    const besideMotorway = roads.some(([a, b]) => Math.hypot(...nearestOnSegment(a, b)) <= RADIUS_M);
    const radius = besideMotorway ? MOTORWAY_RADIUS_M : RADIUS_M;
    const outlines = area.map((ring) => ring.map(metres));

    const best = new Map<ServiceKind, NearbyPlace & { exact: number }>();
    for (const place of places.near(window)) {
      const shape = place.shape.map((ring) => ring.map(metres));
      const inside = place.closed && shape.some(surrounds);
      const spot = inside
        ? ORIGIN
        : shape
            .flatMap((ring) => (ring.length === 1 ? ring : ring.slice(1).map((end, i) => nearestOnSegment(ring[i]!, end))))
            .reduce((a, b) => (Math.hypot(...b) < Math.hypot(...a) ? b : a));
      const exact = Math.hypot(...spot);
      if (exact >= (best.get(place.kind)?.exact ?? Number.POSITIVE_INFINITY)) continue;
      const sameArea = () => outlines.some((ring) => surrounds(ring.map(([x, y]): Metres => [x - spot[0], y - spot[1]])));
      if (exact > radius && !sameArea()) continue;
      if (roads.some(([a, b]) => crosses(ORIGIN, spot, a, b))) continue;
      best.set(place.kind, { kind: place.kind, name: place.name, meters: Math.round(exact / 10) * 10, exact });
    }
    return SERVICE_KINDS.flatMap((kind) => {
      const found = best.get(kind);
      return found ? [{ kind, name: found.name, meters: found.meters }] : [];
    });
  };
}
