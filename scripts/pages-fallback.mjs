import { copyFileSync } from 'node:fs';

// GitHub Pages serves 404.html for unknown deep links. A copy of index.html
// lets BrowserRouter handle routes such as /aim-web-demo/login after reload.
copyFileSync('dist/index.html', 'dist/404.html');
console.log('pages fallback written: dist/404.html');
