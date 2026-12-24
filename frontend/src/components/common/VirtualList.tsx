import { memo, useMemo } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { useVirtualList } from '../../hooks/useVirtualList';
import { cn } from '../../utils/cn';

export const VIRTUALIZE_THRESHOLD = 50;

export interface VirtualListProps<T> {
  items: readonly T[];
  /** Fixed row height, or a function returning the height per row. */
  itemSize: number | ((item: T, index: number) => number);
  /** Pixel height of the scroll viewport. */
  height?: number | string;
  overscan?: number;
  /** Lists with this many items or fewer are rendered without virtualization. */
  threshold?: number;
  getKey: (item: T, index: number) => string;
  renderItem: (item: T, index: number) => ReactNode;
  className?: string;
  ariaLabel: string;
  role?: 'list' | 'listbox' | 'feed' | 'grid';
  emptyState?: ReactNode;
}

function VirtualListInner<T>({
  items,
  itemSize,
  height = 480,
  overscan = 4,
  threshold = VIRTUALIZE_THRESHOLD,
  getKey,
  renderItem,
  className,
  ariaLabel,
  role = 'list',
  emptyState,
}: VirtualListProps<T>) {
  const sizes = useMemo(
    () => items.map((it, i) => (typeof itemSize === 'number' ? itemSize : itemSize(it, i))),
    [items, itemSize],
  );
  const numericHeight = typeof height === 'number' ? height : 480;
  const { containerRef, onScroll, start, end, offsets, totalSize } = useVirtualList({
    sizes,
    overscan,
    defaultViewport: numericHeight,
  });

  const virtualize = items.length > threshold;
  const itemRole = role === 'listbox' ? 'option' : role === 'grid' ? 'row' : 'listitem';

  // Arrow key / Home / End navigation between focusable rows.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const root = containerRef.current;
    if (!root) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('[data-vrow]'));
    if (rows.length === 0) return;
    const idx = rows.findIndex((r) => r === document.activeElement || r.contains(document.activeElement));
    let next = idx;
    if (e.key === 'ArrowDown') next = Math.min(rows.length - 1, idx + 1);
    if (e.key === 'ArrowUp') next = Math.max(0, idx - 1);
    if (e.key === 'Home') next = 0;
    if (e.key === 'End') next = rows.length - 1;
    if (next !== idx && next >= 0) {
      e.preventDefault();
      rows[next].focus();
    }
  };

  if (items.length === 0) {
    return <div className={className}>{emptyState}</div>;
  }

  if (!virtualize) {
    return (
      <div
        ref={containerRef}
        role={role}
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        className={className}
      >
        {items.map((item, i) => (
          <div key={getKey(item, i)} role={itemRole} data-vrow tabIndex={-1}>
            {renderItem(item, i)}
          </div>
        ))}
      </div>
    );
  }

  const containerStyle: CSSProperties = {
    height,
    overflowY: 'auto',
    position: 'relative',
    contain: 'strict',
    WebkitOverflowScrolling: 'touch',
    overscrollBehavior: 'contain',
  };

  const visible: ReactNode[] = [];
  for (let i = start; i <= end; i++) {
    const item = items[i];
    if (item === undefined) continue;
    visible.push(
      <div
        key={getKey(item, i)}
        role={itemRole}
        data-vrow
        tabIndex={-1}
        aria-posinset={i + 1}
        aria-setsize={items.length}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, height: sizes[i], transform: `translateY(${offsets[i]}px)` }}
      >
        {renderItem(item, i)}
      </div>,
    );
  }

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      aria-rowcount={items.length}
      tabIndex={0}
      onScroll={onScroll}
      onKeyDown={onKeyDown}
      style={containerStyle}
      className={cn('focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600', className)}
    >
      <div style={{ height: totalSize, position: 'relative' }}>{visible}</div>
    </div>
  );
}

export const VirtualList = memo(VirtualListInner) as typeof VirtualListInner;
export default VirtualList;
