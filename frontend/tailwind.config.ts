import type { Config } from "tailwindcss";

/**
 * Tailwind CSS v3 configuration — Synergy AI Student Interface
 *
 * Key additions over a base config:
 *  1. `tailwindcss-rtl`  — generates logical-property utilities that
 *     mirror automatically under dir="rtl":
 *       ps-4  = padding-inline-start: 1rem  (left in LTR, right in RTL)
 *       pe-4  = padding-inline-end:   1rem
 *       ms-*  = margin-inline-start
 *       me-*  = margin-inline-end
 *     This means a single class handles both layouts with zero duplicated CSS.
 *
 *  2. Custom `font-family` tokens for Arabic (`font-arabic`) and Latin
 *     (`font-latin`) so the correct typeface renders per locale.
 *
 *  3. Extended `colors` with the Synergy AI brand palette.
 */
const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],

  theme: {
    extend: {
      // Brand palette
      colors: {
        synergy: {
          50:  "#f0f4ff",
          100: "#e0eaff",
          500: "#3b82d4",
          600: "#2563b8",
          700: "#1d4e9f",
          900: "#0f2d6b",
        },
        sentinel: {
          low:      "#fef9c3", // yellow-100
          medium:   "#fed7aa", // orange-200
          high:     "#fecaca", // red-200
          critical: "#ef4444", // red-500
        },
      },

      // Typography — Arabic uses Noto Sans Arabic; Latin uses Inter
      fontFamily: {
        latin:   ["var(--font-inter)", "system-ui", "sans-serif"],
        arabic:  ["var(--font-noto-arabic)", "Tahoma", "sans-serif"],
        mono:    ["var(--font-fira-code)", "Fira Code", "monospace"],
      },

      // Animation for the paste-alert banner
      keyframes: {
        "slide-in-top": {
          "0%":   { transform: "translateY(-100%)", opacity: "0" },
          "100%": { transform: "translateY(0)",     opacity: "1" },
        },
        "fade-out": {
          "0%":   { opacity: "1" },
          "100%": { opacity: "0" },
        },
      },
      animation: {
        "slide-in-top": "slide-in-top 0.25s ease-out forwards",
        "fade-out":     "fade-out 0.4s ease-in 2.6s forwards",
      },
    },
  },

  plugins: [
    // RTL logical-property utilities (ps-*, pe-*, ms-*, me-*, etc.)
    require("tailwindcss-rtl"),
  ],
};

export default config;
