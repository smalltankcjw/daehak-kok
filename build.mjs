import { mkdir, readFile, writeFile } from 'node:fs/promises';

const page = await readFile(new URL('index.html', import.meta.url), 'utf8');
const worker = await readFile(new URL('worker.mjs', import.meta.url), 'utf8');
const manifest = await readFile(new URL('.openai/hosting.json', import.meta.url), 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '{}';
});
const snapshot = JSON.parse(await readFile(new URL('adiga-snapshot.json', import.meta.url), 'utf8'));
const dist = new URL('dist/', import.meta.url);
await mkdir(new URL('server/', dist), {recursive:true});
await mkdir(new URL('.openai/', dist), {recursive:true});
await writeFile(new URL('server/index.js', dist), 'const page = ' + JSON.stringify(page) +
  ';\nconst snapshot = ' + JSON.stringify(snapshot) + ';\n' + worker);
await writeFile(new URL('.openai/hosting.json', dist), manifest);
