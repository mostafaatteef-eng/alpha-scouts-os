import { InventoryTabs } from './InventoryTabs';
import { InventoryPreview } from './InventoryPreview';
import './area-tabs.css';

/** The store's area as the route draws it: the tab bar over the items screen. Fixture data, not a live read. */
export function InventoryTabsPreview() {
  return (
    <div className="aa-area">
      <InventoryTabs />
      <InventoryPreview />
    </div>
  );
}
