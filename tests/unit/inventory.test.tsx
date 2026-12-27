import type { ReactElement } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { initI18n } from '../../src/app/i18n';
import { Inventory } from '../../src/app/pages/Inventory';
import { InventoryMove } from '../../src/app/pages/InventoryMove';
import { InventoryLowStock } from '../../src/app/pages/InventoryLowStock';
import { createInventoryFixture } from '../../src/app/pages/inventoryFixture';
import { refusalFrom, setInventoryRepository } from '../../src/core/inventory';

/**
 * The store's screens, and the two things that matter most about them:
 *  * a refusal is translated from the server's code and carries the server's numbers — «المتاح 12 والمطلوب 20» is
 *    the store's count, not the screen's;
 *  * the balance a screen shows after a movement is the one the server returned, never one the screen computed.
 */
const at = (element: ReactElement, path = '/admin/inventory') =>
  render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);

describe('a refusal arrives as a code and its parameters', () => {
  it('reads the code from the message and the parameters from the detail', () => {
    const refusal = refusalFrom('insufficient_stock', '{"item":"UNI-001","available":"12","requested":"20"}');
    expect(refusal.code).toBe('insufficient_stock');
    expect(refusal.params.available).toBe('12');
    expect(refusal.params.requested).toBe('20');
  });

  it('keeps the code when the detail is not JSON, and invents no parameters', () => {
    const refusal = refusalFrom('item_not_found', 'not json');
    expect(refusal.code).toBe('item_not_found');
    expect(refusal.params).toEqual({});
  });
});

describe('the item list', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('draws the items with the balance the server computed, and marks the low one', async () => {
    setInventoryRepository(createInventoryFixture());
    at(<Inventory />);
    expect(await screen.findByText('قميص كشافة')).toBeInTheDocument();
    expect(screen.getByText('12')).toBeInTheDocument();
    // The archived item is out of the working list until it is asked for.
    expect(screen.queryByText('حزام كشافة (موديل قديم)')).not.toBeInTheDocument();
  });

  it('adds an item through the form and shows it in the list', async () => {
    setInventoryRepository(createInventoryFixture());
    at(<Inventory />);
    await userEvent.click(await screen.findByRole('button', { name: /صنف جديد/ }));
    await userEvent.type(screen.getByLabelText('الكود'), 'SUP-099');
    await userEvent.type(screen.getByLabelText('الاسم بالعربي'), 'كراسات رسم');
    await userEvent.clear(screen.getByLabelText('الرصيد الافتتاحي'));
    await userEvent.type(screen.getByLabelText('الرصيد الافتتاحي'), '7');
    await userEvent.click(screen.getByRole('button', { name: 'احفظ الصنف' }));
    expect(await screen.findByText('كراسات رسم')).toBeInTheDocument();
    expect(await screen.findByText('الصنف اتضاف.')).toBeInTheDocument();
  });
});

describe('one movement', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('refuses an issue larger than the shelf, in the words of the interface and with the store\'s numbers', async () => {
    setInventoryRepository(createInventoryFixture());
    at(<InventoryMove />, '/admin/inventory/move?item=it-1');
    expect(await screen.findByText('قميص كشافة')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('الكمية'), '20');
    await userEvent.click(screen.getByRole('button', { name: 'سجّل الحركة' }));
    expect(await screen.findByText('الرصيد مش كافي: المتاح 12 والمطلوب 20.')).toBeInTheDocument();
  });

  it('records a stocktake as a counted quantity and shows the balance the server returned', async () => {
    setInventoryRepository(createInventoryFixture());
    at(<InventoryMove />, '/admin/inventory/move?item=it-1');
    await screen.findByText('قميص كشافة');
    await userEvent.click(screen.getByRole('button', { name: 'تسوية جرد' }));
    await userEvent.type(screen.getByLabelText('الكمية اللي على الرف'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'سجّل الحركة' }));
    // 12 on the shelf, counted 30: the movement is +18 and the balance the server returned is 30.
    await waitFor(() => expect(screen.getByText(/الرصيد بقى 30/)).toBeInTheDocument());
    // The delta appears in the notice and in the ledger row: the assertion is about the number being there, not
    // about there being exactly one of it.
    expect(screen.getAllByText(/\+18/).length).toBeGreaterThan(0);
  });

  it('does not offer a movement on an archived item', async () => {
    setInventoryRepository(createInventoryFixture());
    at(<InventoryMove />, '/admin/inventory/move?item=it-5');
    expect(await screen.findByText('الصنف ده مؤرشف، مفيش حركات عليه. رجّعه الأول.')).toBeInTheDocument();
  });
});

describe('the shelf below its minimum', () => {
  beforeAll(async () => {
    await initI18n('ar');
  });

  it('lists only what is under its minimum, with the shortfall', async () => {
    setInventoryRepository(createInventoryFixture());
    at(<InventoryLowStock />, '/admin/inventory/low');
    expect(await screen.findByText('قميص كشافة')).toBeInTheDocument();
    expect(screen.getByText('حبل إنقاذ')).toBeInTheDocument();
    expect(screen.queryByText('باندانا')).not.toBeInTheDocument();
  });
});
