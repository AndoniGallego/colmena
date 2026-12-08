import { describe, expect, it } from 'vitest'
import { ACCEPT, attachmentLabel, checkFile, kindFromId, kindOf, MAX_BYTES, MAX_VIDEO_BYTES, splitAttachments } from './attachments'

describe('kindOf', () => {
  it('classifies by extension', () => {
    expect(kindOf('Foto.PNG')).toBe('image')
    expect(kindOf('a.pdf')).toBe('pdf')
    expect(kindOf('notas.md')).toBe('text')
    expect(kindOf('run.sh')).toBeNull()
    expect(kindOf('sinextension')).toBeNull()
  })
})

describe('checkFile', () => {
  it('accepts a normal file', () => {
    expect(checkFile({ name: 'a.png', size: 10 }, 0)).toBeNull()
  })
  it('rejects by count, type, emptiness and size', () => {
    expect(checkFile({ name: 'a.png', size: 10 }, 5)).toMatch(/Máximo 5/)
    expect(checkFile({ name: 'a.exe', size: 10 }, 0)).toMatch(/Solo imágenes/)
    expect(checkFile({ name: 'a.png', size: 0 }, 0)).toMatch(/vacío/)
    expect(checkFile({ name: 'a.png', size: MAX_BYTES + 1 }, 0)).toMatch(/20 MB/)
  })
})

describe('splitAttachments', () => {
  const id = '20261031-101500-error-checkout.png'
  it('lifts wrapped paths out of the text', () => {
    const r = splitAttachments(`Mirá esto (Adjunto: /home/usuario/x/uploads/${id})`)
    expect(r).toEqual({ text: 'Mirá esto', ids: [id], images: 0 })
  })
  it('handles several attachments', () => {
    const b = '20261031-101501-log.txt'
    const r = splitAttachments(`Dos (Adjunto: /u/${id}) (Adjunto: /u/${b})`)
    expect(r.ids).toEqual([id, b])
    expect(r.text).toBe('Dos')
  })
  it('handles the wording used when there is no text', () => {
    const b = '20261031-101501-log.txt'
    const r = splitAttachments(`Te paso /u/${id}, /u/${b}`)
    expect(r.ids).toEqual([id, b])
    expect(r.text).toBe('')
  })
  it('counts inline image markers', () => {
    expect(splitAttachments('Hola\n[imagen]\n[imagen]')).toEqual({ text: 'Hola', ids: [], images: 2 })
  })
  it('leaves ordinary text and unrelated paths alone', () => {
    expect(splitAttachments('Mirá /etc/passwd (Adjunto: nada)').ids).toEqual([])
    expect(splitAttachments('Te paso la posta').text).toBe('Te paso la posta')
  })
})

describe('ids', () => {
  it('derives kind and label', () => {
    expect(kindFromId('20261031-101500-foto.jpg')).toBe('image')
    expect(attachmentLabel('20261031-101500-foto.jpg')).toBe('foto.jpg')
  })
})

describe('videos', () => {
  const vid = '20261206-101010-mi-clip.mov'
  const dir = `/home/u/.local/share/orquestador/uploads/${vid}.video`
  const extra = ` [video: 3 cuadros en ${dir}/, el nombre dice el segundo, cuadro-0004s.jpg es el segundo 4; transcripción con marcas de tiempo en ${dir}/transcripcion.txt]`
  it('classifies mp4, mov and webm as video', () => {
    expect(kindOf('IMG_0001.MOV')).toBe('video')
    expect(kindOf('a.mp4')).toBe('video')
    expect(kindOf('pantalla.webm')).toBe('video')
    expect(kindFromId(vid)).toBe('video')
  })
  it('lets videos weigh up to 200 MB, the rest still 20 MB', () => {
    expect(checkFile({ name: 'a.mov', size: MAX_BYTES + 1 }, 0)).toBeNull()
    expect(checkFile({ name: 'a.mov', size: MAX_VIDEO_BYTES + 1 }, 0)).toMatch(/200 MB/)
    expect(checkFile({ name: 'a.png', size: MAX_BYTES + 1 }, 0)).toMatch(/20 MB/)
  })
  it('accepts videos in the picker', () => {
    expect(ACCEPT).toContain('.mov')
    expect(ACCEPT).toContain('video/mp4')
    expect(ACCEPT).toContain('.webm')
  })
  it('hides the frames and transcript note, wrapped or bare', () => {
    const png = '20261206-101011-a.png'
    expect(splitAttachments(`mirá (Adjunto: /u/${vid}${extra}) (Adjunto: /u/${png})`)).toEqual({ text: 'mirá', ids: [vid, png], images: 0 })
    expect(splitAttachments(`Te paso /u/${vid}${extra}, /u/${png}`)).toEqual({ text: '', ids: [vid, png], images: 0 })
    const mudo = ` [video: 1 cuadro en ${dir}/, el nombre dice el segundo, cuadro-0000s.jpg es el segundo 0; el video no tiene audio]`
    expect(splitAttachments(`Te paso /u/${vid}${mudo}`)).toEqual({ text: '', ids: [vid], images: 0 })
  })
  it('leaves brackets typed by a person alone', () => {
    expect(splitAttachments('mirá [video: esto lo escribí yo]').text).toBe('mirá [video: esto lo escribí yo]')
  })
})
