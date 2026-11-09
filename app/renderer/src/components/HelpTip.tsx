import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';

interface Props {
  label: string;
  tip: string;
  children?: ReactNode;
  value?: string;
}

export default function HelpTip({ label, tip, children, value }: Props) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const id = useId();

  useEffect(() => {
    if (!open || !anchor.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const width = Math.min(280, window.innerWidth - 24);
    setPos({
      left: Math.min(Math.max(12, rect.left), window.innerWidth - width - 12),
      top: Math.min(rect.bottom + 7, window.innerHeight - 120),
    });
  }, [open]);

  return (
    <span className="help-field">
      <span
        ref={anchor}
        className="help-label"
        tabIndex={0}
        aria-describedby={id}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        {label}
      </span>
      {value && <span className="help-value">{value}</span>}
      {children}
      {open &&
        createPortal(
          <span id={id} className="help-pop" style={{ left: pos.left, top: pos.top }} role="tooltip">
            {tip}
          </span>,
          document.body,
        )}
    </span>
  );
}
