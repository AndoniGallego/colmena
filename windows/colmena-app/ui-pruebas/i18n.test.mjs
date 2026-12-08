// Pruebas del catálogo de las pantallas locales: node --test windows/colmena-app/ui-pruebas/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const I = require('../ui/i18n.js');
const marcadores = (s) => (s.match(/\{\d+\}/g) || []).sort().join(',');

test('cada clave tiene castellano e inglés con los mismos marcadores', () => {
  for (const [clave, par] of Object.entries(I.catalogo)) {
    assert.equal(par.length, 2, clave);
    assert.ok(par[0] && par[1], `${clave} sin texto`);
    assert.equal(marcadores(par[0]), marcadores(par[1]), clave);
  }
});

test('el inglés no es el castellano copiado (salvo las palabras iguales a propósito)', () => {
  const iguales = new Set(['dg.e.ok']);
  for (const [clave, [es, en]] of Object.entries(I.catalogo)) {
    if (es === en) assert.ok(iguales.has(clave), `${clave} sin traducir`);
  }
});

test('t() elige idioma, rellena y devuelve la clave si no existe', () => {
  I.fijar('es');
  assert.equal(I.t('dg.varias', 3), 'Hay 3 cosas para mirar.');
  I.fijar('en');
  assert.equal(I.t('dg.varias', 3), 'There are 3 things to look at.');
  assert.equal(I.t('no.existe'), 'no.existe');
  I.fijar('fr');
  assert.equal(I.idioma(), 'es');
});

test('toda clave usada en los HTML y su JS existe en el catálogo', () => {
  const dir = new URL('../ui/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.html'))) {
    const txt = readFileSync(new URL(f, dir), 'utf8');
    const claves = [
      ...txt.matchAll(/data-i18n(?:-ph)?="([^"]+)"/g),
      ...txt.matchAll(/\bt\('([a-z]+\.[a-z_.]*[a-z_])'\s*[,)]/g),
      ...txt.matchAll(/colmenaI18n\.t\('([a-z]+\.[a-z_.]*[a-z_])'\s*[,)]/g),
    ].map((m) => m[1]);
    for (const c of claves) assert.ok(I.catalogo[c], `${f}: falta la clave ${c}`);
  }
});

test('el texto en castellano del HTML coincide con el catálogo', () => {
  const dir = new URL('../ui/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.html'))) {
    const txt = readFileSync(new URL(f, dir), 'utf8');
    for (const m of txt.matchAll(/data-i18n="([^"]+)"[^>]*>([^<]+)</g)) {
      assert.equal(m[2].trim(), I.catalogo[m[1]][0], `${f}: ${m[1]}`);
    }
  }
});
