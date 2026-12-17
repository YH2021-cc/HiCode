import { useLayoutEffect, useRef, useState } from 'react';
import Dropdown from './Dropdown';

const choices = [
  { value: '1', label: 'Enabled' },
  { value: '0', label: 'Disabled' },
];

export default function BooleanField({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [wide, setWide] = useState(true);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host) return;
    const measure = () => setWide(host.clientWidth >= 128);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, []);
  return (
    <span ref={ref} className="boolean-field">
      {wide ? (
        <Dropdown
          value={checked ? '1' : '0'}
          options={choices}
          disabled={disabled}
          onChange={(value) => onChange(value === '1')}
        />
      ) : (
        <input
          type="checkbox"
          disabled={disabled}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
      )}
    </span>
  );
}
