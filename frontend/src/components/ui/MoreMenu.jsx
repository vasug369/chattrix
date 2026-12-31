import { useEffect, useRef, useState } from 'react';
import { Button } from './Glass';
import Icon from './Icon';

/**
 * A "⋯" button with a small dropdown of actions. Closes on outside click and
 * on Escape.
 *
 * items: [{ label, onSelect, danger?, icon? }]
 */
export default function MoreMenu({ items, label = 'More actions', size = 'sm' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => {
      if (!ref.current?.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <Button
        size={size}
        variant="text"
        className="touch-target !px-2"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="more" size={20} strokeWidth={2.5} />
      </Button>
      {open && (
        <div role="menu" className="glass-panel absolute right-0 top-full z-20 mt-2 w-56 p-2 animate-scale-in">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-[var(--surface-hover)]"
              style={{ color: item.danger ? 'var(--danger)' : 'var(--text)' }}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              {item.icon && <Icon name={item.icon} size={16} />}
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
