// postcss.config.js
module.exports = { 
  contents: { 

  }, 
  plugins: [
    // Add your PostCSS plugins here
    require("cssnano"),

    require('autoprefixer'), // Example plugin: automatically adds vendor prefixes
    require('postcss-import') // Example plugin: handles CSS @import rules
  ],
};
const purgecss = require('@fullhuman/postcss-purgecss');

module.exports = {
  plugins: [
    // ... other plugins (like tailwindcss, autoprefixer, etc.)
    purgecss({
      content: [
        './pages/**/*.html',
      ],
    }),
    require("cssnano"),
    require('autoprefixer'), // Example plugin: automatically adds vendor prefixes
    require('postcss-import') // Example plugin: handles CSS @import rules
  ],
};
