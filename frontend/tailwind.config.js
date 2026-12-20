/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        forest: {
          abyss: "var(--color-forest-abyss)",
          surface: "var(--color-canopy-surface)",
          deep: "var(--color-canopy-deep)",
          border: "var(--color-canopy-border)",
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
        },
        mist: "var(--color-parchment-mist)",
        lichen: "var(--color-lichen-muted)",
      },
      fontFamily: {
        display: ['"Space Grotesk"', '"Segoe UI"', "system-ui", "sans-serif"],
        sans: ['"IBM Plex Sans"', '"Segoe UI"', "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
