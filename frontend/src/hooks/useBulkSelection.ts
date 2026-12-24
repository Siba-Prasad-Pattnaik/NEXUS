import { useCallback, useMemo } from 'react';
import type { BulkModel } from '../api/bulk';
import { useSelectionStore } from '../store/selectionStore';

export interface SelectableItemProps {
  selectionMode: boolean;
  selected: boolean;
  onSelectChange: () => void;
}

/**
 * Selection mode for a list view of one model.
 * Usage: `const sel = useBulkSelection('tasks', tasks.map(t => t.id));`
 * then pass `sel.itemProps(id)` to a row/card and render <BulkActionToolbar model="tasks" />.
 */
export function useBulkSelection(model: BulkModel, allIds: string[] = []) {
  const store = useSelectionStore();
  const mine = store.active && store.model === model;
  const selectedIds = useMemo(() => (mine ? Object.keys(store.selected) : []), [mine, store.selected]);

  const enter = useCallback(() => store.enter(model), [store, model]);
  const exit = useCallback(() => store.exit(), [store]);
  const toggle = useCallback((id: string) => store.toggle(id), [store]);
  const isSelected = useCallback((id: string) => mine && !!store.selected[id], [mine, store.selected]);
  const selectAll = useCallback(() => store.setMany(allIds, true), [store, allIds]);
  const clear = useCallback(() => store.clear(), [store]);

  const itemProps = useCallback(
    (id: string): SelectableItemProps => ({
      selectionMode: mine,
      selected: mine && !!store.selected[id],
      onSelectChange: () => store.toggle(id),
    }),
    [mine, store],
  );

  return {
    selectionMode: mine,
    selectedIds,
    count: selectedIds.length,
    allSelected: mine && allIds.length > 0 && selectedIds.length === allIds.length,
    enter,
    exit,
    toggle,
    isSelected,
    selectAll,
    clear,
    itemProps,
  };
}

export default useBulkSelection;
