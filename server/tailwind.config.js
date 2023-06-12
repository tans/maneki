/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./views/*.html", "./views/**/*.html"],
  theme: {
    extend: {},
  },
  daisyui: {
    themes: ["light", "dark", "lemonade"],
  },
  plugins: [require('daisyui')],
}
