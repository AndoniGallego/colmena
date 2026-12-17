import unittest

from inventario.descuentos import aplicar_descuento


class TestDescuentos(unittest.TestCase):
    def test_sin_descuento_bajo_el_minimo(self):
        self.assertEqual(aplicar_descuento(9, 100), 100)

    def test_descuento_en_el_minimo(self):
        self.assertEqual(aplicar_descuento(10, 100), 85.0)

    def test_descuento_sobre_el_minimo(self):
        self.assertEqual(aplicar_descuento(20, 200), 170.0)
