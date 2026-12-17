"""Descuentos por cantidad."""
DESCUENTO_MAYORISTA = 0.15
MINIMO_MAYORISTA = 10


def aplicar_descuento(cantidad, subtotal):
    if cantidad >= MINIMO_MAYORISTA:
        return round(subtotal * (1 - DESCUENTO_MAYORISTA), 2)
    return subtotal
