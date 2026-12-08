# Engram: cómo traer y guardar memoria

<!-- propósito: La sesión trae la memoria con las fijadas primero y guarda sin duplicar; ordenar queda en manos de Ando. -->

Solo con Engram activo.

- Al arrancar o después de compactar: `mem_context` con `max_bytes: 8000`, sin modo compacto. Las fijadas son reglas de Ando.
- `mem_save` al cerrar un bloque, con un título que diga de qué se trata. Varios candidatos: `mem_judge_many`.
- Fijar, descartar o juntar memorias lo decide Ando. Nunca guardes secretos ni datos de clientes.
