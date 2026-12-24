import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { MenuPosition, ResolvedMenuItem } from '../../types/contextMenu';
import { ariaKeyShortcuts, formatShortcut, matchesShortcut } from '../../utils/shortcuts';
import { cn } from '../../utils/cn';

export interface ContextMenuProps {
  items: ResolvedMenuItem[];
  position: MenuPosition;
  onClose: () => void;
  /** Accessible name for the menu. */
  label?: string;
  /** Element that regains focus when the menu closes. Defaults to the previously focused element. */
  returnFocusTo?: HTMLElement | null;
  className?: string;
}

const VIEWPORT_MARGIN = 8;

/** Clamp a menu of the given size so it stays fully inside the viewport. */
export function clampToViewport(
  pos: MenuPosition,
  size: { width: number; height: number },
  viewport: { width: number; height: number },
  margin: number = VIEWPORT_MARGIN,
): MenuPosition {
  const maxX = Math.max(margin, viewport.width - size.width - margin);
  const maxY = Math.max(margin, viewport.height - size.height - margin);
  return {
    x: Math.min(Math.max(pos.x, margin), maxX),
    y: Math.min(Math.max(pos.y, margin), maxY),
  };
}

export function ContextMenu({ items, position, onClose, label = 'Context menu', returnFocusTo, className }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previouslyFocused = useRef<HTMLElement | null>(
    typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null,
  );
  const [coords, setCoords] = useState<MenuPosition>(position);

  const enabledIdx = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0);
  const [active, setActive] = useState<number>(enabledIdx[0] ?? -1);

  // Viewport clamping after measuring.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setCoords(
      clampToViewport(position, { width: rect.width, height: rect.height }, { width: window.innerWidth, height: window.innerHeight }),
    );
  }, [position, items.length]);

  // Move DOM focus to the active item.
  useEffect(() => {
    if (active >= 0) itemRefs.current[active]?.focus();
    else menuRef.current?.focus();
  }, [active]);

  // Outside interaction closes the menu.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent | MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onClose();
    };
    const onDismiss = () => onClose();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('contextmenu', onPointerDown, true);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('blur', onDismiss);
    window.addEventListener('scroll', onDismiss, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('contextmenu', onPointerDown, true);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('blur', onDismiss);
      window.removeEventListener('scroll', onDismiss, true);
    };
  }, [onClose]);

  // Return focus when unmounted.
  useEffect(() => {
    const target = previouslyFocused.current;
    return () => {
      const dest = returnFocusTo ?? target;
      if (dest && typeof dest.focus === 'function' && document.contains(dest)) dest.focus();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activate = useCallback(
    (index: number) => {
      const item = items[index];
      if (!item || item.disabled) return;
      onClose();
      void item.onSelect();
    },
    [items, onClose],
  );

  const move = (dir: 1 | -1) => {
    if (!enabledIdx.length) return;
    const pos = enabledIdx.indexOf(active);
    const next = pos === -1 ? (dir === 1 ? 0 : enabledIdx.length - 1) : (pos + dir + enabledIdx.length) % enabledIdx.length;
    setActive(enabledIdx[next]);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        move(1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        move(-1);
        return;
      case 'Home':
        e.preventDefault();
        if (enabledIdx.length) setActive(enabledIdx[0]);
        return;
      case 'End':
        e.preventDefault();
        if (enabledIdx.length) setActive(enabledIdx[enabledIdx.length - 1]);
        return;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (active >= 0) activate(active);
        return;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      case 'Tab':
        e.preventDefault();
        onClose();
        return;
      default:
        break;
    }
    // Mnemonic / shortcut activation.
    const hit = items.findIndex((it) => !it.disabled && matchesShortcut(e.nativeEvent, it.shortcut));
    if (hit >= 0) {
      e.preventDefault();
      activate(hit);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      aria-orientation="vertical"
      tabIndex={-1}
      data-testid="context-menu"
      onKeyDown={onKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      style={{ position: 'fixed', left: coords.x, top: coords.y, zIndex: 1000 }}
      className={cn(
        'min-w-[200px] max-w-[320px] rounded-lg border border-gray-200 bg-white py-1 shadow-xl outline-none',
        'dark:border-gray-700 dark:bg-gray-900',
        className,
      )}
    >
      {items.length === 0 && (
        <div role="none" className="px-3 py-2 text-sm text-gray-500">
          No actions available
        </div>
      )}
      {items.map((item, i) => {
        const Icon = item.icon;
        const isActive = i === active;
        return (
          <div key={item.id} role="none">
            {item.separatorBefore && <div role="separator" className="my-1 h-px bg-gray-200 dark:bg-gray-700" />}
            <button
              ref={(el) => {
                itemRefs.current[i] = el;
              }}
              type="button"
              role="menuitem"
              data-testid={`context-menu-item-${item.id}`}
              tabIndex={isActive ? 0 : -1}
              aria-disabled={item.disabled || undefined}
              aria-keyshortcuts={ariaKeyShortcuts(item.shortcut)}
              disabled={item.disabled}
              onMouseEnter={() => !item.disabled && setActive(i)}
              onClick={() => activate(i)}
              className={cn(
                'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm focus:outline-none',
                item.danger ? 'text-red-700 dark:text-red-400' : 'text-gray-800 dark:text-gray-100',
                isActive && !item.disabled && (item.danger ? 'bg-red-50 dark:bg-red-950' : 'bg-indigo-50 dark:bg-gray-800'),
                item.disabled && 'cursor-not-allowed opacity-50',
              )}
            >
              {Icon ? <Icon size={16} aria-hidden="true" className="shrink-0" /> : <span className="w-4 shrink-0" aria-hidden="true" />}
              <span className="flex-1 truncate">{item.label}</span>
              {item.shortcut && (
                <kbd aria-hidden="true" className="ml-4 text-xs text-gray-500 dark:text-gray-400">
                  {formatShortcut(item.shortcut)}
                </kbd>
              )}
            </button>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}

export default ContextMenu;
