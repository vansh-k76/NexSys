/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: '#0B0F17',
        surface: {
          DEFAULT: '#131B2A',
          hover: '#1B263B',
          active: '#22304A',
        },
        border: {
          DEFAULT: '#1E293B',
          muted: '#162032',
          accent: '#38BDF8',
        },
        primary: {
          DEFAULT: '#38BDF8',
          hover: '#0EA5E9',
        },
        success: '#10B981',
        warning: '#F59E0B',
        danger: '#EF4444',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
}

