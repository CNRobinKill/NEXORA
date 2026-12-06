/**
 * NEXORA logo: squircle gradient icon (public/nexora-logo.svg) + wordmark.
 * The wordmark color follows the active theme via the --nx-text variable.
 */
export function Logo({
  size = 32,
  wordmarkSize = 18,
  showWordmark = true,
}: {
  size?: number;
  wordmarkSize?: number;
  showWordmark?: boolean;
}) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
      <img
        src="/nexora-logo.svg"
        alt="NEXORA"
        width={size}
        height={size}
        style={{ display: 'block', borderRadius: size * 0.24 }}
      />
      {showWordmark && (
        <span
          style={{
            color: 'var(--nx-text)',
            fontSize: wordmarkSize,
            fontWeight: 700,
            letterSpacing: 1.5,
            lineHeight: 1,
          }}
        >
          NEXORA
        </span>
      )}
    </span>
  );
}
