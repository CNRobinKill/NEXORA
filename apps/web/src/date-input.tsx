import { DatePicker } from 'antd';
import dayjs from 'dayjs';

/**
 * NxDateInput (design 2026-12-08): the one date control for every form.
 * Wraps antd DatePicker with the zh-CN locale (from ConfigProvider), a
 * fixed YYYY-MM-DD format and a Chinese placeholder, while the value
 * stays a plain 'YYYY-MM-DD' string in/out — '' means empty — so state
 * and API payloads are unchanged from the old native <input type=date>.
 */
export function NxDateInput({
  value,
  onChange,
  disabled,
}: {
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const parsed = value ? dayjs(value, 'YYYY-MM-DD') : null;
  return (
    <DatePicker
      value={parsed && parsed.isValid() ? parsed : null}
      onChange={(d) => onChange(d ? d.format('YYYY-MM-DD') : '')}
      format="YYYY-MM-DD"
      placeholder="请选择日期"
      allowClear
      disabled={disabled}
      style={{ width: '100%' }}
    />
  );
}
