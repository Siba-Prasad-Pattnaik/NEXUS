import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject, UIEvent } from 'react';

/** Prefix sums of row sizes. Result has `sizes.length + 1` entries; last is total height. */
export function computeOffsets(sizes: readonly number[]): number[] {
  const offsets = new Array<number>(sizes.length + 1);
  offsets[0] = 0;
  for (let i = 0; i < sizes.length; i++) offsets[i + 1] = offsets[i] + sizes[i];
  return offsets;
}

/**
 * Inclusive [start, end] row range intersecting the viewport, widened by `overscan` rows.
 * Returns [0, -1] when there are no rows.
 */
export function computeRange(
  offsets: readonly number[],
  scrollTop: number,
  viewport: number,
  overscan = 2,
): [number, number] {
  const count = offsets.length - 1;
  if (count <= 0) return [0, -1];
  const top = Math.max(0, scrollTop);
  const bottom = top + Math.max(0, viewport);

  // first row whose bottom edge is below `top`
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (offsets[mid + 1] > top) hi = mid;
    else lo = mid + 1;
  }
  const first = lo;

  // last row whose top edge is above `bottom`
  lo = first;
  hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] < bottom) lo = mid;
    else hi = mid - 1;
  }
  const last = lo;

  return [Math.max(0, first - overscan), Math.min(count - 1, last + overscan)];
}

export interface UseVirtualListOptions {
  /** Height in px of every row (fixed) or per-row sizes. */
  sizes: readonly number[];
  /** Fallback viewport height before the container is measured. */
  defaultViewport?: number;
  overscan?: number;
}

export interface UseVirtualListResult {
  containerRef: RefObject<HTMLDivElement>;
  onScroll: (e: UIEvent<HTMLDivElement>) => void;
  start: number;
  end: number;
  offsets: number[];
  totalSize: number;
  scrollToIndex: (index: number, align?: 'start' | 'center') => void;
}

export function useVirtualList({
  sizes,
  defaultViewport = 480,
  overscan = 4,
}: UseVirtualListOptions): UseVirtualListResult {
  const containerRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(defaultViewport);
  const frame = useRef<number | null>(null);

  const offsets = useMemo(() => computeOffsets(sizes), [sizes]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const measure = () => {
      if (el.clientHeight > 0) setViewport(el.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );

  // rAF-throttled scroll handler keeps scrolling at display refresh rate.
  const onScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      setScrollTop(top);
    });
  }, []);

  const [start, end] = useMemo(
    () => computeRange(offsets, scrollTop, viewport, overscan),
    [offsets, scrollTop, viewport, overscan],
  );

  const scrollToIndex = useCallback(
    (index: number, align: 'start' | 'center' = 'start') => {
      const el = containerRef.current;
      if (!el || index < 0 || index >= offsets.length - 1) return;
      const base = offsets[index];
      const top = align === 'center' ? base - (el.clientHeight - sizes[index]) / 2 : base;
      el.scrollTop = Math.max(0, top);
      setScrollTop(el.scrollTop);
    },
    [offsets, sizes],
  );

  return {
    containerRef,
    onScroll,
    start,
    end,
    offsets,
    totalSize: offsets[offsets.length - 1] ?? 0,
    scrollToIndex,
  };
}

export default useVirtualList;
