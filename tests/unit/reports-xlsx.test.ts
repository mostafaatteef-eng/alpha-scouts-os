import { describe, expect, it } from 'vitest';
import {
  buildXlsx, columnLetter, crc32, piastresToDecimal, UNKNOWN_CELL, type SheetSpec,
} from '../../src/core/reports/xlsx';

/**
 * The Excel export is a file the leadership opens outside the application, so it is checked as a file: the zip is
 * read back entry by entry, the sheet is parsed as XML, and the cells are compared with what the report said.
 *
 * A test that only asserted "some bytes came back" would pass for a corrupt workbook that Excel refuses to open.
 */

interface Entry { name: string; bytes: Uint8Array }

/** Reads the entries of a stored (uncompressed) zip — which is what `buildXlsx` writes. */
function readZip(bytes: Uint8Array): Entry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end-of-central-directory record sits in the last 22 bytes when nothing follows it.
  const endAt = bytes.length - 22;
  expect(view.getUint32(endAt, true), 'end of central directory').toBe(0x06054b50);
  const count = view.getUint16(endAt + 10, true);
  let at = view.getUint32(endAt + 16, true);
  const entries: Entry[] = [];
  for (let i = 0; i < count; i += 1) {
    expect(view.getUint32(at, true), 'central directory header').toBe(0x02014b50);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.slice(at + 46, at + 46 + nameLength));
    const localNameLength = view.getUint16(localAt + 26, true);
    const localExtraLength = view.getUint16(localAt + 28, true);
    const dataAt = localAt + 30 + localNameLength + localExtraLength;
    entries.push({ name, bytes: bytes.slice(dataAt, dataAt + size) });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const decode = (entry: Entry | undefined) => new TextDecoder().decode(entry?.bytes ?? new Uint8Array());

const sheet: SheetSpec = {
  name: 'الحضور',
  title: 'تقرير الحضور',
  subtitle: 'من 2026-12-01 إلى 2026-12-27',
  columns: [
    { header: 'العضو', kind: 'text', width: 28 },
    { header: 'الاجتماعات', kind: 'number' },
    { header: 'المتأخرات', kind: 'money' },
    { header: 'النسبة', kind: 'percent' },
  ],
  rows: [
    ['سالم التقارير', 4, 12345, 75],
    ['نور التقارير', 0, null, null],
  ],
  totals: ['الإجمالي', 4, 12345, 75],
};

describe('the Excel export', () => {
  it('writes a workbook Excel can open, with every part a workbook needs', () => {
    const file = buildXlsx([sheet], new Date('2026-12-27T10:00:00Z'));
    const entries = readZip(file);
    const names = entries.map((entry) => entry.name);
    expect(names).toContain('[Content_Types].xml');
    expect(names).toContain('_rels/.rels');
    expect(names).toContain('xl/workbook.xml');
    expect(names).toContain('xl/_rels/workbook.xml.rels');
    expect(names).toContain('xl/styles.xml');
    expect(names).toContain('xl/worksheets/sheet1.xml');
  });

  it('opens right-to-left, so the first column is on the right the way the screen draws it', () => {
    const xml = decode(readZip(buildXlsx([sheet])).find((entry) => entry.name === 'xl/worksheets/sheet1.xml'));
    expect(xml).toContain('rightToLeft="1"');
  });

  it('writes money as an exact decimal from the integer piastres', () => {
    const xml = decode(readZip(buildXlsx([sheet])).find((entry) => entry.name === 'xl/worksheets/sheet1.xml'));
    expect(piastresToDecimal(12345)).toBe('123.45');
    expect(piastresToDecimal(120000)).toBe('1200.00');
    expect(piastresToDecimal(7)).toBe('0.07');
    expect(xml).toContain('<v>123.45</v>');
    expect(xml).not.toContain('123.44999999999999');
  });

  it('never writes a zero where the report had no number: the cell says «مش معروف»', () => {
    const xml = decode(readZip(buildXlsx([sheet])).find((entry) => entry.name === 'xl/worksheets/sheet1.xml'));
    // Row 6 is the second member: the money and the rate are null in the report.
    expect(xml).toContain(`<c r="C6" s="3" t="inlineStr"><is><t>${UNKNOWN_CELL}</t></is></c>`);
    expect(xml).toContain(`<c r="D6" s="4" t="inlineStr"><is><t>${UNKNOWN_CELL}</t></is></c>`);
    expect(xml).not.toMatch(/<c r="C6"[^>]*><v>0<\/v>/);
  });

  it('keeps the header row, the data rows and the totals row in order', () => {
    const xml = decode(readZip(buildXlsx([sheet])).find((entry) => entry.name === 'xl/worksheets/sheet1.xml'));
    const headerAt = xml.indexOf('>العضو<');
    const firstAt = xml.indexOf('>سالم التقارير<');
    const totalsAt = xml.indexOf('>الإجمالي<');
    expect(headerAt).toBeGreaterThan(-1);
    expect(firstAt).toBeGreaterThan(headerAt);
    expect(totalsAt).toBeGreaterThan(firstAt);
  });

  it('names the sheet tab, inside the 31 characters Excel allows', () => {
    const workbook = decode(readZip(buildXlsx([{ ...sheet, name: 'تقرير طويل جدا جدا جدا جدا جدا' }]))
      .find((entry) => entry.name === 'xl/workbook.xml'));
    const name = /name="([^"]+)"/.exec(workbook)?.[1] ?? '';
    expect(name.length).toBeLessThanOrEqual(31);
    expect(name.length).toBeGreaterThan(0);
  });

  it('is a valid zip: every entry carries the checksum of its own bytes', () => {
    const file = buildXlsx([sheet]);
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const endAt = file.length - 22;
    let at = view.getUint32(endAt + 16, true);
    const count = view.getUint16(endAt + 10, true);
    for (let i = 0; i < count; i += 1) {
      const crc = view.getUint32(at + 16, true);
      const size = view.getUint32(at + 20, true);
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const commentLength = view.getUint16(at + 32, true);
      const localAt = view.getUint32(at + 42, true);
      const localNameLength = view.getUint16(localAt + 26, true);
      const localExtraLength = view.getUint16(localAt + 28, true);
      const dataAt = localAt + 30 + localNameLength + localExtraLength;
      const name = new TextDecoder().decode(file.slice(at + 46, at + 46 + nameLength));
      expect(crc32(file.slice(dataAt, dataAt + size)), `checksum of ${name}`).toBe(crc);
      at += 46 + nameLength + extraLength + commentLength;
    }
  });

  it('names columns the way a spreadsheet does', () => {
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(25)).toBe('Z');
    expect(columnLetter(26)).toBe('AA');
  });

  it('writes more than one sheet when the report has more than one table', () => {
    const entries = readZip(buildXlsx([sheet, { ...sheet, name: 'الثاني' }]));
    expect(entries.map((entry) => entry.name)).toContain('xl/worksheets/sheet2.xml');
  });
});
