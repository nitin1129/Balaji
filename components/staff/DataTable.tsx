import ClickableRows from './ClickableRows';

/* The staff table. Columns say what to show and how to line it up; numbers align to the end and
   use tabular figures. Every list lays its rows on one shared column grid: a column's `col` kind
   (a status, a phone number, a date, the actions...) reserves the same width on every list and
   every row, whatever is in it, and the naming columns share what is left, so nothing shifts
   between rows, filters or pages (once the table is 900px wide; narrower it sizes from content). On narrow screens each row becomes a small stacked block with
   its own labels, so the page never scrolls sideways. With no rows it shows `empty` instead. With
   `rowHref` a click anywhere on a row opens its page (the row's own link stays for the keyboard). */

/** The reserved widths of the shared list grid (styles/staff/components.css). */
export type ColKind = 'tag' | 'phone' | 'status' | 'num' | 'date' | 'range' | 'time' | 'person' | 'action';

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => React.ReactNode;
  align?: 'start' | 'end';
  /** The column that names the row: shown as the block's heading on phones. */
  primary?: boolean;
  width?: string;
  /** Its reserved width on the shared grid; without one it shares what is left with the others. */
  col?: ColKind;
  /** Extra class on this column's cells, for a page's own narrow-screen layout. */
  className?: string;
};

export default function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  empty,
  className,
  rowHref,
}: {
  /** Read out by screen readers; not shown. */
  caption: string;
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  empty?: React.ReactNode;
  /** Extra class on the table, e.g. to give its rows a page's own phone layout. */
  className?: string;
  /** The page a row opens when clicked anywhere. */
  rowHref?: (row: T) => string;
}) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  const table = (
    <table className={['st-table', 'st-table--grid', className].filter(Boolean).join(' ')}>
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        {columns.map((c) => (
          <col key={c.key} className={c.col ? `st-col st-col--${c.col}` : 'st-col'} style={c.width ? { width: c.width } : undefined} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((c) => (
            <th key={c.key} scope="col" className={c.align === 'end' ? 'is-end' : undefined} style={c.width ? { width: c.width } : undefined}>
              {c.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)} data-href={rowHref ? rowHref(row) : undefined}>
            {columns.map((c) => (
              <td
                key={c.key}
                data-label={c.header}
                className={[c.align === 'end' ? 'is-end' : '', c.primary ? 'is-primary' : '', c.className ?? ''].join(' ').trim() || undefined}
              >
                {c.cell(row)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  // the wrapper is the container the shared grid measures (styles/staff/components.css)
  return <div className="st-table-wrap">{rowHref ? <ClickableRows>{table}</ClickableRows> : table}</div>;
}
