# U of U Dining Interactive Map

Interactive campus dining map using the University of Utah public Facilities GIS basemap, Leaflet, and a CSV data file.

## Files

- `index.html` — webpage structure
- `css/styles.css` — visual styling
- `js/app.js` — map logic, filters, analytics, CSV import/export
- `data/TestMap.csv` — dining location data

## GitHub Pages

Upload these files/folders to your repository root, then use Settings → Pages → Deploy from a branch → `main` → `/ (root)`.

## Updating the data

Edit or replace `data/TestMap.csv` with the same columns. `monthlyRevenue`, `monthlyProfit` and `profitMargin` are recalculated from the other columns, so changing them in the file has no effect:

- Monthly revenue = daily traffic × average ticket × 30
- Monthly profit = monthly revenue − monthly expenses

Locations with the same `building` text share one marker in the building view. A new `type` gets its own filter button automatically. Leave a cell blank when a figure is unknown and it shows as "–".

Imported CSVs and changed figures stay in the viewer's browser tab. Use Export CSV to keep them.
