/** Development harness for one movement: the real screen over the module's fixed store, opened on a low item. */
import { setInventoryRepository } from '../../core/inventory';
import { createInventoryFixture } from './inventoryFixture';
import { InventoryMove } from './InventoryMove';

export function InventoryMovePreview() {
  setInventoryRepository(createInventoryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <InventoryMove />
    </div>
  );
}
