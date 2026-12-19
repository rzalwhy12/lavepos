import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-plus-jakarta-sans)", "Inter", "system-ui", "sans-serif"],
      },
      colors: {
        canvas: "#F4F6FA",
        navy: {
          50: "#F0F4FA",
          100: "#DDE5F2",
          200: "#BCCCE5",
          300: "#8FA7D1",
          400: "#5B7CB3",
          500: "#335691",
          600: "#1E3A6D",
          700: "#162C54",
          800: "#102242",
          900: "#0B1730",
          950: "#071021",
        },
        accent: {
          50: "#FFF7ED",
          100: "#FFEDD5",
          200: "#FED7AA",
          300: "#FDBA74",
          400: "#FB923C",
          500: "#F97316",
          600: "#EA580C",
          700: "#C2410C",
          800: "#9A3412",
          900: "#7C2D12",
        },
        // Alias agar utility lama tetap selaras dengan tema Navy + Orange
        brand: {
          50: "#FFF7ED",
          100: "#FFEDD5",
          200: "#FED7AA",
          300: "#FDBA74",
          400: "#FB923C",
          500: "#F97316",
          600: "#EA580C",
          700: "#C2410C",
          800: "#9A3412",
          900: "#7C2D12",
        },
        tealaccent: {
          50: "#F0F4FA",
          100: "#DDE5F2",
          500: "#335691",
          600: "#1E3A6D",
          700: "#162C54",
        },
      },
      boxShadow: {
        soft: "0 2px 14px -2px rgba(11, 23, 48, 0.05), 0 1px 4px -1px rgba(11, 23, 48, 0.03)",
        card: "0 8px 28px -6px rgba(11, 23, 48, 0.08), 0 2px 6px -2px rgba(11, 23, 48, 0.03)",
        float: "0 16px 38px -8px rgba(11, 23, 48, 0.22), 0 4px 12px -2px rgba(11, 23, 48, 0.08)",
        orange: "0 8px 20px -6px rgba(249, 115, 22, 0.45)",
      },
    },
  },
  plugins: [],
};

export default config;
