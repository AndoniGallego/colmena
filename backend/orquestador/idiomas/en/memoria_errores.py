"""Errores de Engram, de ordenar memorias, de ir a la PC y del navegador de la PC."""
TEXTOS = {
    # engram.py
    "Engram no está disponible": "Engram isn't available",
    "herramienta no permitida": "tool not allowed",
    "Engram no pudo responder": "Engram couldn't respond",
    "Engram no respondió a tiempo": "Engram didn't respond in time",
    "respuesta de Engram demasiado grande": "Engram's response is too large",
    "Engram devolvió un error": "Engram returned an error",
    "Engram requiere contenedor y proyecto": "Engram needs a container and a project",
    # engram_orden.py
    "No encontré esa memoria": "Couldn't find that memory",
    "La memoria está apagada": "Memory is turned off",
    "Engram devolvió un listado que no entiendo": "Engram returned a list I can't read",
    "Escribí al menos dos letras": "Type at least two letters",
    "Engram no está configurado": "Engram isn't set up",
    "Claude no está disponible en la notebook": "Claude isn't available on the laptop",
    "La IA ya está mirando las memorias: esperá que termine": "The AI is already looking at the memories: wait for it to finish",
    "La IA no devolvió una respuesta que entienda": "The AI didn't return an answer I can read",
    "Elegí entre 2 y {max} memorias distintas": "Choose between 2 and {max} different memories",
    "La IA no devolvió el texto unido": "The AI didn't return the merged text",
    "Engram no armó la vista previa": "Engram didn't build the preview",
    "Faltan el título, el texto o el tipo": "The title, the text or the type is missing",
    "Falta la vista previa": "The preview is missing",
    "Las memorias cambiaron desde la vista previa: armá el borrador de nuevo":
        "The memories changed since the preview: build the draft again",
    "Engram no responde": "Engram isn't responding",
    "No pude guardar el respaldo: no archivé nada": "Couldn't save the backup: nothing was archived",
    "Archivé {hechos} de {total} antes de que Engram fallara. Respaldo: {respaldo}":
        "Archived {hechos} of {total} before Engram failed. Backup: {respaldo}",
    "días fuera de rango": "days out of range",
    # memoria_api.py / memoria_filtro.py
    "la memoria está deshabilitada": "memory is turned off",
    "No encontré ese fragmento": "Couldn't find that snippet",
    "Ya se reindexó hace poco: probá en unos minutos": "It was reindexed a moment ago: try again in a few minutes",
    "cita inválida": "Invalid citation",
    "nombre de proyecto inválido: {nombre}": "invalid project name: {nombre}",
    # navegador_pc.py
    "La app de Colmena en la PC no está conectada.": "The Colmena app on the PC isn't connected.",
    "Ocupado.": "Busy.",
    "Hay otro pedido en curso.": "Another request is in progress.",
    "La PC no contestó a tiempo.": "The PC didn't answer in time.",
    "Pedido inválido.": "Invalid request.",
    "Falló algo en la PC.": "Something failed on the PC.",
    "Ocupado por {nombre}.": "Busy with {nombre}.",
    # ir_a_pc.py
    "La notebook no tiene la pantalla activa": "The laptop's screen isn't active",
    "Ya la abriste hace un momento": "You just opened it a moment ago",
    "Abriste muchas ventanas seguidas, esperá un momento": "You opened a lot of windows in a row, wait a moment",
    "Esta sesión no corre en una terminal de Colmena": "This session isn't running in a Colmena terminal",
    "No encontré una terminal en la notebook": "Couldn't find a terminal on the laptop",
    "La notebook no tiene la sesión gráfica disponible": "The laptop's graphical session isn't available",
    "No pude abrir la terminal en la notebook": "Couldn't open the terminal on the laptop",
}
