"""Errores de la reunión con el Zumbido, de la subida de audio y de la transcripción de voz."""
TEXTOS = {
    "No hay una reunión con ese id.": "There's no meeting with that id.",
    "Ya hay una reunión en curso.": "A meeting is already in progress.",
    "Esa reunión es de otro dispositivo.": "That meeting belongs to another device.",
    "El texto no puede pasar de {n} caracteres.": "The text can't be longer than {n} characters.",
    "No hay una línea con ese id.": "There's no line with that id.",
    "Esa línea ya se descartó.": "That line was already dismissed.",
    "Volvé a tocar Mostrame.": "Tap Show me again.",
    "Un punto clave no se le pregunta al Zumbido.": "You can't ask the Buzz about a key point.",
    "La reunión ya terminó.": "The meeting has already ended.",
    "El Zumbido no está listo.": "The Buzz isn't ready.",
    "Hay demasiadas preguntas en cola.": "There are too many questions in the queue.",
    "El Zumbido está buscando esa línea. Esperá que termine para descartarla.":
        "The Buzz is looking into that line. Wait for it to finish before dismissing it.",
    "Esa línea no se puede anotar.": "That line can't be noted.",
    "Las notas no están disponibles.": "Notes aren't available.",
    "La memoria de trabajo no está configurada.": "Working memory isn't set up.",
    "Primero anotá la línea.": "Note the line first.",
    "El Zumbido está ocupado.": "The Buzz is busy.",
    "Escribí qué querés que te muestre.": "Write what you'd like me to show you.",
    "Hay demasiadas líneas en la reunión.": "There are too many lines in the meeting.",
    "Todavía no hay charla.": "There's no conversation yet.",
    "No pude armar la nota con esa línea.": "Couldn't build the note from that line.",
    "No pude guardar en tu memoria de trabajo. Probá de nuevo en un rato.":
        "Couldn't save to your working memory. Try again in a bit.",
    "No pude guardar la reunión.": "Couldn't save the meeting.",
    "dispositivo inválido": "Invalid device",
    "Ese repo no está en la lista.": "That repo isn't in the list.",
    "La captura no es válida.": "The capture isn't valid.",
    # voz.py
    "el audio supera los {n} segundos": "the audio is longer than {n} seconds",
    "no se pudo decodificar el audio": "couldn't decode the audio",
    "la transcripción tardó demasiado": "the transcription took too long",
    "la voz está deshabilitada": "voice is turned off",
    "ya hay una transcripción en curso": "a transcription is already in progress",
    "el archivo no tiene audio": "the file has no audio",
    "falta el audio": "the audio is missing",
    "tipo de audio no permitido": "audio type not allowed",
    "el contenido no coincide con el tipo del audio": "the content doesn't match the audio type",
    "la subida del audio tardó demasiado": "the audio upload took too long",
    "falló la transcripción": "the transcription failed",
    "el modelo de voz no está descargado; corré `uv run orquestador descargar-modelo` "
    "(es la única salida a internet de esta función)":
        "the voice model isn't downloaded; run `uv run orquestador descargar-modelo` "
        "(it's the only thing this feature does over the internet)",
}
