# What San Diego reports — interactive Get It Done map

A static site: `index.html`, `style.css`, `app.js` and the `data/` folder. There is no build step and no server code.

## Run it locally

From the folder that contains `site/`:

```bash
python3 -m http.server 8765 --directory site
```

Then open http://localhost:8765. Opening `index.html` directly from disk won't work, because browsers block the data files from `file://` pages.

## Put it online

Upload the whole `site/` folder to any static host (GitHub Pages, Netlify, Cloudflare Pages, S3 and so on). It's about 10 MB, and each neighborhood's dots are a separate file that loads only when someone opens that neighborhood.

The page loads two things from outside:

- MapLibre GL 4.7.1 from unpkg.com
- the street basemap from OpenFreeMap (tiles.openfreemap.org), which is free and needs no key

If the basemap can't load, the neighborhoods still draw on a plain background.

## Links

The address bar keeps the current view, so any view can be shared. For example:

- `#c=encampments&v=share`: encampments as a share of each neighborhood's requests
- `#m=6-8&n=east-village`: East Village, June to August

## Rebuild the data

The live site does this by itself every day (see `../.github/workflows/pages.yml`). To do it by hand:

`../data-prep/build_data.py` makes everything in `data/`. It takes four arguments: the City's open-requests CSV, the closed-requests CSV for the year, the neighborhoods GeoJSON, and the output folder. It needs pandas and shapely 2.1+.

```bash
python data-prep/build_data.py get_it_done_requests_open_datasd.csv get_it_done_requests_closed_2026_datasd.csv data-prep/neighborhoods.geojson.gz site/data
```

The neighborhood boundaries are saved in `data-prep/neighborhoods.geojson.gz`. To get a fresh copy, query the City's Neighborhoods FeatureServer layer with `outSR=4326&f=geojson`.

Requests are placed in neighborhoods by their latitude and longitude, not by the CSV's community-plan field. The CSV uses 57 planning areas, while the map uses 125 neighborhoods.

Several of the City's request types are merged into one complaint:

- the three graffiti types become "Graffiti"
- the two trash-bin types become "Bins and collection issues"

The full list is the `CATS` table in the script.

"Other" is never ranked as a neighborhood's top complaint. Exact ties go to the complaint whose name comes first alphabetically.
