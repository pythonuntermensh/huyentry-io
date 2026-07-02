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
          DEFAULT: '#101113',
          dark: '#090A0C',
          light: '#15181D',
        },
        surface: {
          DEFAULT: '#191B1F',
          hover: '#24272D',
          active: '#303640',
        },
        primary: {
          DEFAULT: '#4F8CFF',
          hover: '#6EA1FF',
          light: '#9BC0FF',
        },
        accent: {
          DEFAULT: '#2DD4BF',
          muted: '#155E63',
        },
        success: '#2FBF71',
        warning: '#F5A524',
        error: '#FF5C7A',
        text: {
          DEFAULT: '#F4F7FB',
          muted: '#A6B0C2',
          dim: '#677386',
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
