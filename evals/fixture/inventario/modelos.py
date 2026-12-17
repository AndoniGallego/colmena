"""Modelos del inventario."""
IVA = 0.21


class Producto:
    def __init__(self, nombre, precio, stock=0):
        self.nombre = nombre
        self.precio = precio
        self.stock = stock

    def precio_con_iva(self):
        return round(self.precio * (1 + IVA), 2)
