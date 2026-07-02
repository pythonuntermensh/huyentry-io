/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './components/**/*.{vue,js,ts}',
    './layouts/**/*.vue',
    './pages/**/*.vue',
    './app.vue',
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          DEFAULT: '#1A112A',
          dark: '#120920',
          light: '#2D1F42',
        },
        surface: {
          DEFAULT: '#2D1F42',
          hover: '#3A2955',
          active: '#4A3568',
        },
        primary: {
          DEFAULT: '#6C5FC7',
          hover: '#7D6FD8',
          light: '#8B7DE0',
        },
        success: '#44B78B',
        warning: '#E8B347',
        error: '#E35B5B',
        text: {
          DEFAULT: '#E5DDEF',
          muted: '#8B7EA8',
          dim: '#5A4E72',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      animation: {
        'float': 'float 6s ease-in-out infinite',
        'pulse-soft': 'pulse-soft 2s ease-in-out infinite',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
      },
    },
  },
  plugins: [],
};
