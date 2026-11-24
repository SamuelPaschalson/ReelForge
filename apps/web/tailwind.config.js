/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        // Warm cream canvas — premium, crafted, approachable (not stark white, not dark).
        cream: { DEFAULT: "#F7F3EC", 50: "#FBF8F2", 100: "#F1EADD", 200: "#E9E0D0" },
        paper: "#FFFFFF",
        // Warm near-black ink.
        ink: { DEFAULT: "#1C1A17", 700: "#3B362E", 600: "#55504A", 500: "#6B6459", 400: "#938D82" },
        line: "#E7DECF",
        // Primary action — burnt clay: energy + appetite, drives upload / generate / subscribe.
        clay: { DEFAULT: "#CB5529", 600: "#B5481F", 500: "#D56B3E", 300: "#E6A078", 100: "#F6E6DB" },
        // Secondary — forest pine: trust, growth, "go".
        pine: { DEFAULT: "#1F4D3A", 600: "#163B2C", 500: "#2E6B50", 100: "#DCE8E0" },
        // Supporting warmth.
        honey: "#E2A13E",
        sage: "#EAF0E6",
      },
      fontFamily: {
        display: ['"Fraunces"', "Georgia", "ui-serif", "serif"],
        sans: ['"Inter"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 2px 4px rgba(28,26,23,0.04), 0 14px 30px -14px rgba(40,30,18,0.14)",
        lift: "0 30px 60px -32px rgba(70,45,20,0.30)",
        clay: "0 14px 32px -14px rgba(203,85,41,0.5)",
        ring: "inset 0 0 0 1px rgba(28,26,23,0.06)",
      },
      borderRadius: { xl2: "1.25rem", xl3: "1.75rem" },
      keyframes: {
        "fade-up": { "0%": { opacity: "0", transform: "translateY(14px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        float: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-8px)" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
      },
      animation: {
        "fade-up": "fade-up 0.6s cubic-bezier(0.22,1,0.36,1) both",
        float: "float 6s ease-in-out infinite",
        shimmer: "shimmer 1.6s infinite",
      },
    },
  },
  plugins: [],
};
