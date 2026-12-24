import { create } from 'zustand';
import type { BulkModel } from '../api/bulk';

/** Global multi-select state shared by list views (tasks, events, projects, ...). */
interface SelectionState {
  model: BulkModel | null;
  active: boolean;
  selected: Record<string, true>;
  enter: (model: BulkModel) => void;
  exit: () => void;
  toggle: (id: string) => void;
  setMany: (ids: string[], on: boolean) => void;
  clear: () => void;
}

export const useSelectionStore = create<SelectionState>((set) => ({
  model: null,
  active: false,
  selected: {},
  enter: (model) => set({ model, active: true, selected: {} }),
  exit: () => set({ model: null, active: false, selected: {} }),
  toggle: (id) =>
    set((s) => {
      const next = { ...s.selected };
      if (next[id]) delete next[id];
      else next[id] = true;
      return { selected: next };
    }),
  setMany: (ids, on) =>
    set((s) => {
      const next = { ...s.selected };
      for (const id of ids) {
        if (on) next[id] = true;
        else delete next[id];
      }
      return { selected: next };
    }),
  clear: () => set({ selected: {} }),
}));
