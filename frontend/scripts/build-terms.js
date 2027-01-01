/* Makes the website's terms pages from locales/legal.ts, so the app and the site never differ.
 * Usage: node scripts/build-terms.js [--check] */
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'locales/legal.ts'), 'utf8');
const module_ = { exports: {} };
new Function('exports', 'module', 'require', ts.transpileModule(source, { compilerOptions: { module: 'commonjs' } }).outputText)(module_.exports, module_, require);

const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inline = (t) =>
  escape(t)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/cashflo2026@gmail\.com/g, '<a class="mono" href="mailto:cashflo2026@gmail.com">cashflo2026@gmail.com</a>')
    .replace(/cashflo\.cash\/([a-z-]+)/g, '<a href="/$1">cashflo.cash/$1</a>');

const pages = {
  pl: { dir: 'regulamin', url: 'regulamin', other: '<a href="/terms" lang="en">English</a>', h1: 'Regulamin aplikacji Cashflo', home: 'Strona główna', privacy: ['/prywatnosc', 'Polityka prywatności'], remove: ['/usun-konto', 'Usuń konto'], text: 'Zasady korzystania z aplikacji Cashflo, subskrypcja Pro, zwroty i reklamacje.' },
  en: { dir: 'terms-en', url: 'terms', other: '<a href="/regulamin" lang="pl">Polski</a>', h1: 'Cashflo terms of service', home: 'Home', privacy: ['/privacy', 'Privacy policy'], remove: ['/delete-account', 'Delete account'], text: 'The rules for using the Cashflo app, the Pro subscription, refunds and complaints.' },
};

let stale = false;
for (const [lang, page] of Object.entries(pages)) {
  const doc = module_.exports.termsOfService(lang);
  let body = '';
  let list = false;
  for (const block of doc.blocks) {
    if ('li' in block !== list) body += list ? '    </ul>\n' : '    <ul>\n';
    list = 'li' in block;
    body += 'h' in block ? `\n    <h2>${inline(block.h)}</h2>\n` : list ? `      <li>${inline(block.li)}</li>\n` : `    <p>${inline(block.p ?? block.box)}</p>\n`;
  }
  const html = `<!doctype html>
<!-- Made by frontend/scripts/build-terms.js from frontend/locales/legal.ts. Don't edit by hand. -->
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${doc.title} – Cashflo</title>
<meta name="description" content="${page.text}">
<meta property="og:url" content="https://cashflo.cash/${page.url}">
<meta property="og:title" content="${page.h1}">
<meta name="theme-color" content="#0D6A54">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@600;800&family=Onest:wght@400;500;600&family=IBM+Plex+Mono:wght@500&display=swap">
<link rel="stylesheet" href="/legal.css">
</head>
<body>
<div class="page">
  <header class="top">
    <a class="brand" href="/" aria-label="Cashflo"><span class="dot" aria-hidden="true"></span>Cashflo</a>
    <a href="${page.privacy[0]}">${page.privacy[1]}</a>
  </header>

  <main>
    <span class="label">${doc.updated} · ${page.other}</span>
    <h1 style="margin-top:10px">${page.h1}</h1>
${body}${list ? '    </ul>\n' : ''}  </main>

  <footer class="foot">
    <span>Cashflo · Dawid Trzeciak</span>
    <span><a href="/">${page.home}</a> · <a href="${page.privacy[0]}">${page.privacy[1]}</a> · <a href="${page.remove[0]}">${page.remove[1]}</a></span>
  </footer>
</div>
</body>
</html>
`;
  const file = path.join(root, '../site/public', page.dir, 'index.html');
  if (process.argv.includes('--check')) {
    if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== html) stale = true;
  } else {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, html);
  }
}
if (stale) {
  console.error('The terms on the website differ from the app. Run: node scripts/build-terms.js');
  process.exit(1);
}
