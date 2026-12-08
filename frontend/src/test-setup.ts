// Los tests buscan los textos de siempre: corren en castellano aunque el entorno diga otro idioma.
import { i18n } from './i18n'

i18n.global.locale.value = 'es'
