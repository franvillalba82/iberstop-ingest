"""Takes from an OpenStreetMap extract what is needed to look for places near a station.

python osm_extract.py <extract.osm.pbf> <output.jsonl>
Writes one feature per line: {"tags": {...}, "point" | "line" | "rings": positions as [lng, lat]}.
"""
import json
import os
import sys
import tempfile

import osmium
from osmium.filter import TagFilter

AMENITIES = ('cafe', 'bar', 'pub', 'restaurant', 'fast_food', 'food_court')
SHOPS = ('bakery', 'supermarket', 'mall', 'convenience')
PLACES = [('amenity', v) for v in AMENITIES] + [('shop', v) for v in SHOPS] + [('amenity', 'fuel'), ('highway', 'services')]
ROADS = [('highway', 'motorway'), ('highway', 'trunk')]
KEPT = ('amenity', 'shop', 'highway', 'name', 'opening_hours', 'oneway', 'tunnel')


def position(location):
    return [round(location.lon, 6), round(location.lat, 6)]


def feature(item):
    tags = {k: item.tags[k] for k in KEPT if k in item.tags}
    road = tags.get('highway') in ('motorway', 'trunk')
    if item.is_node():
        return None if road else {'tags': tags, 'point': position(item.location)}
    if item.is_way():
        line = [position(n.location) for n in item.nodes if n.location.valid()]
        return {'tags': tags, 'line': line} if road and len(line) > 1 else None
    if item.is_area() and not road:
        return {'tags': tags, 'rings': [[position(n.location) for n in ring] for ring in item.outer_rings()]}
    return None


def main(source, target):
    wanted = TagFilter(*PLACES, *ROADS)
    with tempfile.TemporaryDirectory() as folder:
        # Only the nodes these need are kept, so the whole country fits in memory.
        small = os.path.join(folder, 'small.osm.pbf')
        with osmium.BackReferenceWriter(small, ref_src=source, overwrite=True) as writer:
            for item in osmium.FileProcessor(source).with_filter(wanted):
                writer.add(item)
        count = 0
        with open(target, 'w', encoding='utf-8') as out:
            for item in osmium.FileProcessor(small).with_areas(wanted).with_filter(wanted):
                found = feature(item)
                if found:
                    out.write(json.dumps(found, ensure_ascii=False, separators=(',', ':')) + '\n')
                    count += 1
    print(f'{count} features')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
