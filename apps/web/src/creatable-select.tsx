import { useEffect, useState, type CSSProperties } from 'react';
import { Button, Modal, Select, Space, Typography, message } from 'antd';
import type {
  DeliveryWarehouse,
  DictionaryOption,
  Manufacturer,
  OptionType,
  Supplier,
} from '@nexora/shared';
import {
  checkDictionaryOption,
  createDeliveryWarehouse,
  createDictionaryOption,
  createManufacturer,
  createSupplier,
  fetchDeliveryWarehouses,
  fetchDictionaryOptions,
  fetchEnabledManufacturers,
  fetchOptionTypes,
  fetchSuppliers,
  loadSession,
} from './api';

const { Text, Paragraph } = Typography;

const CREATE_SENTINEL = '__nexora_create__';

let optionTypesPromise: Promise<OptionType[]> | null = null;
function loadOptionTypes(): Promise<OptionType[]> {
  if (!optionTypesPromise) {
    optionTypesPromise = fetchOptionTypes().catch((err) => {
      optionTypesPromise = null;
      throw err;
    });
  }
  return optionTypesPromise;
}

function useOptionType(code: string): OptionType | null {
  const [type, setType] = useState<OptionType | null>(null);
  useEffect(() => {
    loadOptionTypes()
      .then((types) => setType(types.find((t) => t.code === code) ?? null))
      .catch(() => setType(null));
  }, [code]);
  return type;
}

function currentPermissions(): string[] {
  return loadSession()?.user.permissions ?? [];
}

interface PendingCreate {
  label: string;
  similar: DictionaryOption[];
  noPermission: boolean;
}

/**
 * CreatableSelect (design 2026-12-04 §2): a dictionary dropdown where a
 * value that is not in the list can be typed and — after the mandatory
 * confirmation dialog — created as a new option. Semantics of the dialog:
 *  - 创建并使用： the option is written (the category's create permission
 *    is enforced server-side) and selected.
 *  - 不创建： the typed text is kept as a one-off snapshot on this document
 *    only; it never enters the dropdown list.
 *  - 取消： nothing changes.
 * When the category's `allowInlineCreate` switch is off, no create entry
 * is offered at all and the empty state points at the maintenance UI.
 */
export function CreatableSelect({
  typeCode,
  value,
  onChange,
  placeholder,
  style,
  allowClear = true,
}: {
  typeCode: string;
  value?: string;
  onChange: (value: string | undefined) => void;
  placeholder?: string;
  style?: CSSProperties;
  allowClear?: boolean;
}) {
  const type = useOptionType(typeCode);
  const [options, setOptions] = useState<DictionaryOption[]>([]);
  const [oneOffs, setOneOffs] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<PendingCreate | null>(null);
  const [creating, setCreating] = useState(false);

  const reload = () => {
    fetchDictionaryOptions(typeCode, 'enabled')
      .then((d) => setOptions(d.list))
      .catch(() => undefined);
  };
  useEffect(reload, [typeCode]);

  const canCreate = !!type?.createPermission && currentPermissions().includes(type.createPermission);
  const allowCreate = !!type?.allowInlineCreate;
  const trimmed = search.trim();
  const hasExact = options.some((o) => o.label === trimmed) || oneOffs.includes(trimmed);
  const showCreateEntry = allowCreate && trimmed.length > 0 && !hasExact;

  const selectOptions = [
    ...options.map((o) => ({ label: o.label, value: o.label })),
    ...oneOffs
      .filter((label) => !options.some((o) => o.label === label))
      .map((label) => ({ label: `${label}（仅本次）`, value: label })),
    ...(value && !options.some((o) => o.label === value) && !oneOffs.includes(value)
      ? [{ label: value, value }]
      : []),
    ...(showCreateEntry
      ? [{ label: `＋ 新增：${trimmed}`, value: CREATE_SENTINEL }]
      : []),
  ];

  const startCreate = async (label: string) => {
    if (!canCreate) {
      setPending({ label, similar: [], noPermission: true });
      return;
    }
    try {
      const check = await checkDictionaryOption(typeCode, label);
      if (check.exact) {
        void message.info(`选项「${check.exact.label}」已存在，已为你选中`);
        onChange(check.exact.label);
        setSearch('');
        return;
      }
      setPending({ label, similar: check.similar, noPermission: false });
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '检查失败');
    }
  };

  const confirmCreate = async () => {
    if (!pending) return;
    setCreating(true);
    try {
      const result = await createDictionaryOption(typeCode, {
        label: pending.label,
        createdFrom: 'inline',
      });
      if (result.alreadyExists) {
        void message.info(`选项「${result.option.label}」已存在，已为你选中`);
      } else {
        void message.success(`已创建新选项「${result.option.label}」`);
      }
      reload();
      onChange(result.option.label);
      setPending(null);
      setSearch('');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  const useOneOff = () => {
    if (!pending) return;
    setOneOffs((prev) => (prev.includes(pending.label) ? prev : [...prev, pending.label]));
    onChange(pending.label);
    setPending(null);
    setSearch('');
  };

  return (
    <>
      <Select
        showSearch
        allowClear={allowClear}
        placeholder={placeholder}
        style={{ width: '100%', ...style }}
        value={value}
        options={selectOptions}
        filterOption={(input, option) =>
          String(option?.label ?? '').toLowerCase().includes(input.trim().toLowerCase())
        }
        onSearch={setSearch}
        onChange={(v) => {
          if (v === CREATE_SENTINEL) {
            void startCreate(trimmed);
            return;
          }
          onChange(v);
        }}
        notFoundContent={
          trimmed && !allowCreate ? (
            <Text type="secondary">该选项需在「{type?.name ?? typeCode}维护」中创建</Text>
          ) : undefined
        }
      />
      <Modal
        open={!!pending}
        title="发现未使用过的新选项"
        footer={null}
        onCancel={() => setPending(null)}
      >
        {pending?.noPermission ? (
          <>
            <Paragraph>
              你输入的「{pending.label}」不在{type?.name ?? ''}选项中。你没有新建
              {type?.name ?? ''}选项的权限（需要 {type?.createPermission}），不能直接创建新选项，
              请联系维护人，或把该值仅作为本次单据的一次性文本使用。
            </Paragraph>
            <Space>
              <Button type="primary" onClick={useOneOff}>
                不创建，仅本次使用
              </Button>
              <Button onClick={() => setPending(null)}>取消</Button>
            </Space>
          </>
        ) : (
          <>
            <Paragraph>
              检测到未使用过的新选项「{pending?.label}」，是否创建为新选项？创建后它会进入
              {type?.name ?? ''}下拉列表，今后可直接选用。
            </Paragraph>
            {pending && pending.similar.length > 0 && (
              <Paragraph type="secondary">
                已有相近选项，请先确认不是选错：
                {pending.similar.map((o) => o.label).join('、')}
              </Paragraph>
            )}
            <Space>
              <Button type="primary" loading={creating} onClick={() => void confirmCreate()}>
                创建并使用
              </Button>
              <Button onClick={useOneOff}>不创建，仅本次使用</Button>
              <Button onClick={() => setPending(null)}>取消</Button>
            </Space>
          </>
        )}
      </Modal>
    </>
  );
}

export type ArchiveKind = 'supplier' | 'manufacturer' | 'warehouse';
export type ArchiveRecord = Supplier | Manufacturer | DeliveryWarehouse;

const ARCHIVE_TYPE_CODE: Record<ArchiveKind, string> = {
  supplier: 'supplier',
  manufacturer: 'manufacturer',
  warehouse: 'warehouse',
};

/**
 * ArchiveSelect (design 2026-12-04 §2): a master-data dropdown (supplier /
 * manufacturer / warehouse) with the same confirmation dialog, but the
 * "不创建" branch cannot select the typed text — a document must reference
 * a real archive record. Quick-create writes a minimal record flagged
 * 待补全； the maintenance UI completes it later.
 */
export function ArchiveSelect({
  kind,
  value,
  onChange,
  placeholder,
  style,
}: {
  kind: ArchiveKind;
  value?: string;
  onChange: (id: string | undefined, record?: ArchiveRecord) => void;
  placeholder?: string;
  style?: CSSProperties;
}) {
  const type = useOptionType(ARCHIVE_TYPE_CODE[kind]);
  const [records, setRecords] = useState<ArchiveRecord[]>([]);
  const [search, setSearch] = useState('');
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const reload = () => {
    const loader =
      kind === 'supplier'
        ? fetchSuppliers()
        : kind === 'manufacturer'
          ? fetchEnabledManufacturers()
          : fetchDeliveryWarehouses();
    loader.then((d) => setRecords(d.list as ArchiveRecord[])).catch(() => undefined);
  };
  useEffect(reload, [kind]);

  const canCreate = !!type?.createPermission && currentPermissions().includes(type.createPermission);
  const allowCreate = !!type?.allowInlineCreate;
  const trimmed = search.trim();
  const hasExact = records.some((r) => r.name === trimmed);
  const showCreateEntry = allowCreate && trimmed.length > 0 && !hasExact;

  const confirmCreate = async () => {
    if (!pendingLabel) return;
    setCreating(true);
    try {
      const result =
        kind === 'supplier'
          ? await createSupplier({ name: pendingLabel, quickCreate: true, createdFrom: 'inline' })
          : kind === 'manufacturer'
            ? await createManufacturer({
                name: pendingLabel,
                quickCreate: true,
                createdFrom: 'inline',
              })
            : await createDeliveryWarehouse({
                name: pendingLabel,
                quickCreate: true,
                createdFrom: 'inline',
              });
      if (result.alreadyExists) {
        void message.info(`「${result.record.name}」已存在，已为你选中`);
      } else {
        void message.success(`已快速建档「${result.record.name}」（待补全，请到维护界面补齐）`);
      }
      setRecords((prev) =>
        prev.some((r) => r.id === result.record.id)
          ? prev
          : [...prev, result.record as ArchiveRecord],
      );
      onChange(result.record.id, result.record as ArchiveRecord);
      setPendingLabel(null);
      setSearch('');
    } catch (err) {
      void message.error(err instanceof Error ? err.message : '创建失败');
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <Select
        showSearch
        allowClear
        placeholder={placeholder}
        style={{ width: '100%', ...style }}
        value={value}
        options={[
          ...records.map((r) => ({
            label: r.incomplete ? `${r.name}（待补全）` : r.name,
            value: r.id,
          })),
          ...(showCreateEntry ? [{ label: `＋ 新增：${trimmed}`, value: CREATE_SENTINEL }] : []),
        ]}
        filterOption={(input, option) =>
          String(option?.label ?? '').toLowerCase().includes(input.trim().toLowerCase())
        }
        onSearch={setSearch}
        onChange={(v) => {
          if (v === CREATE_SENTINEL) {
            setPendingLabel(trimmed);
            return;
          }
          onChange(v, records.find((r) => r.id === v));
        }}
        notFoundContent={
          trimmed && !allowCreate ? (
            <Text type="secondary">该选项需在「{type?.name ?? ''}维护」中创建</Text>
          ) : undefined
        }
      />
      <Modal
        open={pendingLabel !== null}
        title="发现未使用过的新选项"
        footer={null}
        onCancel={() => setPendingLabel(null)}
      >
        <Paragraph>
          检测到未使用过的新{type?.name ?? '选项'}「{pendingLabel}」，是否创建为新选项？
          创建后将以快速建档方式写入{type?.name ?? ''}档案（标记为待补全），其余字段请到维护界面补齐。
        </Paragraph>
        {!canCreate && (
          <Paragraph type="danger">
            你没有新建{type?.name ?? ''}的权限（需要 {type?.createPermission}），不能创建。
            档案类选项不创建就无法选用，请联系维护人或选择已有选项。
          </Paragraph>
        )}
        <Space>
          <Button
            type="primary"
            loading={creating}
            disabled={!canCreate}
            onClick={() => void confirmCreate()}
          >
            创建并使用
          </Button>
          <Button
            onClick={() => {
              void message.info('未创建档案，不能选用该项');
              setPendingLabel(null);
            }}
          >
            不创建
          </Button>
          <Button onClick={() => setPendingLabel(null)}>取消</Button>
        </Space>
      </Modal>
    </>
  );
}
