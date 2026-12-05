import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#FFFBEB',
          100: '#FEF3C7',
          200: '#FDE68A',
          300: '#FCD34D',
          400: '#FBBF24',
          500: '#D97706',
          600: '#B45309',
          700: '#92400E',
          800: '#78350F',
          900: '#111827',
          950: '#0B0F19',
        },
        copper: {
          300: '#FCD34D',
          400: '#FBBF24',
          500: '#F59E0B',
          600: '#B45309',
          700: '#92400E',
        },
        pole: {
          red: '#B91C1C',
          blue: '#1E3A8A',
        },
        ink: '#1F2937',
        muted: '#6B7280',
        surface: '#FFFFFF',
        canvas: '#F7F5F2',
        success: '#16A34A',
        warning: '#D97706',
        danger: '#DC2626',
      },
      fontFamily: {
        sans: [
          'Inter',
          'system-ui',
          '-apple-system',
          'BlinkMacSystemFont',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        display: ['ui-serif', 'Georgia', 'Cambria', '"Times New Roman"', 'serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(17, 24, 39, 0.06), 0 6px 16px -6px rgba(17, 24, 39, 0.14)',
      },
    },
  },
  plugins: [],
};

export default config;
