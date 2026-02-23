const purgecss = require('@fullhuman/postcss-purgecss');
const postcssImport = require('postcss-import');
const autoprefixer = require('autoprefixer');
const cssnano = require('cssnano');

module.exports = {
  plugins: [
    postcssImport(),
    autoprefixer(),
    purgecss({
      content: ['./pages/**/*.html'],
      defaultExtractor: (content) => content.match(/[A-Za-z0-9-_:/]+/g) || [],
    }),
    ...(process.env.NODE_ENV === 'production' ? [cssnano()] : []),
  ],
};
