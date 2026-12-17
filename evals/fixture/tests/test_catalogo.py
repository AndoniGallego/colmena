import unittest

from inventario.catalogo import Catalogo
from inventario.modelos import Producto


class TestCatalogo(unittest.TestCase):
    def setUp(self):
        self.catalogo = Catalogo()
        self.catalogo.agregar(Producto("lapiz", 100, stock=3))

    def test_buscar(self):
        self.assertEqual(self.catalogo.buscar("lapiz").stock, 3)

    def test_buscar_inexistente(self):
        self.assertIsNone(self.catalogo.buscar("goma"))

    def test_cotizar_sin_descuento(self):
        self.assertEqual(self.catalogo.cotizar("lapiz", 2), 242.0)
