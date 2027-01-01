// Run with Node, then open work/render-themes.html in a WebGL 2 browser.
// Save the seven sheets to src/themes/portraits. Normal builds use the committed
// WebP sheets and never need WebGL, a browser or a network connection.
import { build } from 'vite'
import { writeFileSync, mkdirSync } from 'node:fs'

const id = process.cwd() + '/work/portraits.js'
const result = await build({
  configFile:false, publicDir:false,
  build:{ write:false, lib:{ entry:id, formats:['iife'], name:'portraits' } },
  plugins:[{
    name:'portraits',
    resolveId(name) { if (name === id) return id },
    load(name) {
      if (name !== id) return
      return `
        import * as T from 'three'
        import { studio, pieceSet } from '../src/themes/sculptures.js'
        import { sculptures } from '../src/themes/looks.js'
        const renderer = new T.WebGLRenderer({alpha:true, antialias:true})
        const size = 192
        renderer.setSize(size,size)
        const scene = new T.Scene()
        studio(scene)
        const camera = new T.OrthographicCamera(-.705,.705,.705,-.705,.1,40)
        camera.position.set(2.2,4.2,10)
        camera.lookAt(0,.54,0)
        for (const set of Object.keys(sculptures)) {
          const model = pieceSet(set)
          const canvas = document.createElement('canvas')
          canvas.width = size*6
          canvas.height = size*2
          const ctx = canvas.getContext('2d')
          for(const [i,type] of [...'kqrbnp'].entries()) {
            for(const [j,side] of ['w','b'].entries()){
              const piece = model.make(type,side)
              scene.add(piece)
              renderer.render(scene,camera)
              ctx.drawImage(renderer.domElement,i*size,j*size)
              scene.remove(piece)
            }
          }
          const link = document.createElement('a')
          const img = new Image()
          img.src = link.href = canvas.toDataURL('image/webp',.95)
          link.download = set+'.webp'
          link.append(img,link.download)
          document.body.append(link)
          model.dispose()
        }
        renderer.dispose()
      `
    },
  }],
})
mkdirSync('work',{ recursive:true })
writeFileSync('work/render-themes.html','<!doctype html><style>body{background:#9aa993}a{display:block}img{width:430px;vertical-align:middle}</style><body><script>' + result[0].output[0].code + '</script>')
