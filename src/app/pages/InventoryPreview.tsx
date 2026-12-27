/** Development harness for the item list: the real screen over the module's fixed store. */
import { setInventoryRepository } from '../../core/inventory';
import { createInventoryFixture } from './inventoryFixture';
import { Inventory } from './Inventory';

export function InventoryPreview() {
  setInventoryRepository(createInventoryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Inventory />
    </div>
  );
}
