/** Example ```diagrama blocks for the demo: one architecture with groups and a small one. */
import { tx } from './tx'

export const diagramaArq = () => ({
  titulo: tx('Cómo te llegan los avisos', 'How your alerts reach you'),
  resumen: tx('Quién habla con quién desde que Claude termina hasta que suena tu celu', 'Who talks to whom from the moment Claude finishes until your phone rings'),
  grupos: [
    { id: 'compu', nombre: tx('Tu compu', 'Your computer'), color: 'azul' },
    { id: 'nube', nombre: tx('Afuera', 'Outside'), color: 'violeta' },
  ],
  nodos: [
    { id: 'claude', nombre: 'Claude', tipo: 'app', grupo: 'compu', detalle: tx('Trabaja en tus proyectos y avisa cuando termina o cuando necesita algo tuyo.', 'Works on your projects and tells you when it finishes or needs something from you.') },
    { id: 'term', nombre: tx('Terminales', 'Terminals'), tipo: 'servicio', grupo: 'compu', detalle: tx('Organiza las sesiones en pestañas, así sabés qué está haciendo cada una.', 'Keeps the sessions in tabs, so you know what each one is doing.') },
    { id: 'orq', nombre: 'Colmena', tipo: 'servicio', grupo: 'compu', detalle: tx('Junta todo lo que pasa en las sesiones y decide cuándo vale la pena avisarte.', 'Gathers everything that happens in the sessions and decides when it is worth alerting you.') },
    { id: 'bib', nombre: tx('Biblioteca', 'Library'), tipo: 'datos', grupo: 'compu', detalle: tx('Guarda las páginas, imágenes y diagramas que fueron armando las sesiones.', 'Stores the pages, images and diagrams the sessions have built.') },
    { id: 'push', nombre: tx('Servicio de avisos', 'Alert service'), tipo: 'externo', grupo: 'nube', detalle: tx('El servicio del navegador que entrega el aviso aunque tengas la app cerrada.', 'The browser service that delivers the alert even if the app is closed.') },
    { id: 'celu', nombre: tx('Tu celu', 'Your phone'), tipo: 'app', grupo: 'nube', detalle: tx('Muestra el aviso y abre la sesión cuando lo tocás.', 'Shows the alert and opens the session when you tap it.') },
    { id: 'vos', nombre: tx('Vos', 'You'), tipo: 'persona', detalle: tx('Leés el aviso y respondés desde donde estés.', 'You read the alert and reply from wherever you are.') },
    { id: 'nota', nombre: tx('Si la app está abierta, el aviso aparece adentro', 'If the app is open, the alert shows up inside it'), tipo: 'nota' },
  ],
  conexiones: [
    { de: 'claude', a: 'term', texto: tx('cuenta que terminó', 'says it finished') },
    { de: 'term', a: 'orq', texto: tx('pasa el estado', 'passes the status') },
    { de: 'claude', a: 'bib', texto: tx('publica lo que armó', 'publishes what it built'), tipo: 'datos' },
    { de: 'orq', a: 'bib', texto: tx('lo ordena', 'sorts it'), tipo: 'datos' },
    { de: 'orq', a: 'push', texto: tx('manda el aviso', 'sends the alert') },
    { de: 'push', a: 'celu', texto: tx('lo entrega', 'delivers it') },
    { de: 'celu', a: 'vos', texto: tx('te muestra el aviso', 'shows you the alert') },
    { de: 'vos', a: 'orq', texto: tx('respondés', 'you reply'), tipo: 'respuesta' },
    { de: 'celu', a: 'nota' },
  ],
  notas: [tx('Los avisos se apagan desde Ajustes', 'Alerts can be turned off in Settings'), tx('Nada de esto sale de tu red salvo el aviso al celu', 'None of this leaves your network except the alert to your phone')],
})

export const diagramaChico = () => ({
  titulo: tx('Dónde vive cada cosa', 'Where everything lives'),
  nodos: [
    { id: 'app', nombre: tx('La app', 'The app'), tipo: 'app', detalle: tx('Lo que ves en el celu y en la compu.', 'What you see on your phone and computer.') },
    { id: 'srv', nombre: tx('El servidor', 'The server'), tipo: 'servicio', detalle: tx('Corre en tu compu y arma todo lo que la app muestra.', 'Runs on your computer and builds everything the app shows.') },
    { id: 'db', nombre: tx('Tus datos', 'Your data'), tipo: 'datos', detalle: tx('Lo que se guarda para que no se pierda al reiniciar.', 'What is saved so nothing is lost on restart.') },
  ],
  conexiones: [
    { de: 'app', a: 'srv', texto: tx('pide', 'asks') },
    { de: 'srv', a: 'db', texto: tx('guarda y lee', 'saves and reads'), tipo: 'datos' },
    { de: 'srv', a: 'app', texto: tx('responde', 'answers'), tipo: 'respuesta' },
  ],
})
