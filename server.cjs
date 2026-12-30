// Only the four assets below are served, on the IPv4 loopback interface.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const assets = new Map();
for (const [name, type] of Object.entries({
  'index.html': 'text/html',
  'style.css': 'text/css',
  'audio.js': 'text/javascript',
  'sphere.js': 'text/javascript'
})) {
  assets.set('/' + name, {type, path: path.join(__dirname, name)});
}

const server = http.createServer((req, res) => {
  if (!['localhost:' + port, '127.0.0.1:' + port].includes(req.headers.host)) {
    return res.writeHead(403).end();
  }
  const file = assets.get(req.url === '/' ? '/index.html' : req.url);
  if (!file || !['GET', 'HEAD'].includes(req.method)) return res.writeHead(404).end();
  fs.readFile(file.path, (error, data) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': file.type + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'"
    });
    res.end(data);
  });
});

let port = 8765;
function listen() { server.listen(port, '127.0.0.1'); }
server.on('error', err => {
  if (['EADDRINUSE', 'EACCES'].includes(err.code) && port < 8785) {
    port++;
    listen();
  } else {
    console.error('Cannot start local server:', err.message);
    process.exitCode = 1;
  }
});
server.on('listening', () => {
  const url = 'http://localhost:' + port + '/';
  console.log('Jarvis  |  ' + url + '\nKeep this window open. Press Ctrl+C to stop.');
  if (process.argv.includes('--no-open')) return;
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  const browser = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']
    .flatMap(name => roots.map(root => path.join(root, name))).find(p => fs.existsSync(p));
  const child = spawn(browser || 'explorer.exe', browser ? ['--new-window', url] : [url],
    {detached: true, stdio: 'ignore'});
  child.on('error', () => console.log('Open in Chrome or Edge: ' + url));
  child.unref();
});
listen();
