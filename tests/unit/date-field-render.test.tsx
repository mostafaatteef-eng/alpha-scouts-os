import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { initI18n } from '../../src/app/i18n';
import { DateField } from '../../src/app/components/DateField';

/**
 * What the date field puts on the screen, read from the rendered boxes themselves.
 *
 * The parts are five `<input>` values with a separator element between them, so no single node holds the whole string
 * and `textContent` alone would only see the separators. This walks the rendered tree in order and reads each box's
 * value next to the separator the component actually drew, which is the text a person reads: the hour and the minute
 * are separated by a colon, and a wrong separator shows up here as a wrong string.
 */
function shown(node: Node): string {
  if (node instanceof HTMLInputElement) return node.value;
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  return Array.from(node.childNodes).map(shown).join('');
}

const here = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(here, '../../src/app/components/date-field.css'), 'utf8');

describe('date field on screen', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('reads as one date and one time, each with its own separator', () => {
    render(<DateField value="2027-03-05T16:37" onChange={() => {}} label="بداية الاجتماع" />);
    expect(shown(screen.getByRole('group'))).toBe('05/03/2027 16:37');
  });

  it('keeps the digits in the box they belong to', () => {
    render(<DateField value="2027-03-05T16:37" onChange={() => {}} label="بداية الاجتماع" />);
    expect(screen.getByLabelText('اليوم')).toHaveValue('05');
    expect(screen.getByLabelText('الشهر')).toHaveValue('03');
    expect(screen.getByLabelText('السنة')).toHaveValue('2027');
    expect(screen.getByLabelText('الساعة')).toHaveValue('16');
    expect(screen.getByLabelText('الدقيقة')).toHaveValue('37');
  });

  it('recomposes the value the rest of the product expects when one box is edited', () => {
    const onChange = vi.fn();
    render(<DateField value="2027-03-05T16:37" onChange={onChange} label="بداية الاجتماع" />);
    fireEvent.change(screen.getByLabelText('الشهر'), { target: { value: '04' } });
    expect(onChange).toHaveBeenCalledWith('2027-04-05T16:37');
  });
});

describe('date field stylesheet', () => {
  it('widens the year box through a class the component really renders', () => {
    render(<DateField value="2027-03-05T16:37" onChange={() => {}} label="بداية الاجتماع" />);
    expect(screen.getByLabelText('السنة')).toHaveClass('df__input--year');
    expect(css).toMatch(/\.df__input--year\s*\{[^}]*width:\s*4\.4ch/);
  });

  it('carries no selector for an id or a placeholder the component does not render', () => {
    expect(css).not.toMatch(/#year/);
    expect(css).not.toMatch(/placeholder=/);
  });
});
