import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#12241c",
        moss: "#1f6a45",
        leaf: "#2f9e62",
        cream: "#f4efe4",
        paper: "#fffaf1",
        clay: "#c46b3a",
      },
      fontFamily: {
        sans: ["Georgia", "Cambria", "Times New Roman", "serif"],
        display: ["Georgia", "Cambria", "serif"],
      },
    },
  },
  plugins: [],
};

export default config;
