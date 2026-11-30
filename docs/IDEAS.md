# Future ideas

Possible developments that haven't been started yet. Nothing here is committed to.

## Editable PowerPoint export

**Need:** colleagues want to tweak the roadmap in PowerPoint (move a bar, retype a label, recolour a lane) instead of receiving a picture, much like the output of tools such as Office Timeline or Lucen.

**Proposed approach:**
- Add an *Export PowerPoint* button that builds a native .pptx in the browser.
- Each bar is a rounded rectangle, each milestone a diamond and each label a text box.
- Workstream bands, gridlines, the timeline header and the today line are ordinary shapes and lines.
- Each workstream's shapes are grouped. The slide title goes into the slide's real title placeholder.
- Reuse the layout the SVG renderer already computes (1920 px wide = 13.33 in, i.e. 144 px per inch).
- Library: PptxGenJS (MIT, official npm package, 4.0.1 at the time of writing), bundled into `vendor/` like SheetJS. It writes the file locally, so the no-network policy is unaffected.

**Limits:**
- The shapes are editable but not linked to the data. Moving a bar doesn't change a date; a changed plan means re-exporting.
- Needs testing in real PowerPoint; it can't be checked in the build environment.

**Possible later step:** a PowerPoint add-in (Office.js task pane running this app, hosted on Posit Connect) that redraws the timeline when the data changes. This is a bigger job and needs deploying by a Microsoft 365 admin. Only worth doing if the plain export isn't enough.
