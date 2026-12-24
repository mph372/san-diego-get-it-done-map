# What San Diego reports, neighborhood by neighborhood

**Live site: https://mph372.github.io/san-diego-get-it-done-map/**

Created by Mason Herron. Questions or issues? Email [mpherron@gmail.com](mailto:mpherron@gmail.com).

An interactive map of the 400,000+ requests filed with the City of San Diego's Get It Done app in 2026, placed in 125 neighborhoods. The data updates every day.

On the site you can:

- see the top complaint in every neighborhood
- pick a complaint and see where it's reported most, by count or as a share of each neighborhood's requests
- narrow it to a month or range of months, or play through the year
- zoom into a neighborhood to see every request as a dot
- share any view by its link, or download it as a CSV

![Top Get It Done request in each San Diego neighborhood](posters/san-diego-get-it-done-map.png)

## What's here

- `site/` is the website: plain HTML, CSS and JavaScript with no build step. It runs on MapLibre GL and OpenFreeMap tiles. [site/README.md](site/README.md) covers running it locally and rebuilding the data.
- `data-prep/build_data.py` turns the City's CSVs into the files in `site/data/`, and `data-prep/check_data.py` stops an import that looks incomplete.
- `posters/` holds the static maps the site's look comes from, a snapshot with data through Dec 9:
  - the top complaint in every neighborhood
  - encampment reports by neighborhood
  - a CSV of the numbers behind each map
- `.github/workflows/pages.yml` downloads the City's latest files, rebuilds the data and publishes `site/` to GitHub Pages. It runs every morning and on every push to `main`. To run it by hand, use **Run workflow** on the Actions tab. If a download or check fails, the live site stays as it was.

## Data

The requests come from the [City of San Diego Open Data Portal](https://data.sandiego.gov/datasets/get-it-done-reports/). The site uses both the open-requests file and the 2026 closed-requests file, because the open file alone leaves out everything that's been resolved.

The daily data goes straight to the live site. The copy in `site/data/` is a snapshot, refreshed about once a month.

Neighborhood boundaries come from the City's Neighborhoods layer on ArcGIS. Each request is placed by its latitude and longitude, not by the CSV's community-plan field. The CSV uses 57 planning areas, while the map uses 125 neighborhoods.

About 0.3% of requests with coordinates fall outside every neighborhood and aren't counted.
