"""Errores de la configuración de qué IA hace cada trabajo."""
TEXTOS = {
    # ias_config.py
    "Trabajo desconocido": "Unknown job",
    "Esa IA no sirve para ese trabajo": "That AI doesn't work for that job",
    "{nombre} no está instalada en la notebook": "{nombre} isn't installed on the laptop",
    "{nombre} no tiene aislamiento en la notebook: no la uso para Obreras":
        "{nombre} has no isolation on the laptop: I don't use it for workers",
    "El contexto va como un objeto por IA": "The context goes as one object per AI",
    "No conozco esa IA": "I don't know that AI",
    "El umbral va de 10 a 90": "The threshold goes from 10 to 90",
    "«Avisa al» tiene que ser menor que «compacta al»": "\"Warn at\" has to be lower than \"compact at\"",
    "{nombre} no deja configurar el contexto desde Colmena": "{nombre} can't have its context set from Colmena",
    # textos.py (nota del resumen de la reunión)
    "Lo hizo Claude porque {ia} falló": "Claude did it because {ia} failed",
}
