'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../..');
const frontend = path.join(root, 'apps/tpt/frontend');
const bridge = fs.readFileSync(path.join(frontend, 'timsys-bridge.js'), 'utf8');
for (const [template, filename] of [['Index', 'index.html'], ['StudioIndex', 'studio.html']]) {
  let html = fs.readFileSync(path.join(frontend, template + '.template.html'), 'utf8');
  html = html.replace(/<!-- source:([\w.-]+\.(?:js|css|gs)) -->/g, (_, asset) => {
    const source = asset === 'timetable-classes.gs' ? path.join(root, 'platform/services/school-planning/legacy', asset) : path.join(frontend, asset);
    return fs.readFileSync(source, 'utf8');
  });
  if (html.includes('<!-- source:')) throw Error('Unresolved TPT frontend source');
  html = html.replace(/https:\/\/script\.google\.com\/[^'"\s<]+/g, '/app/tpt');
  html = html.replaceAll('The Periodic Table', 'TPT');
  if (template === 'Index') {
    if (/solveWithMiniSatWorker|getStagingTimetableSolverAssets|new Worker\(/.test(html)) throw Error('Solvers belong in shared TimSyS services, not the app.');
  }
  html = html.replaceAll('Google Apps Script', 'TimSyS').replaceAll('Google Drive', 'TimSyS storage')
    .replaceAll('User saved and email invitation sent.', 'User saved and invitation queued for TimSyS delivery.')
    .replaceAll("+' sent.'", "+' queued for TimSyS delivery.'")
    .replaceAll('Use the deployed /exec link while signed in to your school Google account.', 'Open TPT through the TimSyS launcher using your authorized school account.');
  html = html.replace('</head>', '<script>' + bridge + '</script></head>');
  html = html.replace('</body>', '<style>' + fs.readFileSync(path.join(frontend, 'timsys-theme.css'), 'utf8') + '</style></body>');
  for (const destination of ['apps/tpt/dist/frontend', 'apps/launcher/public/tpt']) {
    const directory = path.join(root, destination);
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(path.join(directory, filename), html);
  }
}
console.log('TPT frontend built with TimSyS transport and server-owned solvers.');
