/**
 * A real `.xlsx` file, written in the browser, with no dependency added.
 *
 * The report has to leave the screen as a file the leadership can open in Excel, and `read-excel-file` (the import
 * side) can only read. Adding a writer dependency for one feature would put a second spreadsheet library in the
 * bundle for a format that is, at this size, a zip of six small XML documents.
 *
 * Three things make the result a workbook rather than a CSV with a different extension:
 *
 *   * the sheet is marked **right-to-left** (`rightToLeft="1"`), so Excel opens an Arabic report with the first
 *     column on the right, the way the screen draws it;
 *   * numbers are written as numbers (`<v>`), not as text, so a total can be summed in the sheet;
 *   * money is written as a decimal string built from the integer piastres, so 12345 piastres becomes exactly
 *     `123.45` — no binary floating point, no `123.44999999999999` in a financial report.
 *
 * The zip is written with stored (uncompressed) entries: a valid zip that Excel, LibreOffice and Google Sheets all
 * open, and one whose bytes can be checked in a test without a decompressor.
 */

export type CellKind = 'text' | 'number' | 'money' | 'percent';

export interface ColumnSpec {
  /** The header, already translated. */
  header: string;
  kind: CellKind;
  /** Excel column width in characters. */
  width?: number;
}

/** A cell value: a string, a number, or null for «not known» — which is written as the word, never as 0. */
export type CellValue = string | number | null;

export interface SheetSpec {
  /** The sheet tab name. Excel refuses more than 31 characters and the characters : \ / ? * [ ]. */
  name: string;
  /** Line 1: what the report is. */
  title: string;
  /** Line 2: the period, the filters, and the day it was produced. */
  subtitle: string;
  columns: ColumnSpec[];
  rows: CellValue[][];
  /** A final row under the data, aligned to the columns. Null cells stay empty rather than printing 0. */
  totals?: CellValue[];
}

/** The unknown-cell word, so a null never reaches the file as an empty cell that reads as zero. */
export const UNKNOWN_CELL = 'مش معروف';

// ---------------------------------------------------------------- zip (stored entries)

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry { name: string; bytes: Uint8Array }

function dosDateTime(date: Date): { time: number; date: number } {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  return { time, date: day };
}

/** Writes a zip with no compression. Every entry is small text; compressing them would add a dependency for nothing. */
export function zip(entries: ZipEntry[], now = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const stamp = dosDateTime(now);
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.bytes);
    const local = new Uint8Array(30 + nameBytes.length + entry.bytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, 0, true);            // stored
    lv.setUint16(10, stamp.time, true);
    lv.setUint16(12, stamp.date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, entry.bytes.length, true);
    lv.setUint32(22, entry.bytes.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(entry.bytes, 30 + nameBytes.length);
    locals.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, stamp.time, true);
    cv.setUint16(14, stamp.date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, entry.bytes.length, true);
    cv.setUint32(24, entry.bytes.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centrals.push(central);

    offset += local.length;
  }

  const centralSize = centrals.reduce((n, part) => n + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const out = new Uint8Array(offset + centralSize + end.length);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) { out.set(part, at); at += part.length; }
  return out;
}

// ---------------------------------------------------------------- the workbook

const escapeXml = (value: string): string => value
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&apos;');

/** 0 -> "A", 25 -> "Z", 26 -> "AA". */
export function columnLetter(index: number): string {
  let n = index;
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return letters;
}

/** Piastres as an exact decimal string: 12345 -> "123.45", 120000 -> "1200.00". No floating point anywhere. */
export function piastresToDecimal(minor: number): string {
  const negative = minor < 0;
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const rest = abs % 100;
  return `${negative ? '-' : ''}${whole}.${String(rest).padStart(2, '0')}`;
}

/**
 * What a cell holds, as the sheet writes it.
 *
 * A null becomes the word «مش معروف» as text — not an empty cell and not a zero. An empty cell in a numeric column
 * reads as nothing, and nothing in a report about money reads as "zero owed", which is the false zero this module
 * exists to avoid. Writing the word makes the gap legible in the file as well as on the screen.
 */
function cellXml(ref: string, value: CellValue, kind: CellKind, styleIndex: number): string {
  if (value === null || value === undefined || value === '') {
    return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t>${escapeXml(UNKNOWN_CELL)}</t></is></c>`;
  }
  if (kind === 'text') {
    return `<c r="${ref}" s="${styleIndex}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`;
  }
  const numeric = kind === 'money' ? piastresToDecimal(Number(value)) : String(Number(value));
  return `<c r="${ref}" s="${styleIndex}"><v>${numeric}</v></c>`;
}

function sheetXml(sheet: SheetSpec): string {
  const width = Math.max(sheet.columns.length, 1);
  const cols = sheet.columns
    .map((column, index) => `<col min="${index + 1}" max="${index + 1}" width="${column.width ?? 16}" customWidth="1"/>`)
    .join('');

  const rowXml: string[] = [];
  const row = (cells: string, index: number, height?: number) =>
    `<row r="${index}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells}</row>`;

  // Title and subtitle are single cells spanning the table, so the file reads as a report and not as a bare grid.
  rowXml.push(row(`<c r="A1" s="5" t="inlineStr"><is><t>${escapeXml(sheet.title)}</t></is></c>`, 1, 22));
  rowXml.push(row(`<c r="A2" s="6" t="inlineStr"><is><t>${escapeXml(sheet.subtitle)}</t></is></c>`, 2, 18));

  const headerCells = sheet.columns
    .map((column, index) => `<c r="${columnLetter(index)}4" s="2" t="inlineStr"><is><t>${escapeXml(column.header)}</t></is></c>`)
    .join('');
  rowXml.push(row(headerCells, 4, 20));

  let rowNumber = 5;
  for (const dataRow of sheet.rows) {
    const cells = sheet.columns.map((column, index) => {
      const style = column.kind === 'text' ? 0 : column.kind === 'money' ? 3 : column.kind === 'percent' ? 4 : 1;
      return cellXml(`${columnLetter(index)}${rowNumber}`, dataRow[index] ?? null, column.kind, style);
    }).join('');
    rowXml.push(row(cells, rowNumber));
    rowNumber += 1;
  }

  if (sheet.totals) {
    const cells = sheet.columns.map((column, index) => {
      const style = column.kind === 'text' ? 7 : column.kind === 'money' ? 8 : column.kind === 'percent' ? 9 : 8;
      return cellXml(`${columnLetter(index)}${rowNumber}`, sheet.totals?.[index] ?? null, column.kind, style);
    }).join('');
    rowXml.push(row(cells, rowNumber, 20));
  }

  // A filter and a frozen header: the first thing a reader does with a report is scroll it.
  const lastColumn = columnLetter(width - 1);
  const lastRow = Math.max(rowNumber, 4);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<dimension ref="A1:${lastColumn}${lastRow}"/>
<sheetViews><sheetView rightToLeft="1" tabSelected="1" workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols}</cols>
<sheetData>${rowXml.join('')}</sheetData>
<autoFilter ref="A4:${lastColumn}${lastRow}"/>
<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="0&quot;%&quot;"/></numFmts>
<fonts count="4">
<font><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="11"/><name val="Calibri"/></font>
<font><b/><sz val="14"/><name val="Calibri"/></font>
<font><sz val="10"/><color rgb="FF5B5B5B"/><name val="Calibri"/></font>
</fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFF2EFE6"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border/><border><bottom style="thin"><color rgb="FFBFBFBF"/></bottom></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="165" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** A workbook of one or more sheets, as the bytes of a `.xlsx` file. */
export function buildXlsx(sheets: SheetSpec[], now = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const sheetEntries: ZipEntry[] = sheets.map((sheet, index) => ({
    name: `xl/worksheets/sheet${index + 1}.xml`,
    bytes: encoder.encode(sheetXml(sheet)),
  }));

  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<workbookPr defaultThemeVersion="124226"/>
<sheets>${sheets.map((sheet, index) => {
    const name = sheet.name.replace(/[:\\/?*[\]]/g, ' ').slice(0, 31);
    return `<sheet name="${escapeXml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`;
  }).join('')}</sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  return zip([
    { name: '[Content_Types].xml', bytes: encoder.encode(contentTypes) },
    { name: '_rels/.rels', bytes: encoder.encode(rootRels) },
    { name: 'xl/workbook.xml', bytes: encoder.encode(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', bytes: encoder.encode(workbookRels) },
    { name: 'xl/styles.xml', bytes: encoder.encode(STYLES) },
    ...sheetEntries,
  ], now);
}
