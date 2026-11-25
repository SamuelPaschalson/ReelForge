/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        // ReelForge brand system (from the logo): deep indigo, lavender "R",
        // magenta -> orange play triangle. Token names are kept stable so every
        // screen re-themes from here.
        cream: { DEFAULT: "#F6F5FB", 50: "#FBFAFE", 100: "#EFEDF8", 200: "#E2DEF0" },   // app canvas (cool, airy)
        paper: "#FFFFFF",
        ink: { DEFAULT: "#0F0B1E", 700: "#2A2540", 600: "#474261", 500: "#625D7C", 400: "#8C88A3" }, // text
        line: "#E4E0EF",
        // Primary action: brand violet.
        clay: { DEFAULT: "#6C47FF", 600: "#5A34F0", 500: "#8466FF", 300: "#B7A6FF", 100: "#EEEAFF" },
        // Success / "published".
        pine: { DEFAULT: "#0C8A5F", 600: "#06704C", 500: "#12A773", 100: "#DCF5EA" },
        // Brand accents from the play triangle.
        honey: "#FFA41B",
        magenta: { DEFAULT: "#FF2D7A", 100: "#FFE3EE" },
        lavender: "#C9C2FF",
        // Dark surfaces: deep brand indigo.
        night: { DEFAULT: "#0B0720", 900: "#070415", 800: "#100A2C", 700: "#18103D", 600: "#22184F", 500: "#3B2E7A" },
        sage: "#EAF0E6",
      },
      fontFamily: {
        // Sora (geometric display, echoes the wordmark) + Plus Jakarta Sans (UI/body).
        display: ['"Sora"', '"Plus Jakarta Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        hero: ['"Sora"', '"Plus Jakarta Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ['"Plus Jakarta Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(15,11,30,0.04), 0 12px 28px -14px rgba(36,20,90,0.16)",
        lift: "0 30px 70px -30px rgba(36,20,90,0.35)",
        clay: "0 14px 32px -12px rgba(108,71,255,0.55)",
        ring: "inset 0 0 0 1px rgba(15,11,30,0.06)",
      },
      borderRadius: { xl2: "1.25rem", xl3: "1.75rem" },
      keyframes: {
        "fade-up": { "0%": { opacity: "0", transform: "translateY(14px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        float: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-8px)" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
        "pop-in": { "0%": { opacity: "0", transform: "scale(0.9)" }, "60%": { opacity: "1", transform: "scale(1.03)" }, "100%": { transform: "scale(1)" } },
        "slide-in": { "0%": { opacity: "0", transform: "translateX(-10px)" }, "100%": { opacity: "1", transform: "translateX(0)" } },
        stripes: { "0%": { backgroundPosition: "0 0" }, "100%": { backgroundPosition: "28px 0" } },
        "ping-soft": { "0%": { transform: "scale(1)", opacity: "0.35" }, "70%, 100%": { transform: "scale(1.7)", opacity: "0" } },
        marquee: { "0%": { transform: "translateX(0)" }, "100%": { transform: "translateX(-50%)" } },
        "track-pan": { "0%,18%": { left: "8%" }, "32%,58%": { left: "58%" }, "72%,100%": { left: "8%" } },
        "face-move": { "0%,12%": { left: "18%" }, "28%,52%": { left: "70%" }, "66%,100%": { left: "18%" } },
        "crop-follow": { "0%,17%": { left: "20%" }, "36%,57%": { left: "68%" }, "74%,100%": { left: "20%" } },
        glow: { "0%,100%": { opacity: "0.55", transform: "scale(1)" }, "50%": { opacity: "0.9", transform: "scale(1.08)" } },
        scan: { "0%": { left: "0%" }, "100%": { left: "100%" } },
        "bar-grow": { "0%": { transform: "scaleX(0)" }, "100%": { transform: "scaleX(1)" } },
        "rise": { "0%": { opacity: "0", transform: "translateY(10px) scale(0.96)" }, "100%": { opacity: "1", transform: "translateY(0) scale(1)" } },
      },
      animation: {
        "fade-up": "fade-up 0.6s cubic-bezier(0.22,1,0.36,1) both",
        float: "float 6s ease-in-out infinite",
        shimmer: "shimmer 1.6s infinite",
        "pop-in": "pop-in 0.5s cubic-bezier(0.22,1,0.36,1) both",
        "slide-in": "slide-in 0.35s ease-out both",
        stripes: "stripes 0.9s linear infinite",
        "ping-soft": "ping-soft 3.2s cubic-bezier(0,0,0.2,1) infinite",
        marquee: "marquee 28s linear infinite",
        "track-pan": "track-pan 9s cubic-bezier(0.65,0,0.35,1) infinite",
        "face-move": "face-move 7s cubic-bezier(0.65,0,0.35,1) infinite",
        "crop-follow": "crop-follow 7s cubic-bezier(0.65,0,0.35,1) infinite",
        glow: "glow 6s ease-in-out infinite",
        scan: "scan 9s linear infinite",
        "bar-grow": "bar-grow 1.1s cubic-bezier(0.22,1,0.36,1) both",
        rise: "rise 0.5s cubic-bezier(0.22,1,0.36,1) both",
      },
    },
  },
  plugins: [],
};
