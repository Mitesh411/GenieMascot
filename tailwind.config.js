/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './mascot.html',
    './dashboard.html',
    './src/renderer/**/*.{js,ts,jsx,tsx}',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        genie: {
          cyan: '#22d3ee',
          blue: '#3b82f6',
          indigo: '#6366f1',
          purple: '#a855f7',
          gold: '#fbbf24',
          deep: '#0b1021',
          surface: '#11182d',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI Variable"', '"Segoe UI"', 'Inter', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        genie: '0 20px 50px rgba(8, 15, 40, 0.55), 0 0 32px rgba(34, 211, 238, 0.16)',
        glow: '0 0 24px rgba(56, 189, 248, 0.45)',
      },
    },
  },
  plugins: [],
};
