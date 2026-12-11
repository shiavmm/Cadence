/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "sans-serif"],
      },
      colors: {
        canvas: "#F8F8F7",
        sidebar: "#F3F3F1",
        surface: "#FFFFFF",
        ink: {
          DEFAULT: "#18181B",
          secondary: "#52525B",
          muted: "#71717A",
        },
        border: {
          DEFAULT: "#E6E6E3",
          strong: "#D4D4CF",
        },
        accent: {
          DEFAULT: "#2B5B84",
          hover: "#224A6C",
          soft: "#EDF3F8",
          border: "#C7DCEB",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(24, 24, 27, 0.04)",
        popover: "0 8px 24px -4px rgba(24, 24, 27, 0.08), 0 2px 6px -1px rgba(24, 24, 27, 0.04)",
      },
    },
  },
  plugins: [],
};
