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
        // The overhead live board uses shorter sculptures to avoid occlusion.
        // Frame the static portraits from lower down, with a common plinth
        // baseline and a clear height hierarchy at phone sizes.
        const camera = new T.OrthographicCamera(-.705,.705,.80,-.80,.1,40)
        const heights = { k:1.36, q:1.27, r:.98, b:1.18, n:1.13, p:.81 }
        camera.position.set(1.8,3.35,10)
        camera.lookAt(0,.615,0)
        for (const set of Object.keys(sculptures)) {
          const model = pieceSet(set)
          const canvas = document.createElement('canvas')
          canvas.width = size*6
          canvas.height = size*2
          const ctx = canvas.getContext('2d')
          for(const [i,type] of [...'kqrbnp'].entries()) {
            for(const [j,side] of ['w','b'].entries()){
              const piece = model.make(type,side)
              const bounds = new T.Box3().setFromObject(piece,true)
              const stretch = heights[type] / (bounds.max.y - bounds.min.y)
              piece.scale.y *= stretch
              piece.position.y = -bounds.min.y * stretch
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
