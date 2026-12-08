---
name: chrome-colmena
description: Cómo encontrar y usar el Chrome de Colmena de la notebook (perfil aparte, con Claude in Chrome) para probar páginas sola. Usar antes de la primera herramienta claude-in-chrome, siempre: también para probar una pantalla, desde un subagente o cuando Ando no está en la PC (Navegador de Colmena con sin_pc).
---

# El Chrome de Colmena en la notebook

Es un Chrome con perfil propio y CDP solo en `127.0.0.1:9333`. Lo usás cuando Ando no está en la PC o la app no está conectada; con Ando en la PC, va el Navegador de Colmena (`orquestador navegador`).

## Encontrarlo

Antes de la primera herramienta `claude-in-chrome`:

1. `list_connected_browsers`. Si uno se llama **Colmena**, `select_browser` de ese y listo.
2. Si no, probá los de Linux, de a uno. **Nunca el de Windows: es la PC de Ando.**
   - `select_browser` y abrí una pestaña en `https://example.com/#colmena-<4 números al azar>`.
   - Corré `curl -s http://127.0.0.1:9333/json/list`. Si esa dirección aparece, es el de Colmena.
   - Si no, cerrá esa pestaña ya y probá el siguiente.
3. Si ninguno pasa, no uses otro: avisale a Ando que lo prenda con `systemctl --user start colmena-chrome`.

## Mientras lo usás

- No te loguees en servicios externos (Google, GitLab, Jira, bancos, redes).
- No abras `chrome://`, `file://` ni `javascript:`.
- Nunca escribas en campos de contraseña.
- Cerrá las pestañas que abriste cuando termines.
- Mostrale a Ando lo que probaste en un bloque `pruebas`, con el ID `ss_…` de cada captura como evidencia.
