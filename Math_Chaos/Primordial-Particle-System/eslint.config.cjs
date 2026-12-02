// ESLint flat config for this folder: npx eslint .
// The page scripts are classic browser scripts that share globals; only the ones they really use are listed.
const browser = {
  window: 'readonly', document: 'readonly', console: 'readonly', self: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  URL: 'readonly',
};
const node = { require: 'readonly', module: 'writable', __dirname: 'readonly', process: 'readonly' };

module.exports = [
  {
    files: ['pps-core.js'],
    languageOptions: { sourceType: 'script', globals: { self: 'readonly', module: 'writable' } },
    rules: { 'no-undef': 'error', 'no-unused-vars': 'error' },
  },
  {
    files: ['PPS.js', 'PPSv5.js'],
    languageOptions: { sourceType: 'script', globals: { ...browser, PPSCore: 'readonly' } },
    // Functions are called from inline HTML event handlers, so unused top-level names are expected.
    rules: { 'no-undef': 'error', 'no-unused-vars': ['error', { vars: 'local', args: 'none' }] },
  },
  {
    files: ['test/**/*.js'],
    languageOptions: { sourceType: 'commonjs', globals: { ...node, ...browser } },
    rules: { 'no-undef': 'error', 'no-unused-vars': 'error' },
  },
  {
    // The page.evaluate() callbacks run inside the pages and use the pages' globals.
    files: ['test/browser.test.js'],
    rules: { 'no-undef': 'off' },
  },
];
