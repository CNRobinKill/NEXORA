import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { ConfigProvider, Segmented, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import dayjs from 'dayjs';
import 'dayjs/locale/zh-cn';

dayjs.locale('zh-cn');

export type ThemeMode = 'light' | 'dark';

const STORAGE_KEY = 'nexora-theme';

function initialMode(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // storage unavailable (private mode etc.) — fall through to system
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

interface ThemeContextValue {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue>({ mode: 'light', setMode: () => {} });

export function useThemeMode(): ThemeContextValue {
  return useContext(ThemeContext);
}

const FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "PingFang SC", "Helvetica Neue", "Microsoft YaHei", sans-serif';

/**
 * ThemeProvider: owns the light/dark mode (persisted in
 * localStorage('nexora-theme'), first visit follows the OS), mirrors it to
 * <html data-theme> for theme.css variables, and feeds antd's
 * ConfigProvider with the matching algorithm + iOS design tokens.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(initialMode);

  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // ignore — theme still applies for this session
    }
  }, [mode]);

  const value = useMemo<ThemeContextValue>(
    () => ({ mode, setMode: (m: ThemeMode) => setModeState(m) }),
    [mode],
  );

  const dark = mode === 'dark';
  return (
    <ThemeContext.Provider value={value}>
      <ConfigProvider
        locale={zhCN}
        theme={{
          algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
          token: {
            colorPrimary: '#007AFF',
            borderRadius: 12,
            borderRadiusLG: 16,
            fontFamily: FONT_FAMILY,
            controlHeight: 36,
            colorBgLayout: dark ? '#000000' : '#F2F2F7',
            colorBgContainer: dark ? '#1C1C1E' : '#FFFFFF',
            colorBgElevated: dark ? '#2C2C2E' : '#FFFFFF',
            colorBorder: dark ? '#38383A' : '#D1D1D6',
            colorBorderSecondary: dark ? '#2C2C2E' : '#E5E5EA',
          },
          components: {
            Card: { borderRadiusLG: 16 },
            Layout: { headerBg: 'transparent', headerHeight: 56, headerPadding: '0 20px' },
          },
        }}
      >
        {children}
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}

/** Light/dark switch used in the top bar and on the login/password pages. */
export function ThemeToggle() {
  const { mode, setMode } = useThemeMode();
  return (
    <Segmented<ThemeMode>
      size="small"
      value={mode}
      onChange={(v) => setMode(v)}
      options={[
        { label: '浅色', value: 'light' },
        { label: '深色', value: 'dark' },
      ]}
    />
  );
}
