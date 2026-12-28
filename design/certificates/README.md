# Certificate designs

Three designs for the certificate module, expressed in the module's own template model (`src/core/certificates`):
a page size, a frame, a palette, and text fields placed at percentages of the page. Nothing here is a picture of a
certificate — `preview.mjs` composes the same DOM as `CertificateSheet` with the product's own
`certificate-sheet.css`, so what these PNGs show is what the print path draws.

| Code | Name | Frame | Paper | For |
|---|---|---|---|---|
| `alpha-classic` | ألفا — الرسمي | double, petrol | stone | completion and participation: the formal default |
| `alpha-band` | ألفا — الشريط | single, teal | white | awards and appreciation: fewer lines, larger name |
| `alpha-honours` | ألفا — التقدير | ornament, gold | stone | ranks and long service: the subject line carries the weight |

## The fields, and what is editable

Every line is a row in the template's `fields` array, so every line is editable in the existing design editor:

`header`, `org_name`, `member_name`, `subject`, `activity`, `rank`, `date`, `signature`, `serial`,
`verification_code`, `footer`, `custom`.

Each field carries its own `xPct`, `yPct`, `widthPct`, `fontSize` (pt), `fontWeight`, `align` and `color`. A field with
no value is not drawn, so a participation certificate has no empty rank line.

The logo is the organisation's supplied file, placed unchanged (AGENTS.md rule 18): it is never redrawn, recoloured or
cropped, and it is drawn only when `logo` is true on the template.

## Rendering the previews

```
node design/certificates/preview.mjs /tmp/certificates
```

Writes one PNG per design at A4 landscape, 2× device scale. The sample values are synthetic and exist only in the
preview script; no real member data is in this directory.

## Wiring a design into the product

The module reads templates from `certificate_templates` and their fields from the template's field rows. A design
becomes available by inserting those rows through the existing template screen (or a migration), not by changing code:
the sheet component already draws any template the model describes. Before publishing, print one page on A4 landscape
and check that the seal does not cover the serial line and that the frame falls inside the printer's margin.
