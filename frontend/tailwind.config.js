/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--surface-canvas)",
        surface: "var(--surface-card)",
        subtle: "var(--surface-subtle)",
        hairline: "var(--border-hairline)",
        forest: {
          abyss: "var(--color-forest-abyss)",
          surface: "var(--color-canopy-surface)",
          deep: "var(--color-canopy-deep)",
          border: "var(--color-canopy-border)",
          soft: "var(--color-canopy-soft)",
        },
        espresso: {
          DEFAULT: "var(--color-espresso-roast)",
          deep: "var(--color-espresso-deep)",
          border: "var(--color-espresso-border)",
          cream: "var(--color-coffee-cream)",
        },
        burnt: {
          DEFAULT: "var(--color-burnt-orange)",
          hover: "var(--color-burnt-orange-hover)",
          glow: "var(--color-burnt-glow)",
          soft: "var(--color-burnt-soft)",
          border: "var(--color-burnt-border)",
        },
        ink: {
          primary: "var(--ink-primary)",
          secondary: "var(--ink-secondary)",
          muted: "var(--ink-muted)",
        },
      },
      fontFamily: {
        display: ['"Space Grotesk"', '"Segoe UI"', "system-ui", "sans-serif"],
        sans: ['"IBM Plex Sans"', '"Segoe UI"', "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
