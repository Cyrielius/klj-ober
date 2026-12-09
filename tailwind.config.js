/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    borderRadius: { none: '0px', sm: '0px', DEFAULT: '0px', md: '0px', lg: '0px', xl: '0px', '2xl': '0px', full: '0px' },
    boxShadow: { none: 'none', sm: 'none', DEFAULT: 'none', md: 'none', lg: 'none', xl: 'none' },
    extend: {
      colors: {
        paper: 'rgb(var(--paper-rgb) / <alpha-value>)',
        ink: 'rgb(var(--ink-rgb) / <alpha-value>)',
        seeker: 'rgb(var(--seeker-rgb) / <alpha-value>)',
        hider: 'rgb(var(--hider-rgb) / <alpha-value>)',
        flag: 'rgb(var(--flag-rgb) / <alpha-value>)',
        signal: 'rgb(var(--signal-rgb) / <alpha-value>)',
        mute: 'rgb(var(--mute-rgb) / <alpha-value>)',
        wash: 'rgb(var(--wash-rgb) / <alpha-value>)',
        'seeker-dark': 'rgb(var(--seeker-dark-rgb) / <alpha-value>)',
        'hider-dark': 'rgb(var(--hider-dark-rgb) / <alpha-value>)',
        'flag-dark': 'rgb(var(--flag-dark-rgb) / <alpha-value>)',
        'danger-dark': 'rgb(var(--danger-dark-rgb) / <alpha-value>)',
        'violet-dark': 'rgb(var(--violet-dark-rgb) / <alpha-value>)',
        emerald: {
          50: '#eef3ef', 100: '#dde8e0', 200: '#c6d9cc', 300: '#a9c4b2',
          400: '#8aad96', 500: '#6d927a', 600: '#577a62', 700: '#476451',
          800: '#3a5143', 900: '#314337'
        },
        sky: {
          50: '#eef2f6', 100: '#dfe8f0', 200: '#c7d7e5', 300: '#a9c0d5',
          400: '#8ba8c2', 500: '#6f8dab', 600: '#597794', 700: '#4a647c',
          800: '#3e5366', 900: '#354554'
        },
        amber: {
          50: '#f7f1e4', 100: '#f1e6cd', 200: '#e8d5aa', 300: '#dfc386',
          400: '#d9b26a', 500: '#c99a4a', 600: '#b58435', 700: '#926a2a',
          800: '#755523', 900: '#5f461f'
        },
        red: {
          50: '#f8eeec', 100: '#f1ddda', 200: '#e5c3bf', 300: '#d9a9a4',
          400: '#cc918b', 500: '#bd7871', 600: '#a9615a', 700: '#8c4e48',
          800: '#74423d', 900: '#603936'
        },
        violet: {
          50: '#f2eff6', 100: '#e8e3f0', 200: '#d6cde4', 300: '#c0b3d5',
          400: '#aa9bc6', 500: '#9483b5', 600: '#7d6c9f', 700: '#685985',
          800: '#574b6e', 900: '#4a405c'
        },
        yellow: {
          50: '#faf4e3', 100: '#f4e9c8', 200: '#ecd9a2', 300: '#e3c785',
          400: '#d8b45a', 500: '#c99f3f', 600: '#b08632', 700: '#8f6c2a',
          800: '#735723', 900: '#5f481f'
        }
      },
      fontFamily: { sans: ['Archivo', 'Helvetica Neue', 'Arial', 'sans-serif'] }
    }
  },
  plugins: []
};
