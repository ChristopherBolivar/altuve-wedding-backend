import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

function httpsUrl(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid HTTPS URL.`);
  }
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error(`${name} must be a valid HTTPS URL.`);
  }
  return url;
}

const supabase = httpsUrl('WEDDING_SUPABASE_URL', process.env.WEDDING_SUPABASE_URL);
if (supabase.href !== supabase.origin + '/') {
  throw new Error('WEDDING_SUPABASE_URL must be the Supabase project origin.');
}
const rsvp = process.env.WEDDING_RSVP_URL ? httpsUrl('WEDDING_RSVP_URL', process.env.WEDDING_RSVP_URL).href : '';
const source = new URL('../dashboard/', import.meta.url);
const dist = new URL('../dist/', import.meta.url);

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await cp(source, dist, { recursive: true });
await writeFile(new URL('config.js', dist),
  `window.WEDDING_SUPABASE_URL = ${JSON.stringify(supabase.origin)};\nwindow.WEDDING_RSVP_URL = ${JSON.stringify(rsvp)};\n`);
await writeFile(new URL('_headers', dist), `/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ${supabase.origin}; img-src 'self' https: blob: data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex
/config.js
  Cache-Control: no-store
`);
console.log('Built dashboard in dist/');
