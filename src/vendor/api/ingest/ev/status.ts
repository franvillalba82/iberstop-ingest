// Copied by `npm run ingest-public:sync`. Do not edit here.
import type { EvPointStatus } from '../../../shared/index.ts';
import { pointStatus } from '../../ev/status.ts';
import { evSiteId } from './sites.ts';
import { child, children, descendants, streamElements, textOf, type XmlNode } from './xml.ts';

export interface EvSiteStatus {
  points: Record<string, EvPointStatus>;
  priceKwhMilli: number | null;
  priceNote: string | null;
}

export interface EvStatusFeed {
  publicationAt: string;
  sites: Map<string, EvSiteStatus>;
}

interface PointPrice {
  kwh: number;
  perMinute: number;
  flat: number;
}

/** MOBI.E puts each price in `minimumDeliveryFee`, qualified by the pricing policy. */
function pointPrice(point: XmlNode): PointPrice | null {
  const price = { kwh: 0, perMinute: 0, flat: 0 };
  for (const policy of descendants(point, 'energyPricingPolicy')) {
    const value = Number(textOf(child(policy, 'minimumDeliveryFee')));
    if (!(value > 0 && value < 100)) continue;
    const kind = textOf(child(policy, 'pricingPolicy'));
    if (kind === 'pricePerDeliveryUnit' && value < 5) price.kwh = value;
    else if (kind === 'pricePerChargingTime') price.perMinute = value;
    else if (kind === 'flatRate') price.flat = value;
  }
  return price.kwh > 0 || price.perMinute > 0 || price.flat > 0 ? price : null;
}

/** A price per kWh says the most; between tariffs without one, the cheaper minute. */
const compare = (a: PointPrice, b: PointPrice) =>
  Number(b.kwh > 0) - Number(a.kwh > 0) || a.kwh - b.kwh || a.perMinute - b.perMinute || a.flat - b.flat;

const euros = (value: number) => value.toFixed(2).replace('.', ',');

function priceNote(price: PointPrice): string | null {
  const extras = [
    price.perMinute > 0 ? `${euros(price.perMinute)} €/min` : null,
    price.flat > 0 ? `${euros(price.flat)} € por sesión` : null,
  ].filter(Boolean);
  if (extras.length === 0) return null;
  // Without a price per kWh these are the whole tariff, not something on top.
  return price.kwh > 0 ? `Más ${extras.join(' y ')}` : extras.join(' y ');
}

export function toSiteStatus(node: XmlNode): EvSiteStatus {
  const points: Record<string, EvPointStatus> = {};
  let best: PointPrice | null = null;
  for (const station of children(node, 'energyInfrastructureStationStatus')) {
    for (const point of children(station, 'refillPointStatus')) {
      const ref = child(point, 'reference')?.attrs.id;
      if (!ref) continue;
      points[ref] = pointStatus(textOf(child(point, 'status')));
      const price = pointPrice(point);
      if (price && (!best || compare(price, best) < 0)) best = price;
    }
  }
  return {
    points,
    priceKwhMilli: best && best.kwh > 0 ? Math.round(best.kwh * 1000) : null,
    priceNote: best ? priceNote(best) : null,
  };
}

export async function parseStatus(chunks: AsyncIterable<Uint8Array | string>): Promise<EvStatusFeed> {
  let publicationAt = '';
  const sites = new Map<string, EvSiteStatus>();
  await streamElements(chunks, new Set(['publicationTime', 'energyInfrastructureSiteStatus']), (node) => {
    if (node.name === 'publicationTime') {
      publicationAt = textOf(node) ?? '';
      return;
    }
    const id = child(node, 'reference')?.attrs.id;
    if (id) sites.set(evSiteId('PT', id), toSiteStatus(node));
  });
  const at = Date.parse(publicationAt);
  // A time in the future would keep old availability looking fresh for ever.
  if (Number.isNaN(at) || at > Date.now() + 3_600_000) throw new Error('Status feed with an invalid publication time');
  return { publicationAt: new Date(at).toISOString(), sites };
}
