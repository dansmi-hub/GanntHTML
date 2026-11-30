# Roadmap Studio

Turns monday.com board/Gantt exports (Excel or CSV) into roadmap images for slides and reports. It's a single static web page with no server, build step or login, and it runs entirely in the browser.

![Roadmap tab](docs/screenshots/roadmap.png)

## Running it

Locally: open `index.html` in Chrome or Edge. That's it.

To mimic how Connect serves it (over http rather than from a file), serve the folder:

```r
servr::httd(".")          # from R, then open the address it prints
```

```bash
python -m http.server 8000   # or this, then go to http://localhost:8000
```

To get data in, export from monday.com (board or Gantt view, Export to Excel, or CSV), then open the file or drag it onto the page. **Load sample data** loads a built-in example, and `samples/` has a real anonymised export (`Example-Monday.com.xlsx`) plus a flat CSV.

## Deploying to Posit Connect

It goes up as static content, so there's no R process running behind it. You need `rsconnect` and a Connect account set up in RStudio (Tools > Global Options > Publishing).

```r
rsconnect::deployApp(
  appDir = ".",
  appPrimaryDoc = "index.html",
  appFiles = c("index.html", "css", "js", "vendor", "samples/sample-data.js"),
  appTitle = "Roadmap Studio"
)
```

Then in Connect, restrict access to the right group, give it a short URL, and share the "open solo" link. Run the same command again to redeploy.

## How it works

The pipeline is file > sheets > adapter > flat table > column mapping > model > SVG > PNG/SVG export.

- **Reading:** SheetJS (bundled in `vendor/`) reads the file. Date-formatted cells are turned into ISO strings straight away so nothing downstream has to guess.
- **Adapters:** an adapter turns a sheet into a flat table. The monday.com adapter handles group title rows, repeated header rows and subitem blocks. The generic one handles any single-header table.
- **Picking the best guess:** `loader.js` tries every sheet with every adapter and keeps whichever plots the most items. This is what makes odd exports (cover sheets, renamed columns, data starting in column B) load without fiddling.
- **Column mapping:** `mapping.js` guesses columns from header names and the values in them. It also records what happened to every row (plotted, no dates, hidden subitem and so on), which the Loaded data tab shows.
- **Rendering:** the renderer is a plain function, model + style in, SVG string out. Text is measured with a canvas, so decisions like "does the label fit inside the bar" match what's drawn. Splitting across slides happens here too (`renderPages`).
- **Export:** PNG export draws the SVG onto a canvas in the browser.

Rules worth knowing:

- An item whose start and end are the same day is a milestone; anything longer is a bar.
- Subitems are shown automatically only where the parent has no dates of its own. The parent is then drawn as a summary bar across them.
- Labels inside a bar get black or white text, whichever reads better. Labels outside a bar always use the page text colour, so there's never white text on white.

![Loaded data tab](docs/screenshots/loaded-data.png)

## Layout

```
index.html                     page shell; scripts are plain <script> tags so file:// works
css/app.css
vendor/xlsx.full.min.js        SheetJS 0.18.5 (Apache-2.0)
js/core/util.js                dates as day numbers (no time zone issues), colours/contrast, text measuring
js/core/reader.js              File > [{name, rows}]
js/core/mapping.js             column guessing, model builder, per-row outcomes
js/core/loader.js              tries every sheet x adapter
js/adapters/registry.js
js/adapters/monday-board.js
js/adapters/generic-table.js
js/presets/presets.js          default style, presets, palettes, status colours
js/render/roadmap-svg.js       layout + SVG, page splitting
js/export/exporter.js          SVG/PNG/clipboard
js/app.js                      UI wiring, tabs, Loaded data table, help links
samples/                       built-in sample + example files
tests/                         parser tests, browser smoke test, export-variant fixtures
docs/                          SECURITY.md, IDEAS.md, screenshots
```

Everything hangs off one global (`window.RM`) rather than ES modules, because browsers block modules on `file://`. Keep it that way unless the local double-click use goes away.

## Presets

PowerPoint, Word portrait, Word landscape, Detailed and Custom. Each preset sets every canvas key so switching doesn't leave settings behind. Text sizes are chosen to land at about 8-9 pt where the image is placed. The "Width it will be placed at" readout under Layout shows the real point size and PNG dpi.

| Preset | Canvas | Placed at |
| --- | --- | --- |
| PowerPoint | 1920 x 1080 fixed, top 15% left for the slide title | 33.9 cm (full slide) |
| Word portrait | 1000 wide, auto height, splits at 1450 | 15.9 cm (A4 text width) |
| Word landscape | 1550 x 940 fixed, splits | 24.7 cm (A4 landscape text width) |
| Detailed | 1920 wide, auto height, dates on every label | 33.9 cm |

All presets put one activity per row, in date order within each workstream, so you can read the progression down the lane. Compact rows (activities sharing a row) is an option under Layout for fitting more on a slide. Changing any layout control flips the preset to Custom.

When a plan is too big, "Split across slides or pages" moves whole workstreams onto extra pages. Pages are balanced, and all of them share the date range, text size and row height.

![Split across two slides](docs/screenshots/split-slides.png)

## Extending

New export format: add `js/adapters/<name>.js`, include it in `index.html` after `registry.js`, and register it:

```js
RM.adapters.register({
  id: 'my-format',
  label: 'My tool export',
  detect(rows) { return 0; },            // 0..1 confidence
  toTable(rows) {
    return { columns: [/* ... */], rows: [/* { __group, Name, Timeline, ... } */], meta: { title: null, groupsDetected: true } };
  },
});
```

The loader picks it up automatically, and it shows in the Format drop-down.

New preset: call `RM.presets.register({ id, label, description, style })` with a partial style, and set every `canvas` key. It appears in the preset bar.

## Tests

There's no build. These need Node, and the smoke test also needs Playwright.

```bash
node tests/parse.test.js      # date parsing, detection, mapping, export variants
node tests/make-fixtures.js   # regenerate tests/fixtures/
node tests/smoke.js [outDir]  # opens index.html headless, runs through everything, exports
```

The smoke test fails if the page makes any network request, stores anything from the file in local storage, or accepts tampered settings. It also covers the tabs, splitting and the export filenames. Screenshots go to `tests/output/`, which is git-ignored.

## Security and privacy

- Files are read in the browser and never sent anywhere.
- The CSP in `index.html` blocks all network requests (`connect-src 'none'`). Don't loosen it without a reason. Note that it would break Shiny if the page was ever embedded directly; use an iframe.
- Local storage only holds layout/colour preferences, never names or titles from the file. Saved values are validated on load.
- Full write-up: `docs/SECURITY.md`.

## Known issues / to do

- SheetJS is 0.18.5 because that's the last version on npm. It has two advisories, both needing a deliberately crafted malicious file. To upgrade, drop `xlsx.full.min.js` from cdn.sheetjs.com (0.20.x) into `vendor/` and re-run the tests.
- It's only been tested in Chromium. Firefox and Safari should be fine but haven't been checked.
- A single workstream too tall for a page on its own isn't split mid-workstream; its page shrinks the text instead and the app warns you.
- Per-workstream colours and ordering don't persist between sessions. That's deliberate, so names never get stored, and saved view files would fix it.
- Ideas for later, like an editable PowerPoint export, are in `docs/IDEAS.md`.
