"""Build the website's data files from the City of San Diego Get It Done CSVs.

Usage:
  python build_data.py OPEN_CSV CLOSED_2026_CSV NEIGHBORHOODS_GEOJSON OUT_DIR

OPEN_CSV        get_it_done_requests_open_datasd.csv
CLOSED_2026_CSV get_it_done_requests_closed_2026_datasd.csv
NEIGHBORHOODS   the City's Neighborhoods feature service as GeoJSON (WGS84), plain or .gz;
                a copy is in data-prep/neighborhoods.geojson.gz
OUT_DIR         site/data

Needs pandas and shapely (2.1+).
"""
import sys, json, re, os, gzip, hashlib
import pandas as pd, numpy as np, shapely
from shapely.geometry import shape, mapping
from shapely.ops import unary_union, polylabel
from shapely import make_valid, STRtree

open_csv, closed_csv, gj, out = sys.argv[1:5]
YEAR = 2026

# service_name -> display category. Anything not listed falls into "Other".
CATS = {
  'Illegal Dumping': 'Illegal dumping', 'Parking - 72-Hours': 'Parked over 72 hours', 'Encampment': 'Encampments',
  'Parking Violation': 'Illegal parking', 'Missed Collection': 'Missed trash pickup',
  'Graffiti - Public': 'Graffiti', 'Graffiti - Code Enforcement': 'Graffiti', 'Graffiti - Private': 'Graffiti',
  'Pothole': 'Potholes', 'Parks Issue': 'Park issues', 'Street Light Maintenance': 'Street lights',
  'Environmental Services Code Compliance': 'Waste code violations', 'ROW Maintenance': 'Signs and striping',
  'Traffic Sign Maintenance': 'Signs and striping', 'Oversized Vehicle': 'Oversized vehicles',
  'Tree Maintenance': 'Trees', 'Traffic Signal Issue': 'Traffic signals', 'Traffic Signal Timing': 'Traffic signal timing',
  'Sidewalk Repair Issue': 'Sidewalk repair', 'Dead Animal': 'Dead animals',
  'Trash/Recycling Collection': 'Bins and collection issues', 'ESD Collections': 'Bins and collection issues',
  'Vegetation Encroachment': 'Overgrown vegetation', 'Weed Cleanup': 'Overgrown vegetation',
  'Building and Land Use Enforcement': 'Building and land use', 'Development Services - Code Enforcement': 'Building and land use',
  'Stormwater': 'Storm drains', 'Stormwater Code Enforcement': 'Stormwater violations',
  'Traffic Engineering': 'Traffic safety requests', 'Waste on Private Property': 'Waste on private property',
  'Street Sweeping': 'Street sweeping', 'STRO Violation': 'Short-term rental violations',
  'Pavement Maintenance': 'Pavement and curbs',
}
STATUS = {'Closed': 0, 'In Process': 1, 'New': 2, 'Referred': 3}

o = pd.read_csv(open_csv, dtype=str); c = pd.read_csv(closed_csv, dtype=str)
d = pd.concat([o, c], ignore_index=True).drop_duplicates('service_request_id').reset_index(drop=True)
d['dt'] = pd.to_datetime(d.date_requested)
d = d[d.dt.dt.year == YEAR].copy()
d['lat'] = pd.to_numeric(d.lat, errors='coerce'); d['lng'] = pd.to_numeric(d.lng, errors='coerce')
d = d[d.lat.notna() & d.lng.notna()]
d['cat'] = d.service_name.map(CATS).fillna('Other')

# neighborhoods: dissolve duplicate names, assign each request by point-in-polygon
g = json.load(gzip.open(gj) if gj.endswith('.gz') else open(gj)); by = {}
for f in g['features']:
    by.setdefault(f['properties']['NAME'].strip(), []).append(make_valid(shape(f['geometry'])))
names = sorted(by); geoms = [unary_union(by[n]) for n in names]
q = STRtree(geoms).query(shapely.points(d.lng.values, d.lat.values), predicate='within')
s = pd.Series(q[1], index=d.index[q[0]]); s = s[~s.index.duplicated()]
d['nb'] = s; d = d[d.nb.notna()].copy(); d['nb'] = d.nb.astype(int)

FIX = {"O'FARRELL": "O'Farrell", 'MT HOPE': 'Mt. Hope', 'RANCHO PENASQUITOS': 'Rancho Peñasquitos', 'RIDGEVIEW/WEBSTER': 'Ridgeview/Webster',
       'AZALEA/HOLLYWOOD PARK': 'Azalea/Hollywood Park', 'CORE-COLUMBIA': 'Core-Columbia', 'COLINA DEL SOL': 'Colina del Sol',
       'ROSEVILLE / FLEET RIDGE': 'Roseville/Fleet Ridge'}
nice = lambda n: FIX.get(n, n.title())
slug = lambda n: re.sub(r'[^a-z0-9]+', '-', n.lower()).strip('-')

cats = d.cat.value_counts().index.tolist()          # by volume
if 'Other' in cats: cats.remove('Other'); cats.append('Other')
ci = {k: i for i, k in enumerate(cats)}
months = 12
counts = np.zeros((len(names), len(cats), months), dtype=int)
np.add.at(counts, (d.nb.values, d.cat.map(ci).values, d.dt.dt.month.values - 1), 1)

# boundaries, lightly simplified without opening gaps between neighbors
simp = shapely.coverage_simplify(geoms, 0.00006)
feats, labels = [], []
for i, (n, x) in enumerate(zip(names, simp)):
    x = shapely.set_precision(x, 0.00001)
    feats.append({'type': 'Feature', 'id': i, 'properties': {'i': i, 'name': nice(n), 'slug': slug(n)}, 'geometry': mapping(x)})
    big = max(getattr(geoms[i], 'geoms', [geoms[i]]), key=lambda p: p.area)
    p = polylabel(big, 0.0002)
    labels.append({'type': 'Feature', 'properties': {'i': i, 'name': nice(n)}, 'geometry': {'type': 'Point', 'coordinates': [round(p.x, 5), round(p.y, 5)]}})
os.makedirs(os.path.join(out, 'points'), exist_ok=True)
json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(out, 'neighborhoods.geojson'), 'w'), separators=(',', ':'))
json.dump({'type': 'FeatureCollection', 'features': labels}, open(os.path.join(out, 'labels.geojson'), 'w'), separators=(',', ':'))

def tidy(t):
    if not isinstance(t, str) or not t.strip(): return ''
    t = re.sub(r'\s+', ' ', t.strip())
    return t[0] + t[1:].lower() if t.isupper() else t
d['detail'] = d.service_name_detail.map(tidy)
details = [''] + sorted(set(d.detail) - {''}); di = {k: i for i, k in enumerate(details)}
last = d.dt.max()
# the dots refer to categories and details by position, so both files carry a signature of those lists
sig = hashlib.sha256(json.dumps([cats, details]).encode()).hexdigest()[:10]
json.dump({
    'sig': sig, 'year': YEAR, 'through': last.strftime('%Y-%m-%d'), 'categories': cats, 'details': details,
    'status': ['Closed', 'In process', 'New', 'Referred'],
    'neighborhoods': [{'name': nice(n), 'slug': slug(n)} for n in names],
    'counts': counts.tolist(), 'mapped': int(len(d)),
}, open(os.path.join(out, 'summary.json'), 'w'), separators=(',', ':'), ensure_ascii=False)

# one columnar file of points per neighborhood, loaded when someone zooms in
X0, Y0 = -117.3, 32.5
for i, n in enumerate(names):
    p = d[d.nb == i].sort_values('dt')
    json.dump({
        'sig': sig,
        'x': ((p.lng - X0) * 1e5).round().astype(int).tolist(), 'y': ((p.lat - Y0) * 1e5).round().astype(int).tolist(),
        'c': p.cat.map(ci).tolist(), 't': p.dt.dt.day_of_year.tolist(), 's': p.status.map(STATUS).fillna(1).astype(int).tolist(),
        'k': p.detail.map(di).tolist(),
    }, open(os.path.join(out, 'points', slug(n) + '.json'), 'w'), separators=(',', ':'))
print('requests mapped', len(d), 'categories', len(cats), 'details', len(details), 'through', last)
