import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button, Modal, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType, TableProps } from 'antd/es/table';

const { Text } = Typography;

/**
 * DataTable (design 2026-12-06 §2): the one table container used by every
 * page. Columns MUST declare a width; the table's initial width is the sum
 * of the header-defined column widths, columns never compress when the
 * viewport narrows — the wrapper grows its own horizontal scrollbar
 * instead, and the page never scrolls horizontally (see table.css).
 */
export interface DataTableProps<T extends object> extends Omit<TableProps<T>, 'columns'> {
  columns: ColumnsType<T>;
  /** Row index (into dataSource) that should render highlighted. */
  selectedIndex?: number | null;
  /** When set, rows are clickable and report their index. */
  onRowSelect?: (record: T, index: number) => void;
}

export function DataTable<T extends object>({
  columns,
  selectedIndex,
  onRowSelect,
  ...rest
}: DataTableProps<T>) {
  const normalized = columns.map((col) => {
    const merged = {
      ellipsis: true,
      width: 120,
      ...col,
    };
    // Narrow columns (<= 72px) must never ellipsis-truncate their header:
    // cell padding alone is 32px, so e.g. a 50px 序号 column leaves only
    // 18px for a ~28px two-character header (bug fixed 2026-12-07).
    // An explicitly set ellipsis on the column definition always wins.
    if (
      col.ellipsis === undefined &&
      typeof merged.width === 'number' &&
      merged.width <= 72
    ) {
      merged.ellipsis = false;
    }
    // Essential-value columns must never truncate (bug 2026-12-08: a
    // 110px 交货期 column showed "2026-10-…" — a YYYY-MM-DD date needs
    // ~86px of text + 32px cell padding). Dates, document numbers and
    // numeric amounts get a guaranteed minimum width and ellipsis off,
    // whatever the page declared; long-text columns keep ellipsis but
    // expose the full value via the native title tooltip.
    if (typeof col.title === 'string' && typeof merged.width === 'number') {
      const essential: [RegExp, number][] = [
        [/日期|交货期|到货|时间/, 132],
        [/编号|单号|请购单/, 150],
        [/数量|金额|单价/, 128],
      ];
      for (const [pattern, minWidth] of essential) {
        if (pattern.test(col.title)) {
          if (merged.width < minWidth) merged.width = minWidth;
          merged.ellipsis = false;
          break;
        }
      }
    }
    if (merged.ellipsis === true) {
      merged.ellipsis = { showTitle: true };
    }
    return merged;
  }) as ColumnsType<T>;
  const totalWidth = normalized.reduce(
    (sum, col) => sum + (typeof col.width === 'number' ? col.width : 120),
    0,
  );
  return (
    <div className="nx-table-scroll">
      <Table<T>
        {...rest}
        columns={normalized}
        tableLayout="fixed"
        scroll={{ x: totalWidth }}
        onRow={(record, index) => ({
          className: [
            onRowSelect ? 'nx-row-clickable' : '',
            selectedIndex !== null && selectedIndex !== undefined && index === selectedIndex
              ? 'nx-row-selected'
              : '',
          ]
            .filter(Boolean)
            .join(' '),
          onClick: () => {
            if (onRowSelect && index !== undefined) onRowSelect(record, index);
          },
        })}
      />
    </div>
  );
}

/**
 * TableEditor (design 2026-12-06 §1): the editor-above / table-below
 * pattern for every editable line table.
 *
 *  - All inputs live in the editor area above; the table below is a
 *    read-only DataTable whose rows contain no inputs and no buttons.
 *  - Clicking a row only highlights it and loads its values into the
 *    editor ("编辑中：第 N 行" mode).
 *  - 新增 mode: 添加 appends the draft as a new row and clears the editor.
 *  - 编辑 mode: 保存修改 and 删除此行 both require a confirmation dialog
 *    (delete shows a one-line summary of the row). With unsaved changes,
 *    selecting another row or cancelling asks "有未保存的修改，是否放弃？"
 *    before discarding.
 *  - Validation errors render in the editor area, never inside the table.
 *
 * The parent owns `rows` and `draft`; remount (via `key`) to reset the
 * editor when rows are rebuilt externally (e.g. PR line picking).
 */
export interface TableEditorProps<T extends object> {
  title: string;
  rows: T[];
  onRowsChange: (rows: T[]) => void;
  draft: T;
  onDraftChange: (draft: T) => void;
  emptyDraft: () => T;
  renderEditor: (draft: T, patch: (partial: Partial<T>) => void) => ReactNode;
  columns: ColumnsType<T>;
  validate?: (draft: T) => string[];
  summarize: (row: T, index: number) => string;
}

export function TableEditor<T extends object>({
  title,
  rows,
  onRowsChange,
  draft,
  onDraftChange,
  emptyDraft,
  renderEditor,
  columns,
  validate,
  summarize,
}: TableEditorProps<T>) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const snapshotRef = useRef<string>(JSON.stringify(emptyDraft()));

  const dirty = JSON.stringify(draft) !== snapshotRef.current;

  // Rows rebuilt/shrunk externally: drop a now-invalid selection.
  useEffect(() => {
    if (selectedIndex !== null && selectedIndex >= rows.length) {
      setSelectedIndex(null);
      snapshotRef.current = JSON.stringify(draft);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows.length]);

  const resetToNew = () => {
    const empty = emptyDraft();
    snapshotRef.current = JSON.stringify(empty);
    onDraftChange(empty);
    setSelectedIndex(null);
    setErrors([]);
  };

  const loadRow = (index: number) => {
    const row = { ...rows[index] };
    snapshotRef.current = JSON.stringify(row);
    onDraftChange(row);
    setSelectedIndex(index);
    setErrors([]);
  };

  const requestSelect = (index: number) => {
    if (index === selectedIndex) return;
    if (dirty) {
      Modal.confirm({
        title: '有未保存的修改',
        content: '有未保存的修改，是否放弃？放弃后将加载所选行。',
        okText: '放弃并切换',
        cancelText: '继续编辑',
        onOk: () => loadRow(index),
      });
      return;
    }
    loadRow(index);
  };

  const runValidation = (): boolean => {
    const problems = validate ? validate(draft) : [];
    setErrors(problems);
    return problems.length === 0;
  };

  const onAdd = () => {
    if (!runValidation()) return;
    onRowsChange([...rows, { ...draft }]);
    resetToNew();
  };

  const onSave = () => {
    if (selectedIndex === null) return;
    if (!runValidation()) return;
    const index = selectedIndex;
    Modal.confirm({
      title: `是否保存对第 ${index + 1} 行的修改？`,
      content: summarize(draft, index),
      okText: '保存',
      cancelText: '取消',
      onOk: () => {
        onRowsChange(rows.map((row, i) => (i === index ? { ...draft } : row)));
        snapshotRef.current = JSON.stringify(draft);
        setErrors([]);
      },
    });
  };

  const onDelete = () => {
    if (selectedIndex === null) return;
    const index = selectedIndex;
    Modal.confirm({
      title: `是否删除第 ${index + 1} 行？`,
      content: summarize(rows[index], index),
      okText: '删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      onOk: () => {
        onRowsChange(rows.filter((_, i) => i !== index));
        resetToNew();
      },
    });
  };

  const onCancelEdit = () => {
    if (dirty) {
      Modal.confirm({
        title: '有未保存的修改',
        content: '有未保存的修改，是否放弃？',
        okText: '放弃',
        cancelText: '继续编辑',
        onOk: resetToNew,
      });
      return;
    }
    resetToNew();
  };

  const patch = (partial: Partial<T>) => onDraftChange({ ...draft, ...partial });

  return (
    <Space direction="vertical" size={12} style={{ width: '100%' }}>
      <div
        style={{
          border: '1px solid var(--nx-border)',
          borderRadius: 12,
          padding: 12,
          background: 'var(--nx-surface-muted)',
        }}
      >
        <Space style={{ marginBottom: 12 }}>
          <Text strong>{title} · </Text>
          <Text strong>
            {selectedIndex === null ? '新增一行' : `编辑中：第 ${selectedIndex + 1} 行`}
          </Text>
          {dirty && <Tag color="orange">有未保存的修改</Tag>}
        </Space>
        {renderEditor(draft, patch)}
        {errors.length > 0 && (
          <div style={{ marginTop: 8 }}>
            {errors.map((err) => (
              <Text key={err} type="danger" style={{ display: 'block' }}>
                {err}
              </Text>
            ))}
          </div>
        )}
        <Space style={{ marginTop: 12 }}>
          {selectedIndex === null ? (
            <Button type="primary" onClick={onAdd}>
              添加
            </Button>
          ) : (
            <>
              <Button type="primary" onClick={onSave}>
                保存修改
              </Button>
              <Button danger onClick={onDelete}>
                删除此行
              </Button>
              <Button onClick={onCancelEdit}>取消编辑</Button>
            </>
          )}
        </Space>
      </div>
      <DataTable<T>
        rowKey={(_, index) => String(index)}
        pagination={false}
        dataSource={rows}
        columns={columns}
        selectedIndex={selectedIndex}
        onRowSelect={(_, index) => requestSelect(index)}
      />
    </Space>
  );
}
