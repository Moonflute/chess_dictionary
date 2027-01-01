import * as T from 'three'
import { carve, painted, randomStream, release } from '../world/models.js'
const tau = Math.PI * 2
export function studio(scene) {
  scene.add(new T.HemisphereLight(0xfff8ee,0xb3a497,1.43))
  const key = new T.DirectionalLight(0xfff5df,2.15)
  key.position.set(-4.8,8,4)
  key.castShadow = true
  Object.assign(key.shadow.camera,{ left:-6.1,right:6.1,top:6.1,bottom:-6.1,near:.1,far:24 })
  key.shadow.mapSize.set(1024,1024)
  key.shadow.normalBias = .012
  key.shadow.bias = -.00035
  key.shadow.intensity = .50
  key.shadow.radius = 3.2
  const rim = new T.DirectionalLight(0xe4edff,2.05)
  rim.position.set(3,3,-5)
  const fill = new T.DirectionalLight(0xffedd9,.36)
  fill.position.set(4,1.8,6)
  scene.add(key,rim,fill)
}

function paint(color, shininess = 37, specular = 0x383634) {
  return new T.MeshPhongMaterial({ color, shininess, specular })
}
function add(g,geo,mat,x,y,z) {
  const m = new T.Mesh(geo,mat)
  m.position.set(x,y,z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}
function tools(g) {
  function drum(mat,b,t,y,h,side = 32,x = 0,z = 0) {
    const o = add(g,new T.CylinderGeometry(t,b,h,side),mat,x,y + h / 2,z)
    o.rotation.y = Math.PI / side
    return o
  }
  function cube(mat,w,h,d,x,y,z) { return add(g,new T.BoxGeometry(w,h,d),mat,x,y,z) }
  function sphere(mat,x,y,z,r,h = r,d = r) {
    const s = add(g,new T.SphereGeometry(1,30,20),mat,x,y,z)
    s.scale.set(r,h,d)
    return s
  }
  function profile(mat,pts,d,b = .012,z = 0) {
    const shape = new T.Shape(pts.map(([x,y]) => new T.Vector2(x,y)))
    const gm = new T.ExtrudeGeometry(shape,{ depth:d,bevelEnabled:true,bevelThickness:b,bevelSize:b,bevelSegments:2 })
    return add(g,gm,mat,0,0,z - d / 2)
  }
  function ring(mat,y,r,t = .02) {
    return add(g,new T.TorusGeometry(r,t,12,36).rotateX(Math.PI / 2),mat,0,y,0)
  }
  return { drum,cube,sphere,profile,ring }
}
function prism(type,white) {
  const g = new T.Group(),{ drum,cube,sphere,profile } = tools(g)
  const a = paint(white ? 0xf8f1d8 : 0x103e44,28,0x303738)
  const b = paint(white ? 0xdcb06f : 0x4e9b90,18,0x222222)
  const brass = paint(0xd5963c,19,0xccc49a)
  const ink = paint(0x172627)
  const r = type === 'p' ? .3 : .38
  drum(a,r * .96,r,0,.081,6)
  drum(b,r,r,.081,.028,6)
  drum(a,r,r * .72,.109,.108,6)
  if (type === 'p') {
    drum(a,.20,.108,.20,.16,6)
    drum(b,.105,.183,.36,.128,6)
    drum(a,.183,.074,.488,.168,6)
  } else if (type === 'r') {
    cube(a,.438,.39,.438,0,.402,0)
    cube(b,.517,.07,.517,0,.587,0)
    cube(a,.538,.085,.538,0,.652,0)
    for (const i of [-1,1]) for (const j of [-1,1])cube(a,.166,.175,.166,.187 * i,.76,.187 * j)
    for (const j of [-1,1])cube(b,.056,.214,.023,0,.37,j * .22)
  } else if (type === 'n') {
    const s = profile(a,[[-.24,.21],[.026,.561],[.046,.69],[-.22,.54],[-.375,.62],[-.332,.729],[-.152,.937],[-.164,1.079],[.096,.967],[.232,.757],[.277,.211]],.244,.016)
    for (const f of [1,-1]) {
      profile(b,[[.073,.957],[.25,.766],[.325,.317],[.17,.525]],.011,.003,f * .143)
      sphere(ink,-.115,.819,f * .147,.032)
      profile(b,[[-.315,.64],[-.25,.59],[-.19,.62],[-.23,.655]],.01,.003,f * .143)
    }
    s.castShadow = true
  } else if (type === 'b') {
    drum(a,.22,.104,.19,.314,6)
    drum(b,.207,.207,.43,.052,6)
    profile(a,[[0,.454],[-.215,.718],[-.176,.84],[.015,1.096],[.083,.989],[-.092,.686],[.151,.897],[.227,.745]],.24,.01)
    for (const s of [-1,1])profile(b,[[-.011,.475],[.204,.733],[.155,.833]],.01,.002,.132 * s)
  } else if (type === 'q') {
    drum(a,.27,.116,.18,.38,7)
    drum(b,.202,.202,.54,.052,7)
    drum(a,.193,.28,.592,.203,7)
    for (let i = 0;i < 7;i++) {
      const tooth = drum(a,.122,.015,.766,.3,4)
      const angle = i * tau / 7,rad = .237
      tooth.position.set(rad * Math.sin(angle),.911,rad * Math.cos(angle))
      tooth.rotation.order = 'YXZ'
      tooth.rotation.y = angle
      tooth.rotation.x = .31
    }
    drum(b,.245,.253,.713,.047,7)
  } else {
    drum(a,.26,.153,.172,.37,6)
    drum(a,.153,.236,.54,.157,6)
    drum(b,.238,.241,.672,.05,6)
    profile(a,[[-.078,.702],[.078,.702],[.078,.856],[.235,.856],[.235,.986],[.078,.986],[.078,1.15],[-.078,1.15],[-.078,.986],[-.235,.986],[-.235,.856],[-.078,.856]],.166,.012)
    for (const z of [-.102,.102])cube(brass,.077,.077,.018,0,.922,z).rotation.z = .785
  }
  return g
}
function toy(type,white) {
  const g = new T.Group(),{ drum,cube,sphere,ring,profile } = tools(g)
  const a = paint(white ? 0xffefd6 : 0x322543,50,0x433d4b)
  const b = paint(white ? 0xe27042 : 0x8063b7,39,0x392e47)
  const ac = paint(white ? 0xffad35 : 0xafa4fe,25,0x6a5766)
  const eye = paint(white ? 0x291c26 : 0xfff5e8)
  const blush = paint(0xf68675)
  const y = type === 'p' ? .456 : .508
  sphere(a,0,.225,0,.349,.218,.317)
  ring(b,.138,.29,.041)
  sphere(a,0,y,0,.313,.286,.302)
  if (type === 'n') {
    sphere(a,0,.645,-.028,.305,.324,.29)
    sphere(a,0,.59,.189,.282,.172,.227)
    for (const s of [-1,1]) {
      sphere(a,.177 * s,.87,-.047,.082,.18,.075).rotation.z = -s * .25
      sphere(b,.176 * s,.897,.001,.046,.106,.036).rotation.z = -s * .25
      sphere(eye,.129 * s,.726,.23,.037,.055,.023)
      sphere(b,.094 * s,.61,.406,.021)
    }
    for (let j = 0;j < 6;j++)sphere(b,0,.456 + .103 * j,-.268 + .016 * j,.12,.122,.126)
    sphere(b,-.036,.917,.084,.147,.089,.128).rotation.z = .24
    sphere(b,-.142,.872,.108,.096,.076,.068)
    g.rotation.y = white ? -.67 : .67
    return g
  }
  for (const s of [-1,1]) {
    sphere(eye,s * .11,y + .011,.282,.032,.052,.023)
    sphere(blush,s * .19,y - .047,.238,.042,.021,.022)
  }
  if (type === 'p') {
    ring(b,.281,.241,.04)
    sphere(a,0,.657,-.012,.14,.106,.14)
  } else if (type === 'r') {
    drum(b,.293,.302,.664,.115)
    ring(b,.678,.284,.029)
    for (let j = 0;j < 6;j++) {
      const an = tau / 6 * j
      const x = Math.sin(an) * .213,z = Math.cos(an) * .213
      cube(b,.15,.122,.14,x,.803,z).rotation.y = an
      sphere(b,x,.841,z,.084,.063,.084)
    }
  } else if (type === 'b') {
    ring(b,.69,.267,.045)
    drum(b,.274,.029,.7,.38)
    sphere(ac,0,1.085,0,.057)
    for (const side of [-1,1]) {
      const line = new T.CatmullRomCurve3([[-.115,.756,.211],[-.033,.847,.189],[.031,.907,.145],[.089,.966,.065]].map(([x,y,z]) => new T.Vector3(x,y,z * side)))
      add(g,new T.TubeGeometry(line,10,.023,8,false),a,0,0,0)
    }
  } else if (type === 'q') {
    drum(ac,.203,.272,.68,.151)
    ring(ac,.711,.209,.039)
    for (let j = 0;j < 5;j++) {
      const an = j * tau / 5,x = Math.sin(an),z = Math.cos(an)
      drum(ac,.118,.027,.768,.184,12,x * .209,z * .209)
      sphere(ac,x * .209,.974,z * .209,.049)
    }
    sphere(b,0,.814,.277,.044)
  } else {
    sphere(b,0,.751,0,.238,.161,.229)
    ring(ac,.685,.232,.026)
    profile(ac,[[-.057,.854],[-.057,.953],[-.165,.953],[-.165,1.021],[-.057,1.021],[-.057,1.127],[.057,1.127],[.057,1.021],[.165,1.021],[.165,.953],[.057,.953],[.057,.854]],.09,.016)
  }
  if (type === 'p')g.scale.setScalar(.82)
  return g
}
// Use the lathe profiles of the opening explorer for the club set only.
function club(type, white) {
  const group = new T.Group()
  const [body, detail] = carve(type)
  add(group, body, paint(white ? 0xffefd1 : 0x1f2633, 44, 0x525660), 0,0,0)
  add(group, detail, paint(0xd9973b, 28, 0xbaa46b), 0,0,0)
  group.scale.set(1.09,.77,1.09)
  return group
}

function grain(wood, white) {
  const rng = randomStream(473)
  const mat = paint(white ? 0xfffbf5 : wood ? 0x854732 : 0x33333a, wood ? 27 : 48, wood ? 0x342215 : 0x5f5856)
  mat.map = painted(256,256,(ctx,w,h) => {
    const img = ctx.createImageData(w,h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = Math.sin(x * .048 + Math.sin(y * .056) * 1.6) + Math.cos(y * .072 - x * .04)
        const swirls = v + .21 * Math.cos(x * .21 + y * .082) + .04 * Math.sin(y * .43 - x * .51)
        const seam = Math.abs(Math.sin(swirls * 1.8 + (x + y * .52) * .048))
        const t = wood ? .82 + .13 * Math.sin(y * .74 + swirls * 2) + .09 * Math.cos(y * .23 + x * .05 + v) :
          .82 + .12 * v + (white ? -.62 : 1.1) * Math.exp(-seam * 13)
        const i = (y * w + x) * 4, value = 250 * t + (rng() - .5) * 14
        img.data[i] = value
        img.data[i + 1] = value * (wood && white ? .8 : 1)
        img.data[i + 2] = value * (wood && white ? .53 : 1)
        img.data[i + 3] = 255
      }
    }
    ctx.putImageData(img,0,0)
  })
  mat.map.wrapS = mat.map.wrapT = T.RepeatWrapping
  return mat
}

function turned(type, white, wood, mat) {
  const g = new T.Group()
  const { ring,drum,cube,sphere,profile } = tools(g)
  const accent = paint(wood ? (white ? 0x864c24 : 0xdec093) : 0xbe934c, 25,0x79664b)
  const h = { p:.48,r:.64,n:.32,b:.76,q:.82,k:.88 }[type]
  const r = type === 'r'
  const points = wood
    ? [[0,0],[.34,0],[.36,.052],[.33,.081],[.32,.125],[.25,.168],[.24,.187],
      [.21,.219],[r ? .198 : .14,h * .69],[r ? .2 : .099,h - .065],[.193,h - .017],[.206,h],[0,h]]
    : [[0,0],[.35,0],[.35,.111],[.31,.128],[.31,.174],[.2,.183],[.19,.22],[.144,h - .07],
      [.236,h - .065],[.236,h],[0,h]]
  add(g,new T.LatheGeometry(points.map(([x,y]) => new T.Vector2(x,y)),48),mat,0,0,0)
  ring(mat,h,.192,.031)
  ring(accent,wood ? .083 : .119,.322,.016)
  if (wood) ring(mat,.158,.253,.031)
  else {
    for (let i = 0;i < 12;i++) {
      const a = i * tau / 12
      drum(mat,.026,.022,.2,h - .225,10,.154 * Math.sin(a),.154 * Math.cos(a))
    }
  }
  if (type === 'p') sphere(mat,0,h + .161,0,.215)
  if (type === 'n') {
    profile(mat,[[-.19,.306],[.018,.564],[.024,.675],[-.25,.556],[-.366,.603],
      [-.36,.697],[-.149,.915],[-.14,1.055],[-.031,.981],[.071,.978],[.211,.838],[.276,.624],[.203,.306]],.188,.04)
    sphere(mat,.091,.748,0,.157,.207,.152)
    for (const s of [-1,1]) {
      sphere(accent,-.108,.824,.137 * s,.039)
      const mane = new T.CatmullRomCurve3([[.024,.98],[.186,.872],[.257,.712],[.239,.56]].map(([x,y]) => new T.Vector3(x,y,s * .091)))
      add(g,new T.TubeGeometry(mane,12,.026,6,false),accent,0,0,0)
    }
  }
  if (r) {
    drum(mat,.194,.302,h,.085)
    drum(mat,.3,.3,h + .082,.08)
    for (let i = 0;i < 6;i++) {
      const a = i * tau / 6
      cube(mat,.157,.148,.106,.24 * Math.sin(a),h + .204,.24 * Math.cos(a)).rotation.y = a
    }
  }
  if (type === 'b') {
    sphere(mat,0,h + .135,0,.165,.199,.165)
    drum(mat,.144,0,h + .232,.173)
    sphere(mat,0,h + .391,0,.048)
    ring(accent,h + .166,.168,.022).rotation.z = .78
  }
  if (type === 'k') {
    sphere(mat,0,h + .082,0,.194,.12,.194)
    cube(mat,.088,.286,.094,0,h + .254,0)
    cube(mat,.289,.085,.093,0,h + .292,0)
    ring(accent,h + .075,.187)
  }
  if (type === 'q') {
    drum(mat,.155,.265,h,.2)
    sphere(mat,0,h + .147,0,.144,.183,.144)
    for (let i = 0;i < 8;i++) {
      const a = i * tau / 8
      sphere(mat,.229 * Math.sin(a),h + .205,.229 * Math.cos(a),.049,.094,.049)
    }
    sphere(accent,0,h + .342,0,.046)
  }
  // Project grain in object space across the join between the plinth and figure.
  g.updateMatrixWorld()
  g.traverse(m => {
    if (m.material !== mat) return
    const { position,uv } = m.geometry.attributes, v = new T.Vector3()
    for (let i = 0;i < position.count;i++) {
      v.fromBufferAttribute(position,i).applyMatrix4(m.matrixWorld)
      uv.setXY(i,.5 + v.x + v.z * .38,.045 + v.y * .68)
    }
  })
  if (type === 'p')g.scale.setScalar(.84)
  return g
}

function crystal(type, white) {
  const g = new T.Group()
  const { drum,profile,sphere } = tools(g)
  const mat = paint(white ? 0x86e3ff : 0x522686, 12, 0xa9eafa)
  mat.flatShading = true
  mat.transparent = true
  mat.opacity = white ? .76 : .86
  mat.side = T.DoubleSide
  const polished = paint(white ? 0x2e81a2 : 0x24104e, 24, 0x98e7fa)
  const glint = paint(white ? 0xebfeff : 0xc195ff)
  const h = { p:.41,r:.61,n:.28,b:.66,q:.656,k:.767 }[type]
  drum(polished,.342,.376,0,.063,8)
  drum(mat,.376,.241,.063,.12,8)
  drum(mat,.234,.101,.182,h - .182,6)
  drum(polished,.147,.204,h - .036,.073,6)
  if (type === 'k') {
    drum(mat,.208,.239,h,.13,6)
    profile(mat,[[-.054,.85],[.054,.85],[.054,.991],[.183,.991],[.183,1.095],[.054,1.095],[.054,1.25],
      [-.054,1.25],[-.054,1.095],[-.183,1.095],[-.183,.991],[-.054,.991]],.119,.023)
  } else if (type === 'n') {
    profile(mat,[[-.239,.259],[.036,.612],[-.289,.522],[-.386,.711],[-.106,.91],[-.078,1.1],
      [.24,.891],[.337,.6],[.118,.259]],.225,.027)
    for (const s of [-1,1]) {
      profile(polished,[[.107,.975],[.25,.86],[.312,.619],[.188,.668]],.01,.003,s * .144)
      sphere(glint,-.082,.809,s * .152,.038)
    }
  } else if (type === 'r' || type === 'q') {
    drum(mat,.193,.266,h,.122,6)
    for (let i = 0;i < 6;i++) {
      const a = tau * i / 6
      const gem = drum(mat,.108,type === 'r' ? .09 : .001,h + .053,type === 'r' ? .245 : .438,4,.229 * Math.sin(a),.229 * Math.cos(a))
      gem.rotation.order = 'YXZ'
      gem.rotation.y = a
      gem.rotation.x = type === 'q' ? .24 : 0
    }
    if (type === 'q')drum(polished,.103,.005,h,.333,6)
  } else {
    const bishop = type === 'b'
    const gem = add(g,new T.OctahedronGeometry(.224),mat,0,h + (bishop ? .21 : .139),0)
    gem.scale.y = bishop ? 1.47 : 1
    if (bishop) tools(g).ring(polished,h + .218,.174,.023).rotation.z = .79
  }
  if (type === 'p')g.scale.setScalar(.85)
  return g
}

function knightOrder(type,white) {
  const g = new T.Group()
  const { drum,ring,cube,profile,sphere } = tools(g)
  const plate = paint(white ? 0xeae3c6 : 0x233549,38,0x8f949b)
  const silk = paint(white ? 0xb52025 : 0x1a67ae)
  const gold = paint(0xeaab45,26,0x916926)
  const dark = paint(0x151420)
  drum(plate,.367,.321,0,.124,12)
  ring(gold,.077,.342)
  drum(silk,.319,.195,.113,.359,12)
  if (type === 'r') {
    drum(plate,.286,.244,.13,.523,12)
    drum(gold,.246,.32,.575,.092,12)
    drum(plate,.317,.317,.665,.099,12)
    for (let i = 0;i < 7;i++) {
      const a = i * tau / 7
      cube(plate,.152,.142,.122,.258 * Math.sin(a),.813,.258 * Math.cos(a)).rotation.y = a
    }
  } else if (type === 'n') {
    profile(plate,[[-.244,.324],[.018,.642],[-.315,.532],[-.375,.678],[-.142,.91],
      [-.144,1.025],[.053,.982],[.26,.73],[.29,.32]],.235,.025)
    for (let i = 0;i < 6;i++)sphere(silk,.055 + .048 * i,1.02 - .015 * i * i,0,.091,.139,.109)
    for (const s of [-1,1]) {
      profile(gold,[[-.207,.87],[-.145,.942],[.03,.94],[-.093,.737]],.014,.008,s * .143)
      sphere(dark,-.111,.841,s * .16,.036)
    }
  } else {
    const top = type === 'p' ? .477 : .651
    sphere(plate,0,top,0,.255,.291,.246)
    ring(gold,top - .198,.225,.03)
    drum(dark,.263,.25,top - .02,.055)
    for (const z of [-.255,.255])cube(gold,.047,.156,.038,0,top - .009,z)
    if (type === 'p')ring(silk,top + .089,.235,.034)
    if (type === 'k') {
      ring(gold,.85,.214,.044)
      cube(gold,.071,.298,.074,0,1.047,0)
      cube(gold,.274,.071,.074,0,1.087,0)
    }
    if (type === 'q') {
      drum(gold,.197,.252,.813,.155)
      for (let i = 0;i < 7;i++) {
        const a = i * tau / 7
        drum(gold,.097,.009,.936,.211,6,.207 * Math.sin(a),.207 * Math.cos(a))
      }
    }
    if (type === 'b') {
      drum(silk,.257,.026,.786,.39,10)
      ring(gold,.797,.232)
      ring(gold,.967,.16,.027).rotation.z = .66
    }
  }
  if (type !== 'n') for (const s of [-1,1]) {
    profile(gold,[[0,.148],[-.143,.252],[-.148,.408],[.148,.408],[.143,.252]],.023,.008,s * .279)
    profile(silk,[[0,.18],[-.118,.264],[-.118,.385],[.118,.385],[.118,.264]],.014,.003,s * .3)
    cube(gold,.029,.146,.012,0,.297,.313 * s)
    cube(gold,.13,.027,.012,0,.321,.313 * s)
  }
  if (type === 'p')g.scale.setScalar(.79)
  return g
}

const sculpts = { club, prism, toy, crystal, knights:knightOrder }

// Each board owns one set of twelve templates. Visible duplicates share meshes.
export function pieceSet(set) {
  const root = new T.Group()
  // Marble and wood only need one generated texture per side.
  const finishes = {}
  function build(type,color) {
    const white = color === 'w'
    if (set !== 'marble' && set !== 'staunton') return sculpts[set](type,white)
    const wood = set === 'staunton'
    finishes[color] ??= grain(wood,white)
    return turned(type,white,wood,finishes[color])
  }
  return {
    make(type,color) {
      const id = color + type
      let shape = root.getObjectByName(id)
      if (!shape) {
        shape = build(type,color)
        if (type === 'n' && set !== 'toy')shape.rotation.y = color === 'w' ? -.24 : Math.PI - .24
        shape.name = id
        root.add(shape)
      }
      return shape.clone()
    },
    dispose:() => release(root),
  }
}
