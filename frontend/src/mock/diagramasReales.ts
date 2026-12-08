import { tx } from './tx'

export const diagramaMensaje = () => ({
  titulo: tx('Cómo te llega un mensaje mío', 'How a message from me reaches you'),
  resumen: tx('Desde que termino de escribir hasta que lo ves en el celu', 'From the moment I finish writing until you see it on your phone'),
  tipo: 'secuencia',
  actores: [
    { id: 'claude', nombre: 'Claude' },
    { id: 'term', nombre: tx('Terminales', 'Terminals') },
    { id: 'orq', nombre: 'Colmena' },
    { id: 'cel', nombre: tx('Tu celu', 'Your phone') },
  ],
  pasos: [
    { de: 'claude', texto: tx('Claude escribe la respuesta en la conversación', 'Claude writes the reply in the conversation'), detalle: tx('Cada mensaje queda guardado en tu compu', 'Every message is saved on your computer'), tipo: 'evento' },
    { de: 'term', a: 'orq', texto: tx('Las terminales avisan que la sesión cambió de estado', 'The terminals report that the session changed status'), detalle: tx('Pasa de trabajando a esperando', 'It goes from working to waiting'), tipo: 'llamada' },
    { de: 'orq', texto: tx('Colmena lee la conversación y arma el tablero', 'Colmena reads the conversation and builds the board'), detalle: tx('Saca el último mensaje y detecta tarjetas y diagramas', 'It picks the last message and spots cards and diagrams'), tipo: 'evento' },
    { de: 'orq', a: 'cel', texto: tx('Colmena le manda un aviso a tu celu', 'Colmena sends an alert to your phone'), detalle: tx('Sale aunque tengas la app cerrada', 'It goes out even if the app is closed'), tipo: 'llamada' },
    { de: 'cel', a: 'orq', texto: tx('Abrís la app y tu celu pide la conversación', 'You open the app and your phone asks for the conversation'), tipo: 'llamada' },
    { de: 'orq', a: 'cel', texto: tx('Colmena devuelve los mensajes', 'Colmena returns the messages'), detalle: tx('La app dibuja el texto, las tarjetas y este diagrama', 'The app draws the text, the cards and this diagram'), tipo: 'respuesta' },
    { de: 'cel', a: 'orq', texto: tx('Si pasó mucho tiempo, te pide el PIN otra vez', 'If a long time has passed, it asks for your PIN again'), tipo: 'error' },
  ],
  notas: [tx('Todo pasa dentro de tu red privada', 'Everything stays inside your private network'), tx('Si hay versión nueva, la app se recarga sola', 'If there is a new version, the app reloads itself')],
})

export const diagramaBife = () => ({
  titulo: tx('Cocinar un bife', 'Cooking a steak'),
  resumen: tx('Vuelta y vuelta, con control del punto', 'Sear both sides, checking doneness'),
  tipo: 'proceso',
  pasos: [
    { id: 'p1', texto: tx('Sacar la carne de la heladera', 'Take the meat out of the fridge'), duracion: '20 min', detalle: tx('Que llegue a temperatura ambiente', 'Let it reach room temperature') },
    { id: 'p2', texto: tx('Calentar bien la plancha', 'Heat the griddle well'), duracion: '5 min' },
    { id: 'p3', texto: tx('Sellar de un lado', 'Sear one side'), duracion: '3 min' },
    { id: 'p4', texto: tx('Dar vuelta y revisar', 'Flip it and check'), decision: { pregunta: tx('¿Está en el punto que querés?', 'Is it done the way you like?'), si: 'p5', no: 'p3' } },
    { id: 'p5', texto: tx('Dejar descansar', 'Let it rest'), duracion: '5 min' },
    { id: 'p6', texto: tx('Sal gruesa y a la mesa', 'Coarse salt and serve') },
  ],
})

export const diagramaMensajeLlano = () => ({
  titulo: tx('Cómo te llega un mensaje mío (en simple)', 'How a message from me reaches you (simple)'),
  resumen: tx('De que termino de escribir a que lo ves en tu celu', 'From finishing the message to seeing it on your phone'),
  tipo: 'secuencia',
  actores: [
    { id: 'claude', nombre: 'Claude' },
    { id: 'compu', nombre: tx('La compu', 'The computer') },
    { id: 'orq', nombre: 'Colmena' },
    { id: 'celu', nombre: tx('Tu celu', 'Your phone') },
  ],
  pasos: [
    { de: 'claude', texto: tx('Claude termina de escribir su respuesta', 'Claude finishes writing its reply'), detalle: tx('Queda guardada en la compu, igual que un chat', 'It is saved on the computer, just like a chat'), tipo: 'evento' },
    { de: 'compu', a: 'orq', texto: tx('La compu le avisa a Colmena que Claude terminó', 'The computer tells Colmena that Claude finished'), detalle: tx('Así Colmena se entera al instante, sin estar preguntando', 'That way Colmena finds out instantly, without asking over and over'), tipo: 'llamada' },
    { de: 'orq', texto: tx('Colmena lee la respuesta y la prepara', 'Colmena reads the reply and prepares it'), detalle: tx('Separa el texto de las tarjetas y de los dibujos como este', 'It splits the text from the cards and drawings like this one'), tipo: 'evento' },
    { de: 'orq', a: 'celu', texto: tx('Colmena le manda un aviso a tu celu', 'Colmena sends an alert to your phone'), detalle: tx('Te llega aunque tengas la app cerrada, para que sepas que te toca', 'It reaches you even with the app closed, so you know it is your turn'), tipo: 'llamada' },
    { de: 'celu', a: 'orq', texto: tx('Abrís la app y tu celu pide la conversación', 'You open the app and your phone asks for the conversation'), detalle: tx('Viaja por tu red privada, nadie más la ve', 'It travels over your private network, nobody else sees it'), tipo: 'llamada' },
    { de: 'orq', a: 'celu', texto: tx('Colmena le devuelve la conversación a tu celu', 'Colmena sends the conversation back to your phone'), detalle: tx('Y ahí la ves en pantalla, con este mismo dibujo', 'And there you see it on screen, with this very drawing'), tipo: 'respuesta' },
    { de: 'celu', a: 'orq', texto: tx('Si pasó mucho tiempo, tu celu no logra entrar', 'If a long time has passed, your phone cannot get in'), detalle: tx('Por seguridad te pide el PIN otra vez', 'For safety it asks for your PIN again'), tipo: 'error' },
  ],
  notas: [tx('Todo viaja por tu red privada: nada sale a internet', 'Everything travels over your private network: nothing goes to the internet'), tx('Si hay una versión nueva de la app, se actualiza sola', 'If there is a new version of the app, it updates itself')],
})

export const diagramaLargo = () => {
  const lento = tx('Esto toma un rato y conviene mirar que todo siga verde antes de seguir', 'This takes a while, so make sure everything stays green before moving on')
  return {
    titulo: tx('Despliegue en 20 pasos', 'Deployment in 20 steps'),
    resumen: tx('Un diagrama largo para ver cómo serpentea', 'A long diagram to see how it snakes around'),
    tipo: 'proceso',
    pasos: [
      { id: 'l1', texto: tx('Pedís el despliegue', 'You request the deployment') },
      { id: 'l2', texto: tx('Se valida el pedido', 'The request is validated') },
      { id: 'l3', texto: tx('Se arma la imagen', 'The image is built') },
      { id: 'l4', texto: tx('Corren los tests', 'The tests run'), detalle: lento },
      { id: 'l5', texto: tx('Se firma la imagen', 'The image is signed') },
      { id: 'l6', texto: tx('Sube al registro', 'It goes up to the registry') },
      { id: 'l7', texto: tx('Se prepara la base', 'The database is prepared') },
      { id: 'l8', texto: tx('Se aplican migraciones', 'Migrations are applied'), detalle: lento },
      { id: 'l9', texto: tx('Arranca el canario', 'The canary starts') },
      { id: 'l10', texto: tx('Se mide la salud', 'Health is measured') },
      { id: 'l11', texto: tx('Se revisan errores', 'Errors are checked') },
      { id: 'l12', texto: tx('Sube el tráfico al 25%', 'Traffic goes up to 25%'), detalle: lento },
      { id: 'l13', texto: tx('Se mide otra vez', 'It is measured again') },
      { id: 'l14', texto: tx('Sube el tráfico al 100%', 'Traffic goes up to 100%') },
      { id: 'l15', texto: tx('Se apaga la versión vieja', 'The old version is shut down') },
      { id: 'l16', texto: tx('Se limpia la caché', 'The cache is cleared'), detalle: lento },
      { id: 'l17', texto: tx('Se avisa al equipo', 'The team is notified') },
      { id: 'l18', texto: tx('Se anota en el registro', 'It is written in the log') },
      { id: 'l19', texto: tx('Se archiva el build', 'The build is archived') },
      { id: 'l20', texto: tx('Listo, en producción', 'Done, live in production'), detalle: lento },
    ],
  }
}

/** Para lib/pasos.test.ts: se evalúa al importar, en el idioma que haya en ese momento. */
export const DIAGRAMA_BIFE = diagramaBife()
