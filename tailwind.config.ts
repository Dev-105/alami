import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-app)', 'Cairo', 'Tajawal', '"Segoe UI"', 'Tahoma', 'system-ui', 'sans-serif'],
      },
      colors: {
        // The shop's logo: its gold is the one accent (brand and notices)
        brand: { 50: '#fdf9ec', 100: '#faf1d3', 200: '#f5e2a8', 300: '#f0d27a', 400: '#e3bd52', 500: '#d4a537', 600: '#86640f', 700: '#6b4f0c', 800: '#523d0c', 900: '#3b2c0b' },
        amber: { 50: '#fdf9ec', 100: '#faf1d3', 200: '#f5e2a8', 300: '#f0d27a', 400: '#e3bd52', 500: '#d4a537', 600: '#86640f', 700: '#6b4f0c', 800: '#523d0c', 900: '#3b2c0b' },
        // …and its black and white, warmed a little so long reading stays comfortable
        zinc: { 50: '#faf9f6', 100: '#f2f0ea', 200: '#e6e2d9', 300: '#cfc9bc', 400: '#a59e90', 500: '#6c665a', 600: '#524d43', 700: '#3f3b34', 800: '#2b2924', 900: '#1c1b18', 950: '#121110' },
      },
    },
  },
  plugins: [],
};

export default config;
