/**
 * Money helpers (design §2): money and quantities travel across the API as
 * decimal strings and are stored as numeric — never floats. All arithmetic
 * here is BigInt-scaled integer math, so 10560 × 15.80 is exactly 166848.00
 * on the API, the web UI and (later) an AI tool call alike.
 */

/** Parse a non-negative decimal string into a BigInt scaled by 10^scale. */
function parseScaled(value: string, scale: number): bigint {
  const trimmed = value.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) {
    throw new Error(`invalid decimal: ${value}`);
  }
  const [intPart, fracPart = ''] = trimmed.split('.');
  if (fracPart.length > scale) {
    throw new Error(`too many decimal places (max ${scale}): ${value}`);
  }
  const frac = (fracPart + '0'.repeat(scale)).slice(0, scale) || '0';
  return BigInt(intPart) * 10n ** BigInt(scale) + BigInt(frac);
}

/** Format a BigInt scaled by 10^scale back into a decimal string. */
function formatScaled(scaled: bigint, scale: number): string {
  const base = 10n ** BigInt(scale);
  const intPart = scaled / base;
  const fracPart = scaled % base;
  if (scale === 0) return intPart.toString();
  return `${intPart.toString()}.${fracPart.toString().padStart(scale, '0')}`;
}

/**
 * Line amount = quantity (up to 4 dp) × unit price (up to 2 dp), rounded
 * half-up to 2 dp and returned as a 2-dp decimal string.
 */
export function multiplyQuantityPrice(quantity: string, unitPrice: string): string {
  const qty = parseScaled(quantity, 4); // 10^4
  const price = parseScaled(unitPrice, 2); // 10^2
  const product = qty * price; // 10^6
  const cents = (product + 5000n) / 10000n; // round half-up to 10^2
  return formatScaled(cents, 2);
}

/** Sum of 2-dp money strings, returned as a 2-dp decimal string. */
export function sumMoney(amounts: string[]): string {
  let total = 0n;
  for (const amount of amounts) total += parseScaled(amount, 2);
  return formatScaled(total, 2);
}

/** Add two quantity strings (up to 4 dp), exact BigInt math, 4-dp result. */
export function addQuantities(a: string, b: string): string {
  return formatScaled(parseScaled(a, 4) + parseScaled(b, 4), 4);
}

/** Subtract quantity b from a (both up to 4 dp); the result may be negative. */
export function subtractQuantities(a: string, b: string): string {
  const diff = parseScaled(a, 4) - parseScaled(b, 4);
  if (diff < 0n) return `-${formatScaled(-diff, 4)}`;
  return formatScaled(diff, 4);
}

/** Compare two quantity strings (up to 4 dp): -1, 0 or 1. */
export function compareQuantities(a: string, b: string): number {
  const diff = parseScaled(a, 4) - parseScaled(b, 4);
  if (diff < 0n) return -1;
  if (diff > 0n) return 1;
  return 0;
}

const CN_DIGITS = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
const CN_SMALL_UNITS = ['', '拾', '佰', '仟'];
const CN_GROUP_UNITS = ['', '万', '亿', '兆'];

/** Convert the integer part (a digit string, no sign) to Chinese financial words. */
function integerToWords(intStr: string): string {
  const digits = intStr.replace(/^0+/, '');
  if (digits === '') return '零';
  const len = digits.length;
  let result = '';
  let zeroPending = false;
  for (let i = 0; i < len; i += 1) {
    const pos = len - 1 - i; // position from the right, 0-based
    const d = Number(digits[i]);
    const inGroup = pos % 4;
    if (d !== 0) {
      if (zeroPending && result !== '') result += '零';
      zeroPending = false;
      const unit = inGroup === 0 ? (CN_GROUP_UNITS[pos / 4] ?? '') : CN_SMALL_UNITS[inGroup];
      result += CN_DIGITS[d] + unit;
    } else if (inGroup === 0 && pos > 0) {
      // A 万/亿 group unit is spoken when a higher digit inside its own
      // 4-digit group is non-zero (壹佰万, 壹拾亿), even if this digit is 0;
      // a fully-zero group speaks no unit (壹亿零壹, not 壹亿万零壹).
      const higherInGroup = digits.slice(Math.max(0, len - 1 - (pos + 3)), i);
      if (/[1-9]/.test(higherInGroup)) {
        result += CN_GROUP_UNITS[pos / 4] ?? '';
        zeroPending = false;
      } else {
        zeroPending = true;
      }
    } else {
      zeroPending = true;
    }
  }
  return result === '' ? '零' : result;
}

/**
 * Chinese financial (uppercase) rendering of a money amount, e.g.
 * amountInWords('166848.00') === '壹拾陆万陆仟捌佰肆拾捌元整'.
 * Input is a non-negative decimal string with at most 2 dp.
 */
export function amountInWords(amount: string): string {
  const trimmed = amount.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new Error(`invalid money amount: ${amount}`);
  }
  const [intPart, fracRaw = ''] = trimmed.split('.');
  const frac = (fracRaw + '00').slice(0, 2);
  const jiao = Number(frac[0]);
  const fen = Number(frac[1]);
  let words = `${integerToWords(intPart)}元`;
  if (jiao === 0 && fen === 0) return `${words}整`;
  if (jiao > 0) words += `${CN_DIGITS[jiao]}角`;
  if (fen > 0) {
    if (jiao === 0) words += '零';
    words += `${CN_DIGITS[fen]}分`;
  }
  return words;
}
