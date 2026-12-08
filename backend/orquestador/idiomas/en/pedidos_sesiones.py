"""Errores de pedidos, sesiones, mensajes, transcripts, tablero, composición y actualización."""
TEXTOS = {
    # pedidos_api.py
    "el pedido ya no está pendiente": "The request is no longer pending",
    "falló al cerrar la terminal": "Couldn't close the terminal",
    "Eso no se puede cerrar: descarté el pedido": "That can't be closed, so I dropped the request",
    "Cambió lo que había que cerrar: descarté el pedido": "What was going to be closed changed, so I dropped the request",
    "falló al cerrar": "Couldn't close it",
    "La rama del MR es demasiado larga para una copia": "The MR branch name is too long for a copy",
    "Colmena no abre pedidos en su propio repo": "Colmena doesn't open requests in its own repo",
    "Este pedido toca el repo de Colmena: confirmalo desde la tarjeta del pedido.":
        "This request touches the Colmena repo. Confirm it from the request card.",
    "no pude cerrar la terminal: descarté el pedido": "Couldn't close the terminal, so I dropped the request",
    "falló al revisar lo que había que cerrar": "Couldn't check what was going to be closed",
    "Está trabajando: revisalo": "It's working. Check it first.",
    # sesiones_api.py / transcripts_api.py / tablero_api.py
    "transcript no encontrado": "Transcript not found",
    "tab_id inválido": "Invalid tab_id",
    "brief no encontrado": "Brief not found",
    "tab desconocido": "Unknown tab",
    "sesión no encontrada": "Session not found",
    # mensaje.py / envio_sesion.py
    "el mensaje debe tener entre 1 y {n} caracteres": "The message has to be between 1 and {n} characters",
    "el mensaje tiene caracteres de control": "The message has control characters",
    "Ya se mandó ese mensaje": "That message was already sent",
    "no se le puede mandar un mensaje al orquestador": "You can't send a message to the orchestrator",
    "esa sesión está en el workspace protegido": "That session is in the protected workspace",
    "la sesión espera una aprobación tuya en la terminal": "The session is waiting for your approval in the terminal",
    "no se puede frenar al orquestador": "The orchestrator can't be stopped",
    "La sesión no está trabajando": "The session isn't working",
    "Puede que ese mensaje ya haya llegado: mirá la sesión. Si no llegó, volvé a mandarlo.":
        "That message may have already arrived. Check the session, and if it didn't, send it again.",
    "Es mucho para un solo mensaje": "That's too much for a single message",
    # avisos_api.py
    "kind inválido": "Invalid kind",
    "este tipo solo va al celular": "This type only goes to the phone",
    "no hay dispositivos suscriptos": "No subscribed devices",
    "no se pudo enviar el aviso": "Couldn't send the notification",
    "No es la PC conectada": "That isn't the connected PC",
    "Pedido desconocido": "Unknown request",
    "Informe inválido": "Invalid report",
    "Respuesta inválida": "Invalid answer",
    "endpoint de push no permitido": "Push endpoint not allowed",
    "demasiados dispositivos suscriptos": "Too many subscribed devices",
    "falta el dispositivo": "The device is missing",
    "hoy no hay nada para cerrar": "There's nothing to close today",
    # eventos_api.py
    "demasiados clientes conectados": "Too many connected clients",
    # dominio.py
    "{campo} inválido": "Invalid {campo}",
    "label inválido (1-60 caracteres, sin control)": "Invalid label (1-60 characters, no control characters)",
    "La carpeta pedida no es donde corre la sesión": "The requested folder isn't where the session is running",
    "La sesión está trabajando; probá cuando termine": "The session is working. Try again when it finishes.",
    "Ese comando ya se corrió": "That command was already run",
    "No pude preparar el comando en la sesión": "Couldn't prepare the command in the session",
    "la terminal falló": "the terminal failed",
    # composicion.py
    "No encuentro esa sesión": "Couldn't find that session",
    "El mensaje no es válido": "The message isn't valid",
    # telemetria_api.py
    "propuesta inexistente": "That proposal doesn't exist",
    # actualizacion.py
    "no hay instalador": "No installer available",
}
