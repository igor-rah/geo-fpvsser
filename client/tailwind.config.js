/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        c4: {
          bg: '#090b0c',
          panel: '#101417',
          surface: '#161b1f',
          border: '#242c33',
          'border-active': '#394652',
          text: '#dce3e8',
          secondary: '#7f8d99',
          muted: '#4e5b66',
          amber: '#d49a2a',
          olive: '#4ca674',
          red: '#c93b3b',
        },
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
        display: ['"Barlow Condensed"', '"IBM Plex Sans"', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
