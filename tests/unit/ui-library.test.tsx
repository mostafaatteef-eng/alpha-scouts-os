import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { Badge, Button, EmptyState, ErrorState, Field, PageHeader, Stat, Tabs } from '../../src/ui';

/**
 * The component library's contract.
 *
 * These are not snapshot tests: each one asserts the behaviour a screen depends on and that a defect would break —
 * a control that cannot be pressed twice while it works, a label that is actually attached to its input, an error
 * a screen reader is told about, a tab that is a real route rather than a styled button.
 */
describe('Button', () => {
  it('keeps its label and refuses a second press while it is working', async () => {
    let presses = 0;
    const { rerender } = render(<Button variant="primary" onClick={() => { presses += 1; }}>حفظ</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }));
    expect(presses).toBe(1);

    rerender(<Button variant="primary" loading onClick={() => { presses += 1; }}>حفظ</Button>);
    const busy = screen.getByRole('button', { name: 'حفظ' });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(busy);
    expect(presses).toBe(1);
  });

  it('carries the variant class rather than a colour of its own', () => {
    render(<Button variant="danger">حذف</Button>);
    expect(screen.getByRole('button', { name: 'حذف' }).className).toContain('as-btn--danger');
  });
});

describe('Field', () => {
  it('attaches the label, the hint and the error to the input', () => {
    render(<Field label="البريد" hint="بريد ولي الأمر" error="صيغة غير صحيحة" />);
    const input = screen.getByLabelText('البريد');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    const described = (input.getAttribute('aria-describedby') ?? '').split(' ');
    expect(described).toHaveLength(2);
    expect(screen.getByRole('alert')).toHaveTextContent('صيغة غير صحيحة');
  });

  it('marks a required field in a way a screen reader reads once', () => {
    render(<Field label="الاسم" requiredMark />);
    const input = screen.getByLabelText(/الاسم/);
    expect(input).toBeRequired();
    expect(screen.getByText('*')).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('Tabs', () => {
  it('is a set of links, and the current one says so', () => {
    render(
      <MemoryRouter>
        <Tabs label="أقسام الأعضاء" current="b" items={[{ key: 'a', label: 'الأعضاء', to: '/members' }, { key: 'b', label: 'الأشخاص', to: '/people', count: 12 }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: /الأعضاء/ })).toHaveAttribute('href', '/members');
    expect(screen.getByRole('link', { name: /الأشخاص/ })).toHaveAttribute('aria-current', 'page');
  });
});

describe('states', () => {
  it('an empty state is announced, and an error state is an alert with a way forward', () => {
    render(<EmptyState title="لا توجد نتائج" body="جرّب بحثًا أوسع" />);
    expect(screen.getByRole('status')).toHaveTextContent('لا توجد نتائج');

    render(<ErrorState title="تعذّر التحميل" action={<button type="button">إعادة المحاولة</button>} />);
    expect(screen.getByRole('alert')).toHaveTextContent('تعذّر التحميل');
    expect(screen.getByRole('button', { name: 'إعادة المحاولة' })).toBeInTheDocument();
  });
});

describe('Stat and PageHeader', () => {
  it('keeps a figure in its own direction inside an RTL sentence', () => {
    render(<Stat label="الأعضاء" value="86" meta="من 92 مسجلًا" />);
    expect(screen.getByText('86').closest('bdi')).not.toBeNull();
  });

  it('gives the screen one h1, named by the caller', () => {
    render(<PageHeader title="سجل الأعضاء" subtitle="ما تراه محدود بصلاحياتك" />);
    expect(screen.getByRole('heading', { level: 1, name: 'سجل الأعضاء' })).toBeInTheDocument();
  });

  it('a badge states its status in words, not colour alone', () => {
    render(<Badge tone="success">نشط</Badge>);
    expect(screen.getByText('نشط').className).toContain('as-badge--success');
  });
});
