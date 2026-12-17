"""El diario del notch: estado de cada fuente y los renglones que se arman con código (sin LLM)."""
TEXTOS = {
    "no respondió a tiempo": "didn't respond in time",
    "falló ({tipo})": "failed ({tipo})",
    "sin configurar": "not set up",
    "no quedó guardado": "wasn't saved",
    "No pude redactar el diario: lo armé con los datos tal cual": "Couldn't write the journal: built it from the raw data",
    "Llegaste al tope diario de tokens: lo armé con los datos tal cual":
        "You hit the daily token cap: built it from the raw data",
    "No pude armar el diario": "Couldn't build the journal",
    "Seguir {nombre}: {falta}": "Continue {nombre}: {falta}",
    "Seguir {nombre}": "Continue {nombre}",
    "{n} commits sin integrar": "{n} commits not merged",
    "1 commit sin integrar": "1 commit not merged",
    "te espera": "waiting for you",
    "te hizo una pregunta": "asked you a question",
    "terminó y no lo miraste": "finished and you haven't looked yet",
    "pipeline rojo": "pipeline failed",
    "con conflictos": "has conflicts",
    "espera tu review": "waiting for your review",
    "abierto": "open",
}
