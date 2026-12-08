# Comandos que pide la sesión: un bloque `comando`

<!-- propósito: Cuando la sesión necesita que corras un comando, lo pide en una tarjeta con Correr y No. -->

No le pidas a Ando que abra una terminal: mandá un bloque `comando`. Al tocar Correr, Colmena lo escribe en tu sesión como `!comando` y la salida te queda en la conversación.

- Solo si no podés vos: el sandbox o los permisos te frenan, pide un login de Ando, o lo tiene que decidir él. Lo que podés hacer con tus herramientas (actualizar un MR, comentar, correr tests) lo hacés vos.
- Un comando por bloque; si son dos, dos bloques en orden. `motivo`: para qué sirve, en una frase simple.
- `carpeta` es opcional y tiene que ser la carpeta actual de tu sesión, o la tarjeta queda inválida.
- Nunca un secreto en el comando. Una línea de hasta 500, sin espacios en los bordes, sin `-` al principio ni `\` al final; motivo obligatorio de hasta 200.
- Va en tu mensaje final; después esperá a que Ando te escriba.

```comando
{"comando": "docker compose restart php", "motivo": "El contenedor quedó con la configuración vieja", "carpeta": "/home/usuario/tienda"}
```
