"""Errores de la carga de horas (CCHoras) y textos del recordatorio push.

El día del recordatorio llega como "el lunes 05/10": cada día de la semana tiene su entrada con `{fecha}`
para que el cuerpo del aviso también salga en inglés.
"""
TEXTOS = {
    # --- piezas/horas/cliente.py ---
    "Falta configurar CCHoras": "CCHoras is not set up yet",
    "No pude conectar con CCHoras": "Couldn't connect to CCHoras",
    "CCHoras rechazó el token, hay que renovarlo": "CCHoras rejected the token, it needs to be renewed",
    "CCHoras respondió algo inesperado": "CCHoras sent an unexpected response",
    "CCHoras pide esperar un poco, probá en un rato": "CCHoras asks you to wait a bit, try again in a moment",
    "CCHoras tuvo un error, probá en un rato": "CCHoras had an error, try again in a moment",
    "CCHoras no encontró ese reporte": "CCHoras couldn't find that report",
    "CCHoras no aceptó la carga, revisá los datos": "CCHoras didn't accept the entry, check the data",
    "No pude leer los proyectos de CCHoras": "Couldn't read the CCHoras projects",
    "CCHoras no devolvió proyectos asignados": "CCHoras returned no assigned projects",
    "No pude leer los reportes de CCHoras": "Couldn't read the CCHoras reports",
    "Pedido inválido": "Invalid request",
    "La fecha no es válida o es futura": "The date is invalid or in the future",
    "La duración tiene que estar entre 1 minuto y 24 horas": "The duration must be between 1 minute and 24 hours",
    "La descripción tiene que tener entre 1 y 500 caracteres": "The description must be between 1 and 500 characters",
    "Categoría inválida": "Invalid category",
    "No pude confirmar si la carga anterior se guardó, revisala en CCHoras antes de reintentar":
        "Couldn't confirm whether the previous entry was saved, check it in CCHoras before retrying",
    "Ese proyecto no está asignado a tu usuario": "That project isn't assigned to your user",
    "No pude confirmar si se cargó, revisalo en CCHoras antes de reintentar":
        "Couldn't confirm whether it was logged, check it in CCHoras before retrying",
    "Reporte inválido": "Invalid report",
    "Ese reporte no está en tu lista, refrescá la semana": "That report isn't in your list, refresh the week",
    "No hay nada que cambiar": "There is nothing to change",
    "Ya hay un cambio en curso para ese reporte": "A change is already in progress for that report",
    "No pude confirmar si se guardó, refrescá la semana para ver cómo quedó":
        "Couldn't confirm whether it was saved, refresh the week to see how it ended up",
    # --- piezas/horas/rutas.py ---
    "fecha inválida": "invalid date",
    # --- piezas/horas/aviso.py (push) ---
    "No cargás horas hace {faltan} días hábiles": "You haven't logged hours in {faltan} working days",
    "No cargás horas hace 1 día hábil": "You haven't logged hours in 1 working day",
    "Cargá tus horas": "Log your hours",
    "Che, te faltan desde {desde} hasta {cuando}.": "Hey, you're missing hours from {desde} through {cuando}.",
    "Che, te falta cargar {cuando}.": "Hey, you still need to log {cuando}.",
    "Che, te falta cargar hoy (prueba).": "Hey, you still need to log today (test).",
    "el lunes {fecha}": "Monday {fecha}",
    "el martes {fecha}": "Tuesday {fecha}",
    "el miércoles {fecha}": "Wednesday {fecha}",
    "el jueves {fecha}": "Thursday {fecha}",
    "el viernes {fecha}": "Friday {fecha}",
    "el sábado {fecha}": "Saturday {fecha}",
    "el domingo {fecha}": "Sunday {fecha}",
}
