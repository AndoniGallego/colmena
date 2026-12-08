// El cambio de atajos tiene que llegar también a la ventana «Atajos» de la bandeja: node --test windows/colmena-app/ui-pruebas/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const leer = (r) => readFileSync(new URL(r, import.meta.url), 'utf8');

test('el aviso de cambio sale al notch y a la ventana atajos', () => {
  const rs = leer('../src-tauri/src/atajos.rs');
  const f = rs.slice(rs.indexOf('fn avisar_cambio'), rs.indexOf('/// Qué atajo tiene cada acción'));
  assert.match(f, /emit_to\("notch", EVENTO_ATAJOS_CAMBIARON/);
  assert.match(f, /emit_to\("atajos", EVENTO_ATAJOS_CAMBIARON/);
});

test('la ventana atajos puede escuchar eventos', () => {
  const cap = JSON.parse(leer('../src-tauri/capabilities/atajos.json'));
  assert.ok(cap.permissions.includes('core:event:allow-listen'));
});

test('la ventana atajos refresca su lista al oír atajos-cambiaron, sin pisar una grabación', () => {
  const html = leer('../ui/atajos.html');
  assert.match(html, /listen\('atajos-cambiaron'/);
  const i = html.indexOf("listen('atajos-cambiaron'");
  assert.match(html.slice(i - 200, i + 400), /edicion/);
  assert.match(html.slice(i, i + 400), /leer_atajos/);
});
