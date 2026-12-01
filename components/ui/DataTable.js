'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Search } from 'lucide-react';
import { downloadCsv } from '@/lib/client/format';
import { trackUsage } from '@/components/UsageBeacon';

const cellValue = (column, row) => (column.csv ? column.csv(row) : row[column.key]);
const INTERACTIVE = 'a, button, input, select, textarea, label';

/**
 * Sortable table with optional search, paging and CSV export.
 *
 * columns: [{ key, label, align?: 'right', render?(row), sort?(row), csv?(row) | false, sortable?, hint?, cellStyle?(row) }]
 * `hint` is the column's definition, shown on hovering the header (components/views/definitions.js).
 * `csv` is also what search matches against, so give link and badge columns one.
 * `cellStyle(row)` styles a body cell, for shading by value (the SDR page's period table).
 * `onRowClick(row)` makes rows open something (Enter or Space from the keyboard);
 * clicks on links and buttons inside a row still do their own thing. `activeKey`
 * marks the row whose details are open. `footerRow` is a total: it stays under the
 * rows whichever way they sort, and goes last in the export.
 * Each export is logged to GTM Hub as `export_csv`, named by `exportKind` when given:
 * set it where `exportName` carries a person's or a campaign's name.
 */
export default function DataTable({
  columns,
  rows = [],
  rowKey = (row, i) => row.id ?? i,
  initialSort = null,
  searchable = false,
  searchPlaceholder = 'Search',
  pageSize = 25,
  exportName,
  exportKind,
  empty = 'Nothing in this range.',
  toolbar,
  dense = false,
  onRowClick,
  rowLabel,
  activeKey = null,
  footerRow = null,
}) {
  const [sort, setSort] = useState(initialSort);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(row => columns.some(c => c.csv !== false && String(cellValue(c, row) ?? '').toLowerCase().includes(q)));
  }, [rows, query, columns]);

  const sorted = useMemo(() => {
    const column = sort && columns.find(c => c.key === sort.key);
    if (!column) return filtered;
    const get = column.sort || (row => row[column.key]);
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1; // empty values sink, whichever way the column is sorted
      if (vb == null) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
  }, [filtered, sort, columns]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = sorted.slice(current * pageSize, (current + 1) * pageSize);

  const toggleSort = key => {
    setPage(0);
    setSort(s => (s?.key === key ? { key, dir: s.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: 'desc' }));
  };

  const exportCsv = () => {
    downloadCsv(
      exportName,
      columns.filter(c => c.csv !== false).map(c => ({
        label: typeof c.label === 'string' ? c.label : c.key,
        key: c.key,
        csv: typeof c.csv === 'function' ? c.csv : undefined,
      })),
      footerRow ? [...sorted, footerRow] : sorted
    );
    trackUsage('export_csv', { quantity: sorted.length, unit: 'rows', detail: { table: exportKind || exportName } });
  };

  const rowProps = (row, key) => {
    if (!onRowClick) return {};
    const label = rowLabel ? rowLabel(row) : undefined;
    return {
      className: `dt-clickable${activeKey != null && key === activeKey ? ' dt-active' : ''}`,
      tabIndex: 0,
      title: label,
      'aria-label': label,
      onClick: e => {
        if (!e.target.closest(INTERACTIVE)) onRowClick(row);
      },
      onKeyDown: e => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onRowClick(row);
        }
      },
    };
  };

  return (
    <div className="dt">
      {(searchable || exportName || toolbar) && (
        <div className="dt-toolbar">
          <div className="dt-toolbar-left">
            {searchable && (
              <label className="search-input">
                <Search className="search-icon" aria-hidden="true" />
                <span className="sr-only">{searchPlaceholder}</span>
                <input value={query} placeholder={searchPlaceholder} onChange={e => { setQuery(e.target.value); setPage(0); }} />
              </label>
            )}
            {toolbar}
          </div>
          <div className="dt-toolbar-right">
            <span className="muted" style={{ fontSize: 12 }}>
              {sorted.length === rows.length ? `${rows.length} rows` : `${sorted.length} of ${rows.length} rows`}
            </span>
            {exportName && (
              <button type="button" className="btn btn-small" onClick={exportCsv} disabled={!sorted.length}>
                <Download aria-hidden="true" />Export CSV
              </button>
            )}
          </div>
        </div>
      )}

      <div className="dt-scroll">
        <table className={`data-table${dense ? ' dense' : ''}`}>
          <thead>
            <tr>
              {columns.map(c => {
                const active = sort?.key === c.key;
                const Icon = active && sort.dir === 'asc' ? ChevronUp : ChevronDown;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    className={c.align === 'right' ? 'num' : undefined}
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {c.sortable === false ? <span className={c.hint ? 'dt-hint' : undefined} title={c.hint}>{c.label}</span> : (
                      <button type="button" className="dt-sort" onClick={() => toggleSort(c.key)} title={c.hint}>
                        <span className={c.hint ? 'dt-hint' : undefined}>{c.label}</span>{active && <Icon aria-hidden="true" />}
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={columns.length} className="dt-empty">{query ? 'No rows match that search.' : empty}</td></tr>
            ) : visible.map((row, i) => {
              const key = rowKey(row, i);
              return (
                <tr key={key} {...rowProps(row, key)}>
                  {columns.map(c => (
                    <td key={c.key} className={c.align === 'right' ? 'num' : undefined} style={c.cellStyle?.(row)}>
                      {c.render ? c.render(row) : (row[c.key] ?? '–')}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          {footerRow && (
            <tfoot>
              <tr>
                {columns.map(c => (
                  <td key={c.key} className={c.align === 'right' ? 'num' : undefined}>
                    {c.render ? c.render(footerRow) : (footerRow[c.key] ?? '–')}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {pages > 1 && (
        <div className="dt-pager">
          <span>{current * pageSize + 1}–{Math.min((current + 1) * pageSize, sorted.length)} of {sorted.length}</span>
          <span style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-small" disabled={current === 0} onClick={() => setPage(current - 1)}>
              <ChevronLeft aria-hidden="true" />Previous
            </button>
            <button type="button" className="btn btn-small" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
              Next<ChevronRight aria-hidden="true" />
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
