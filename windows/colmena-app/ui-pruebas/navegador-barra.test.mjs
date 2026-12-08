// Pruebas de la barra del Navegador: node --test windows/colmena-app/ui-pruebas/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const B = require('../ui/navegador-barra.js');
const I = require('../ui/i18n.js');
I.fijar('es');

test('manejando muestra el aviso y Frenar', () => {
  const v = B.vistaBarra({ url: 'http://localhost/', titulo: 'T', manejando: 'Tienda', frenado: false });
  assert.equal(v.aviso, 'Claude está manejando · Tienda');
  assert.equal(v.frenar, true);
  assert.equal(v.permitir, false);
});

test('frenado muestra Permitir y no Frenar', () => {
  const v = B.vistaBarra({ url: '', titulo: '', manejando: null, frenado: true });
  assert.equal(v.frenar, false);
  assert.equal(v.permitir, true);
});

test('sin manejo no hay aviso', () => {
  assert.equal(B.vistaBarra({ url: '', titulo: '', manejando: null, frenado: false }).aviso, '');
});
