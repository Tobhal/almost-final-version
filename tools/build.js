// Bundles index.html and every script it references into one file: dist/final-version.html
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (m, src) => {
  const p = path.join(root, src);
  if (!fs.existsSync(p)) { console.warn('skipping missing', src); return ''; }
  return '<script>/* ' + src + ' */\n' + fs.readFileSync(p, 'utf8').replace(/<\/script>/g, '<\\/script>') + '\n</script>';
});
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'final-version.html'), html);
console.log('wrote dist/final-version.html', html.length, 'bytes');
