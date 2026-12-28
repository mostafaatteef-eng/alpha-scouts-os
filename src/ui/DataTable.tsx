import type { ReactNode } from 'react';

export interface Column<Row> {
  key: string;
  header: ReactNode;
  cell: (row: Row) => ReactNode;
  primary?: boolean;
  optional?: boolean;
}

export interface DataTableProps<Row> {
  caption: string;
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  cardsOnPhone?: boolean;
  empty?: ReactNode;
}

/**
 * One table, two presentations. Each cell carries `data-label` so the phone card can say what the value is, and an
 * optional column disappears below 640px rather than forcing a sideways scroll.
 */
export function DataTable<Row>({ caption, columns, rows, rowKey, cardsOnPhone = true, empty }: DataTableProps<Row>) {
  if (rows.length === 0 && empty) return <>{empty}</>;
  return (
    <div className={`as-tablewrap ${cardsOnPhone ? 'as-tablewrap--cards' : ''}`.trim()}>
      <table className={`as-table as-table--compact ${cardsOnPhone ? 'as-table--cards' : ''}`.trim()}>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" data-col={column.optional ? 'optional' : undefined}>{column.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)}>
              {columns.map((column) => (
                <td
                  key={column.key}
                  data-label={typeof column.header === 'string' ? column.header : column.key}
                  data-col={column.optional ? 'optional' : undefined}
                  data-primary={column.primary ? '' : undefined}
                >
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
