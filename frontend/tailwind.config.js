/** @type {import('tailwindcss').Config} */
import colors from 'tailwindcss/colors';

// Light theme: tinted steps (200–400) are darkened so `text-emerald-300`-style status text
// and agent colours stay readable on white, while `/10` tints stay soft.
const readable = (c) => ({ ...c, 200: c[700], 300: c[700], 400: c[600] });
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Geist', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Light surfaces (ink = page/card backgrounds)
        ink: {
          950: '#f4f7fb',
          900: '#ffffff',
          850: '#ffffff',
          800: '#f1f5f9',
          700: '#e2e8f0',
        },
        // Neutral scale inverted for the light theme: low steps are dark text, high steps light fills.
        zinc: {
          50: '#0b1220',
          100: '#0f172a',
          200: '#1e293b',
          300: '#334155',
          400: '#475569',
          500: '#64748b',
          600: '#7b8698',
          700: '#cbd5e1',
          800: '#e2e8f0',
          900: '#f1f5f9',
          950: '#f8fafc',
        },
        emerald: readable(colors.emerald),
        rose: readable(colors.rose),
        amber: readable(colors.amber),
        cyan: readable(colors.cyan),
        sky: readable(colors.sky),
        teal: readable(colors.teal),
        indigo: readable(colors.indigo),
        blue: readable(colors.blue),
        lime: readable(colors.lime),
        red: readable(colors.red),
        orange: readable(colors.orange),
        // Brand + agent identity colours (no purple): primary is sky blue.
        accent: {
          violet: '#0284c7',
          indigo: '#2563eb',
          emerald: '#059669',
          cyan: '#0891b2',
          amber: '#d97706',
          rose: '#e11d48',
          fuchsia: '#0d9488',
          pink: '#14b8a6',
        },
      },
      transitionTimingFunction: {
        fluid: 'cubic-bezier(0.32, 0.72, 0, 1)',
        spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
      },
      borderRadius: {
        '4xl': '2rem',
      },
      keyframes: {
        'orb-drift': {
          '0%, 100%': { transform: 'translate3d(0,0,0) scale(1)' },
          '50%': { transform: 'translate3d(4%, -6%, 0) scale(1.08)' },
        },
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        gradientPan: {
          '0%': { backgroundPosition: '0% 50%' },
          '100%': { backgroundPosition: '100% 50%' },
        },
        pulseDot: {
          '0%, 100%': { opacity: 0.35, transform: 'scale(0.85)' },
          '50%': { opacity: 1, transform: 'scale(1)' },
        },
      },
      backgroundImage: {
        'aurora': 'linear-gradient(135deg, #0ea5e9 0%, #06b6d4 50%, #14b8a6 100%)',
        'aurora-soft': 'linear-gradient(135deg, rgba(14,165,233,0.12), rgba(6,182,212,0.08) 50%, rgba(20,184,166,0.12))',
      },
      animation: {
        'gradient-pan': 'gradientPan 8s cubic-bezier(0.32,0.72,0,1) infinite alternate',
        'orb-drift': 'orb-drift 18s cubic-bezier(0.32,0.72,0,1) infinite',
        shimmer: 'shimmer 1.8s cubic-bezier(0.32,0.72,0,1) infinite',
        'pulse-dot': 'pulseDot 1.4s cubic-bezier(0.32,0.72,0,1) infinite',
      },
    },
  },
  plugins: [],
};
