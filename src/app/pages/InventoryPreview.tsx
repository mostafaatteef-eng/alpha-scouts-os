/** Development harness for the item list: the real screen over the module's fixed store. */
import { setInventoryRepository } from '../../core/inventory';
import { createInventoryFixture } from './inventoryFixture';
import { Inventory } from './Inventory';

// The harness keeps its own frame on purpose: the narrower card is what reproduced the cut values at 320, and a harness
// roomier than the phone it stands in for cannot reproduce a width defect.
export function InventoryPreview() {
  setInventoryRepository(createInventoryFixture());
  return (
    <div style={{ padding: 24, minHeight: '100vh' }}>
      <Inventory />
    </div>
  );
}
