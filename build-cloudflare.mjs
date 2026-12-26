import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateStylesheet } from './validate-styles.mjs';

// Resolve paths relative to this script, regardless of the terminal's directory.
const root = dirname(fileURLToPath(import.meta.url));
const source = join(root, 'si-studio', 'dist');
const output = join(root, 'cloudflare-upload');

async function collect(directory, prefix = '') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
    const relative = join(prefix, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Не поддерживается ссылка: ${relative}`);
    if (entry.isDirectory()) files.push(...await collect(join(directory, entry.name), relative));
    else if (entry.isFile()) files.push(relative);
  }
  return files;
}

try {
  const files = await collect(source);
  for (const required of ['about/index.html', 'migration/index.html', 'migration/probe/index.html', 'about.css', 'about.js', 'robots.txt', 'sitemap.xml', 'assets/favicon-96.png', '404.html', '_headers']) {
    if (!files.includes(join(...required.split('/')))) {
      throw new Error(`В исходниках отсутствует публичная страница или файл индексации: ${required}`);
    }
  }
  for (const required of ['index.html', 'app.js', 'winter.js', 'winter.css', 'seasonal.js', 'seasonal.css', 'analytics.js', 'number-control.js', 'model.js', 'point.js', 'pricing.js', 'panel-motion.js', 'answer-list-motion.js', 'media-library.js', 'media-warning.js', 'library-loading.js', 'library-motion.js', 'storage.js', 'migration-model.js', 'legacy-move.js', 'migration-probe.js', 'migration.js', 'migration.css', 'siq.js', 'import-report.js', 'import-review.js', 'import-motion.js', 'style.css', 'welcome.js', 'welcome.css', 'setup.js', 'setup-ui.js', 'setup-motion.js', 'setup-entry-motion.js', 'setup.css', 'editor.css', 'round-drag.js', 'step-drag.js', 'preview-timer.js', 'preview-demo.js', 'preview-view.js', 'reveal-motion.js', 'scenario.js', 'merge.js', 'merge-model.js', 'merge.css', 'vendor/fflate.js', 'vendor/fflate.LICENSE']) {
    if (!files.includes(join(...required.split('/')))) {
      throw new Error(`В исходниках отсутствует ${required}`);
    }
  }
  const html = await readFile(join(source, 'index.html'), 'utf8');
  for (const file of files.filter(file => file.endsWith('.css'))) {
    validateStylesheet(await readFile(join(source, file), 'utf8'), file);
  }
  if (!html.includes('src="./app.js"') || !html.includes('href="./style.css"') || !html.includes('href="./welcome.css"') || !html.includes('href="./editor.css"')) {
    throw new Error('Проверьте подключения app.js, style.css, welcome.css и editor.css в index.html');
  }

  // Keep the HTML entry points in sync with cached styles and scripts on Preview.
  let entry = html;
  for (const match of html.matchAll(/(?:href|src)="\.\/([\w-]+\.(?:css|js))"/g)) {
    const resource = match[1];
    const revision = createHash('sha256').update(await readFile(join(source, resource))).digest('hex').slice(0, 12);
    entry = entry.replace(`"./${resource}"`, `"./${resource}?v=${revision}"`);
  }

  // Only this generated folder is replaced; the application source is retained.
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  for (const file of files) {
    await mkdir(dirname(join(output, file)), { recursive: true });
    if (file === 'index.html') await writeFile(join(output, file), entry);
    else await copyFile(join(source, file), join(output, file));
  }

  console.log(`Готово: ${output}`);
  console.log(`Скопировано файлов: ${files.length}. index.html находится в корне папки.`);
  console.log('Загрузите папку cloudflare-upload через Cloudflare Direct Upload.');
} catch (error) {
  console.error(`Не удалось собрать сайт: ${error.message}`);
  process.exitCode = 1;
}
