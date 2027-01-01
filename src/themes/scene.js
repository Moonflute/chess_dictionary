import * as T from 'three'
import { painted, release } from '../world/models.js'
import { pieceSet, studio } from './sculptures.js'

// The HTML squares underneath this transparent scene still supply the board
// texture, keyboard controls and move highlights. Only the rim, pieces and
// their shadows require WebGL. Arrows sit above both layers.
function table(scene) {
  const edge = new T.MeshPhongMaterial({ color:0x244339 })
  const gold = new T.MeshPhongMaterial({ color:0xc19246 })
  const base = new T.MeshPhongMaterial({ color:0x182e29 })
  const labels = new T.Group()
  for (let i = 0;i < 4;i++) {
    const side = new T.Group()
    side.rotation.y = i * Math.PI / 2
    scene.add(side)
    function rail(length,depth,h,y,material) {
      const m = new T.Mesh(new T.BoxGeometry(length,h,depth),material)
      m.position.set(0,y,4 + depth / 2)
      side.add(m)
    }
    rail(8.45,.225,.145,-.221,base)
    rail(8.47,.235,.042,-.13,gold)
    rail(8.45,.225,.108,-.055,edge)
    rail(8.04,.02,.008,.001,gold)
    const letters = ['abcdefgh','12345678','hgfedcba','87654321'][i]
    const map = painted(1024,24,c => {
      c.font = 'bold 22px Georgia'
      c.fillStyle = '#fff3c9'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      for (let j = 0;j < 8;j++)c.fillText(letters[j],j * 128 + 64,11)
    })
    const label = new T.Mesh(new T.PlaneGeometry(8,.19).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({ map,transparent:true }))
    label.position.set(0,.009,4.124)
    const group = new T.Group()
    group.rotation.y = i * Math.PI / 2
    group.add(label)
    labels.add(group)
  }
  const floor = new T.Mesh(new T.PlaneGeometry(8,8).rotateX(-Math.PI / 2),new T.ShadowMaterial({ opacity:.35 }))
  floor.receiveShadow = true
  scene.add(floor,labels)
  return labels
}

export function createScene(canvas,unavailable) {
  const renderer = new T.WebGLRenderer({ canvas,antialias:true,alpha:true,powerPreference:'low-power' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-5,5,5,-5,.1,48)
  studio(scene)
  const labels = table(scene)
  const contact = new T.Mesh(new T.PlaneGeometry(1.02,1.02).rotateX(-Math.PI / 2),new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,map:painted(64,64,c => {
      const gradient = c.createRadialGradient(32,32,0,32,32,32)
      gradient.addColorStop(0,'#120e0bbd')
      gradient.addColorStop(.58,'#150c0a87')
      gradient.addColorStop(1,'#100b0900')
      c.fillStyle = gradient
      c.fillRect(0,0,64,64)
    }),
  }))
  const people = new T.Group()
  const ray = new T.Raycaster()
  scene.add(people)
  const slots = Array.from({ length:64 },(_,i) => {
    const x = i % 8 - 3.5,z = Math.floor(i / 8) - 3.5
    const shadow = contact.clone()
    shadow.position.set(x + .014,.012,z)
    shadow.visible = false
    scene.add(shadow)
    return { x,z,shadow }
  })
  let models, current, previous, dirty = true
  function clear() {
    people.clear()
    for (const slot of slots) {
      slot.piece = null
      slot.shadow.visible = false
    }
    models?.dispose()
  }
  function redraw() {
    if (!previous || !canvas.clientWidth) return
    const pixels = Math.min(1400, Math.round(canvas.clientWidth * Math.min(devicePixelRatio,2)))
    if (canvas.width !== pixels) renderer.setSize(pixels,pixels,false)
    renderer.render(scene,camera)
  }
  function render({ view,men,design,size,coordinates,flip }) {
    if (design !== current) {
      clear()
      models = pieceSet(design)
      current = design
      dirty = true
    }
    if (previous?.men !== men || previous?.size !== size || dirty) {
      slots.forEach((slot,i) => {
        const key = men[i * 2] === '-' ? null : men.slice(i * 2,i * 2 + 2)
        if (slot.piece?.name !== key) {
          if (slot.piece)people.remove(slot.piece)
          slot.piece = key ? models.make(key[1],key[0]) : null
          slot.shadow.visible = !!key
          if (slot.piece) {
            slot.piece.position.set(slot.x,.015,slot.z)
            slot.piece.traverse(obj => { if (obj.isMesh)obj.userData.index = i })
            people.add(slot.piece)
          }
        }
        if (slot.piece) {
          slot.piece.scale.multiplyScalar((size / 96) / (slot.piece.userData.scale || 1))
          slot.piece.userData.scale = size / 96
        }
        slot.shadow.scale.setScalar(size / 96)
      })
      renderer.shadowMap.needsUpdate = true
      dirty = false
    } else if (previous?.view === view && previous.coordinates === coordinates && previous.flip === flip) return
    previous = { view,men,size,coordinates,flip }
    labels.visible = coordinates
    labels.rotation.y = flip ? Math.PI : 0
    const { width,shift,offset,eye } = view
    Object.assign(camera,{
      left:width * (-.5 - shift), right:width * (.5 - shift),
      top:width * (.5 + offset), bottom:width * (offset - .5),
    })
    camera.position.fromArray(eye).multiplyScalar(20)
    camera.lookAt(0,0,0)
    camera.updateProjectionMatrix()
    redraw()
  }
  // A lost GPU context or a failed render should leave the 2.5D board usable.
  function guarded(draw) {
    return (...args) => {
      try {
        draw(...args)
      } catch (error) {
        console.warn('3D board rendering failed',error)
        unavailable()
      }
    }
  }
  const resize = new ResizeObserver(guarded(redraw))
  resize.observe(canvas)
  return {
    render:guarded(render),
    hit(rect,x,y) {
      ray.setFromCamera({ x:(x - rect.left) * 2 / rect.width - 1,y:1 - (y - rect.top) * 2 / rect.height },camera)
      return ray.intersectObjects(people.children,true)[0]?.object.userData.index
    },
    dispose() {
      resize.disconnect()
      clear()
      scene.traverse(o => o.shadow?.dispose())
      release(scene)
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
