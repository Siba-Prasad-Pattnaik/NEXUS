import { useCallback, useEffect, useRef, useState } from 'react';
import {
  bulkApi,
  bulkErrorMessage,
  type BulkAction,
  type BulkHistoryState,
  type BulkModel,
  type BulkResult,
} from '../../api/bulk';
import { useSelectionStore } from '../../store/selectionStore';
import { cn } from '../../utils/cn';

export interface BulkMoveTarget {
  id: string;
  label: string;
}

export interface BulkActionToolbarProps {
  model: BulkModel;
  /** Ids visible in the list (enables "Select all"). */
  allIds?: string[];
  /** Singular/plural noun shown in the UI, e.g. "task". */
  noun?: string;
  /** Actions to expose. Defaults to delete/archive/move-less set. */
  actions?: BulkAction[];
  /** Targets for the Move action (e.g. projects for tasks). Move is hidden when empty. */
  moveTargets?: BulkMoveTarget[];
  /** Called after any bulk/undo/redo operation so the list can refetch. */
  onChanged?: (result: BulkResult) => void;
  className?: string;
}

const DEFAULT_ACTIONS: BulkAction[] = ['archive', 'delete'];

const btn =
  'rounded-md px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Selection-mode toolbar with bulk actions, a confirmation dialog for destructive actions
 * and undo/redo. Works with `useBulkSelection` / `useSelectionStore`.
 */
export function BulkActionToolbar({
  model,
  allIds = [],
  noun = 'item',
  actions = DEFAULT_ACTIONS,
  moveTargets = [],
  onChanged,
  className,
}: BulkActionToolbarProps) {
  const { active, model: activeModel, selected, enter, exit, clear, setMany } = useSelectionStore();
  const mine = active && activeModel === model;
  const ids = mine ? Object.keys(selected) : [];

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [history, setHistory] = useState<BulkHistoryState>({
    can_undo: false,
    can_redo: false,
    next_undo: null,
    next_redo: null,
  });
  const confirmBtn = useRef<HTMLButtonElement>(null);

  const plural = (n: number) => `${n} ${noun}${n === 1 ? '' : 's'}`;

  useEffect(() => {
    if (!mine) return;
    bulkApi.history().then(setHistory).catch(() => undefined);
  }, [mine]);

  // Esc closes the dialog first, then leaves selection mode.
  useEffect(() => {
    if (!mine) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (confirming) setConfirming(false);
      else exit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mine, confirming, exit]);

  useEffect(() => {
    if (confirming) confirmBtn.current?.focus();
  }, [confirming]);

  const finish = useCallback(
    (res: BulkResult, text: string) => {
      setHistory({ can_undo: res.can_undo, can_redo: res.can_redo, next_undo: res.next_undo, next_redo: res.next_redo });
      const failed = res.failed.length ? ` (${res.failed.length} failed)` : '';
      setMessage({ kind: 'ok', text: `${text}${failed}` });
      onChanged?.(res);
    },
    [onChanged],
  );

  const run = useCallback(
    async (action: BulkAction, payload: Record<string, unknown> = {}, label = action) => {
      if (!ids.length) return;
      setBusy(true);
      setMessage(null);
      try {
        const res = await bulkApi.run({ action, model, ids, payload, confirm: action === 'delete' });
        finish(res, `${label[0].toUpperCase()}${label.slice(1)}: ${plural(res.succeeded.length)}`);
        clear();
      } catch (err) {
        setMessage({ kind: 'error', text: bulkErrorMessage(err) });
      } finally {
        setBusy(false);
        setConfirming(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join(','), model, finish, clear],
  );

  const undoRedo = async (kind: 'undo' | 'redo') => {
    setBusy(true);
    setMessage(null);
    try {
      const res = kind === 'undo' ? await bulkApi.undo() : await bulkApi.redo();
      finish(res, `${kind === 'undo' ? 'Undid' : 'Redid'} ${plural(res.succeeded.length)}`);
    } catch (err) {
      setMessage({ kind: 'error', text: bulkErrorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (!mine) {
    return (
      <div className={cn('flex items-center gap-2', className)}>
        <button
          type="button"
          data-testid="bulk-enter"
          className={cn(btn, 'border border-neutral-300 dark:border-neutral-700')}
          onClick={() => {
            enter(model);
            setMessage(null);
          }}
        >
          Select
        </button>
        {history.can_undo && (
          <button type="button" className={btn} disabled={busy} onClick={() => undoRedo('undo')}>
            Undo
          </button>
        )}
      </div>
    );
  }

  const none = ids.length === 0;
  const allSelected = allIds.length > 0 && ids.length === allIds.length;

  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      data-testid="bulk-toolbar"
      className={cn(
        'flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2',
        'dark:border-indigo-900 dark:bg-indigo-950/40',
        className,
      )}
    >
      <span className="text-sm font-semibold" aria-live="polite" data-testid="bulk-count">
        {ids.length} selected
      </span>

      {allIds.length > 0 && (
        <button
          type="button"
          className={btn}
          onClick={() => (allSelected ? clear() : setMany(allIds, true))}
          data-testid="bulk-select-all"
        >
          {allSelected ? 'Clear' : 'Select all'}
        </button>
      )}

      {actions.includes('archive') && (
        <button type="button" className={btn} disabled={none || busy} onClick={() => run('archive')} data-testid="bulk-archive">
          Archive
        </button>
      )}
      {actions.includes('unarchive') && (
        <button type="button" className={btn} disabled={none || busy} onClick={() => run('unarchive')}>
          Unarchive
        </button>
      )}
      {actions.includes('restore') && (
        <button type="button" className={btn} disabled={none || busy} onClick={() => run('restore')}>
          Restore
        </button>
      )}
      {actions.includes('move') && moveTargets.length > 0 && (
        <select
          aria-label="Move to"
          data-testid="bulk-move"
          className={cn(btn, 'border border-neutral-300 bg-white dark:border-neutral-700 dark:bg-neutral-900')}
          disabled={none || busy}
          value=""
          onChange={(e) => {
            if (e.target.value) run('move', { target_id: e.target.value === '__none__' ? null : e.target.value }, 'moved');
          }}
        >
          <option value="">Move to…</option>
          <option value="__none__">No project</option>
          {moveTargets.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      )}
      {actions.includes('delete') && (
        <button
          type="button"
          data-testid="bulk-delete"
          className={cn(btn, 'bg-red-600 text-white hover:bg-red-700')}
          disabled={none || busy}
          onClick={() => setConfirming(true)}
        >
          Delete
        </button>
      )}

      <span className="mx-1 h-5 w-px bg-neutral-300 dark:bg-neutral-700" aria-hidden />

      <button
        type="button"
        data-testid="bulk-undo"
        className={btn}
        disabled={!history.can_undo || busy}
        title={history.next_undo ? `Undo ${history.next_undo.action} (${history.next_undo.count})` : 'Nothing to undo'}
        onClick={() => undoRedo('undo')}
      >
        Undo
      </button>
      <button
        type="button"
        data-testid="bulk-redo"
        className={btn}
        disabled={!history.can_redo || busy}
        title={history.next_redo ? `Redo ${history.next_redo.action} (${history.next_redo.count})` : 'Nothing to redo'}
        onClick={() => undoRedo('redo')}
      >
        Redo
      </button>

      <button type="button" className={cn(btn, 'ml-auto')} onClick={exit} data-testid="bulk-exit">
        Done
      </button>

      {message && (
        <p
          role={message.kind === 'error' ? 'alert' : 'status'}
          className={cn('w-full text-xs', message.kind === 'error' ? 'text-red-600' : 'text-neutral-600 dark:text-neutral-300')}
        >
          {message.text}
        </p>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setConfirming(false)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bulk-confirm-title"
            data-testid="bulk-confirm"
            className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl dark:bg-neutral-900"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="bulk-confirm-title" className="text-base font-semibold">
              Delete {plural(ids.length)}?
            </h2>
            <p className="mt-2 text-sm text-neutral-600 dark:text-neutral-300">
              This will remove the selected {ids.length === 1 ? noun : `${noun}s`}. You can undo it right after if the
              item supports it.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" className={btn} onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button
                ref={confirmBtn}
                type="button"
                data-testid="bulk-confirm-delete"
                className={cn(btn, 'bg-red-600 text-white hover:bg-red-700')}
                disabled={busy}
                onClick={() => run('delete', {}, 'deleted')}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default BulkActionToolbar;
