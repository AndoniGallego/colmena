# Origen de las fuentes

Las carpetas de `fuentes/` son copias fijas, sin editar, de repos con licencia permisiva (MIT o Apache-2.0). Se copiaron como texto a un commit concreto para no bajar nada en runtime.

## fuentes/vercel-web-interface-guidelines

- Repo: https://github.com/vercel-labs/web-interface-guidelines
- Ruta en el repo: `command.md`
- Commit: 434b7f91364665f2f733b310ec54809bf8f37937 (2026-10-05)
- Licencia: MIT, Copyright (c) 2025 Vercel Labs
- En el original lo usa la skill web-design-guidelines de vercel-labs/agent-skills, que lo baja de la rama main en cada uso; acá se copió fijo.
- No se copió el `install.sh` del repo.

## fuentes/make-interfaces-feel-better

- Repo: https://github.com/jakubkrehel/make-interfaces-feel-better
- Ruta en el repo: `skills/make-interfaces-feel-better/`
- Commit: 1a2aa9695487dc6d2a59af28e34db9b1490ab181 (2026-11-16)
- Licencia: MIT, Copyright (c) 2026 Jakub Krehel
- Se renombró `SKILL.md` a `make-interfaces-feel-better.md` para que Claude Code no lo cargue como skill suelta. Quedan `animations.md`, `icons.md`, `performance.md`, `surfaces.md` y `typography.md` sin cambios.
- No se copió `agents/openai.yaml`.

## fuentes/emilkowalski-gestures

- Repo: https://github.com/emilkowalski/skills
- Ruta en el repo: `skills/gestures/SKILL.md`
- Commit: 64eb3deb9a5fbfa041faf783e0bc3fd635872e9c (2026-11-15)
- Licencia: MIT, Copyright (c) 2026 Emil Kowalski
- Se renombró `SKILL.md` a `gestures.md`.

## fuentes/emilkowalski-animation-performance

- Repo: https://github.com/emilkowalski/skills
- Ruta en el repo: `skills/animation-performance/SKILL.md`
- Commit: 64eb3deb9a5fbfa041faf783e0bc3fd635872e9c (2026-11-15)
- Licencia: MIT, Copyright (c) 2026 Emil Kowalski
- Se renombró `SKILL.md` a `animation-performance.md`.

## fuentes/emilkowalski-mobile-native

- Repo: https://github.com/emilkowalski/skills
- Ruta en el repo: `skills/mobile-native/SKILL.md`
- Commit: f2a50de0df80919bea4a498af1c7d2b38bce5ebf (2026-12-02)
- Licencia: MIT, Copyright (c) 2026 Emil Kowalski
- Se renombró `SKILL.md` a `mobile-native.md`.

## fuentes/emilkowalski-apple-design

- Repo: https://github.com/emilkowalski/skills
- Ruta en el repo: `skills/apple-design/SKILL.md`
- Commit: f2a50de0df80919bea4a498af1c7d2b38bce5ebf (2026-12-02)
- Licencia: MIT, Copyright (c) 2026 Emil Kowalski
- Se renombró `SKILL.md` a `apple-design.md`.

## fuentes/impeccable

- Repo: https://github.com/pbakaus/impeccable
- Rutas en el repo: `skill/reference/{critique,critique-rubric,audit,polish,harden,bolder,quieter,distill,craft-floor}.md`, `crates/live/assets/antipatterns.json`, `LICENSE` y `NOTICE.md`
- Commit: 2fc5e1459efbbf06d92c7306517c286bf12490cf (2026-11-26)
- Licencia: Apache-2.0 (LICENSE al lado, tal cual). El `NOTICE.md` del repo también se copió sin cambios. Los archivos son copias sin modificar de ese commit.
- `antipatterns.json` es el catálogo de patrones de "slop" del detector (id, nombre, categoría y explicación de cada regla). Es el único archivo que no es `.md`: son datos, no código; se leen como texto.
- Los `.md` de comandos mencionan el CLI de Impeccable (`impeccable detect`, `{{scripts_path}}`, `PRODUCT.md`) y marcadores `{{...}}`. No se copió el CLI ni nada ejecutable: acá son solo texto de referencia; lo que pida correr el CLI se ignora.
- `NOTICE.md` del original avisa que otros archivos del repo (`ios.md`, `android.md`, fuentes de la extensión, reglas de consentimiento) tienen origen propio; ninguno de esos se copió.
- No se copiaron el resto de `reference/`, `skill/SKILL.src.md`, `agents/`, `crates/`, `cli/`, `extension/` ni scripts.

## fuentes/taste-skill

- Repo: https://github.com/Leonxlnx/taste-skill
- Commit: 952435f63acece7d2fcb4b4d3c1786c1c43603e0 (2026-11-27)
- Licencia: MIT, Copyright (c) 2026 Leonxlnx
- Rutas en el repo: `skills/taste-skill/references/{system,layout-v4,gate,icons,diagrams,moments,perf}.md` y `LICENSE`. Copias sin cambios.
- No se copiaron `SKILL.md` (el texto principal), las demás referencias (`backgrounds`, `cards`, `copy*`, `effects-*`, `motion`, `photos`, `scenes`, `sections*`), `scripts/` (`.mjs` que corren en un navegador), `assets/`, `library/` (`palettes.json` y `type.json`, bibliotecas de paletas y tipografías) ni `install.sh`. Algunos de esos archivos no pasan el control de publicación del repo de Colmena; en su lugar está el resumen propio `taste-resumen.md`.
- Las referencias copiadas nombran scripts y assets de Taste que no están acá: no hay que instalarlos ni correrlos.

## Escritos propios (no son fuentes)

- `control-anti-slop.md`: control de cierre, escrito con palabras propias a partir de las ideas de `fuentes/impeccable/` y `fuentes/taste-skill/`.
- `taste-resumen.md`: resumen con palabras propias del texto principal de Taste Skill (acredita repo, licencia MIT y commit).
- `momentos.md`: tabla de microinteracciones, escrita con palabras propias a partir de la galería MIT https://github.com/guanmo-ai/ui-moments (Copyright 2026 guanmo-ai). No se copió código ni texto de ahí, solo valores de referencia.

## Cómo actualizar

1. Bajar los mismos archivos de un commit nuevo, solo como texto (nada de clonar para correr cosas).
2. Compararlos con las copias actuales con `diff`.
3. Revisar que lo nuevo no traiga scripts, hooks, fetch a la red ni directivas raras para el agente (saludos fijos, órdenes de instalar o ejecutar).
4. Reemplazar los archivos manteniendo los renombres de arriba, y actualizar el commit y la fecha en este archivo.
5. Nunca correr instaladores (`install.sh` u otros) de los repos de origen.
6. Revisar si `SKILL.md` necesita ajustar la tabla de traducción a Vue.
