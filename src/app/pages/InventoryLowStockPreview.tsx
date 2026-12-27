/** Development harness for the shelf below its minimum: the real screen over the module's fixed store. */
import { setInventoryRepository } from '../../core/inventory';
import { createInventoryFixture } from './inventoryFixture';
import { InventoryLowStock } from './InventoryLowStock';

export function InventoryLowStockPreview() {
  setInventoryRepository(createInventoryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <InventoryLowStock />
    </div>
  );
}
