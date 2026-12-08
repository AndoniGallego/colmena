# Origen de las fuentes

Las carpetas de `fuentes/` son copias fijas, sin editar, de repos con licencia permisiva. Se copiaron como texto a un commit concreto para no bajar nada en runtime.

## fuentes/emilkowalski-break-ui

- Repo: https://github.com/emilkowalski/skills
- Rutas en el repo: `skills/break-ui/SKILL.md` y `skills/break-ui/CATALOG.md`
- Commit: f2a50de0df80919bea4a498af1c7d2b38bce5ebf (2026-12-02)
- Licencia: MIT, Copyright (c) 2026 Emil Kowalski (LICENSE al lado, tal cual)
- Se renombró `SKILL.md` a `break-ui.md` para que Claude Code no lo cargue como skill suelta. `CATALOG.md` queda con su nombre porque `break-ui.md` lo enlaza así.
- No trae scripts, hooks ni nada ejecutable. No se corrió el instalador `npx skills`.

## Cómo actualizar

Igual que en `diseno-ui/ORIGEN.md`: bajar los mismos archivos de un commit nuevo solo como texto, comparar con `diff`, revisar que no traigan scripts, fetch a la red ni directivas raras, reemplazar manteniendo el renombre y actualizar el commit y la fecha acá.
