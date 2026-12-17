"""Catálogo de productos."""
from .descuentos import aplicar_descuento


class Catalogo:
    def __init__(self):
        self._productos = {}

    def agregar(self, producto):
        self._productos[producto.nombre] = producto

    def buscar(self, nombre):
        return self._productos.get(nombre)

    def productos(self):
        return list(self._productos.values())

    def cotizar(self, nombre, cantidad):
        producto = self._productos[nombre]
        subtotal = producto.precio_con_iva() * cantidad
        return aplicar_descuento(cantidad, subtotal)
