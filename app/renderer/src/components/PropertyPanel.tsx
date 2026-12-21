import { Children, Fragment, isValidElement, type ReactNode, type HTMLAttributes } from 'react';

// Group only contiguous parameter rows. Tables, navigation and specialized editors
// keep their own markup, event handlers and order.
function flatten(children: ReactNode): ReactNode[] {
  const nodes: ReactNode[] = [];
  Children.forEach(children, child => {
    if (isValidElement<{ children: ReactNode }>(child) && child.type === Fragment) {
      nodes.push(...flatten(child.props.children));
    } else if (child != null) nodes.push(child);
  });
  return Children.toArray(nodes);
}

export default function PropertyPanel({ children, className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const blocks: ReactNode[] = [];
  let title: ReactNode;
  let rows: ReactNode[] = [];
  let cards: ReactNode[] = [];
  function endCard() {
    if (rows.length) {
      cards.push(
        <section className="property-card" key={cards.length}>
          <div className="property-heading">
            {title ?? <span>Parameters</span>}
            <small>{String(rows.length).padStart(2, '0')} {rows.length === 1 ? 'field' : 'fields'}</small>
          </div>
          <div className="property-fields">{rows}</div>
        </section>,
      );
    } else if (title) {
      flushGrid();
      blocks.push(title);
    }
    rows = [];
    title = null;
  }
  function flushGrid() {
    if (cards.length) blocks.push(<div className="property-grid" key={'grid-' + blocks.length}>{cards}</div>);
    cards = [];
  }
  for (const child of flatten(children)) {
    const el = isValidElement<{ className?: string }>(child) ? child : null;
    const classes = el?.props.className?.split(' ');
    if (classes?.includes('f0-hidden')) continue;
    const name = classes?.[0];
    if (name === 'adc-group-title' || (el?.type === 'h4' && className === 'f1-usb')) {
      endCard();
      title = child;
    } else if (['watchdog-row', 'uart-mode-row', 'usb-line', 'sub-toggle', 'kv'].includes(name ?? '')) {
      rows.push(child);
    } else {
      endCard();
      flushGrid();
      blocks.push(child);
    }
  }
  endCard();
  flushGrid();
  return <div {...rest} className={className}>{blocks}</div>;
}
