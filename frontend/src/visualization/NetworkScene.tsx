import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { useShallow } from 'zustand/react/shallow'
import { frameAt } from '../animations/schedule'
import { MODEL } from '../services/models'
import { useStore } from '../services/store'
import { chosen, guesses, label as tokenLabel, type Trace } from '../services/trace'
import { angle, blockDepth, blockSizes, buildLayout, D_EMBED, D_END, OFF, point, RADIUS, rowZ, shownPositions, values, type Layout } from './layout'
import { currentPicture } from './picture'
import { detailBlock, followDepth } from './view'

/** Playback runs on the GPU from these uniforms. Recorded values are uploaded once per pass. */
const makeUniforms = () => ({
  uFront: { value: -1 }, uLast: { value: 0 }, uRows: { value: 1 }, uDetail: { value: -9 }, uOpen: { value: 0 },
  uHead: { value: -1 }, uRow: { value: -1 }, uPick: { value: -1 }, uHover: { value: -9 },
})
type U = ReturnType<typeof makeUniforms>
const FOV = 35
const VIEW = 2 * Math.tan((FOV * Math.PI) / 360)

const COMMON = /* glsl */ `
  uniform float uFront, uLast, uRows, uDetail, uOpen;
  const vec3 BLUE = vec3(.22, .74, .94), WARM = vec3(.96, .62, .33);
  float glow(float depth, float row) {
    if (uLast > .5 && row < uRows - 1.5) return 0.;
    float d = uFront - depth;
    return d < 0. ? exp(-d * d * 30.) : exp(-d * d * .9);
  }
  float passed(float depth) { return step(depth, uFront); }
`
// Units inside a block are drawn only for the block in detail. Everything else is a clean shape.
const nodeVert = /* glsl */ `
  attribute vec4 aData; attribute float aValue; // depth, row, layer, id
  varying vec3 vN; varying vec4 vData; varying float vValue;
  ${COMMON}
  void main() {
    vData = aData; vValue = aValue; vN = normalize(mat3(modelMatrix) * normal);
    float inside = step(-.5, aData.z) * step(aData.z, ${MODEL.layers - 0.5});
    float show = 1. - inside * step(.5, abs(aData.z - uDetail));
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * show * mix(1., .4 + .75 * aValue, max(passed(aData.x), uOpen)), 1.);
  }`
const nodeFrag = /* glsl */ `
  varying vec3 vN; varying vec4 vData; varying float vValue; uniform float uPick;
  ${COMMON}
  void main() {
    float light = .62 + .38 * max(0., dot(vN, normalize(vec3(.3, .9, .5))));
    vec3 c = mix(vec3(.2, .23, .26), mix(vec3(.3, .34, .37), vec3(.95, .97, .98), vValue), max(passed(vData.x), uOpen));
    c = mix(c, BLUE, glow(vData.x, vData.y) * .8) * light;
    if (abs(vData.w - uPick) < .5) c = vec3(1.);
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`
const lineVert = /* glsl */ `
  attribute vec4 aInfo; attribute float aValue; // layer, row, head, depth
  varying vec4 vInfo; varying float vValue;
  ${COMMON}
  void main() {
    vInfo = aInfo; vValue = aValue;
    bool hide = aInfo.z > -1.5 && abs(aInfo.x - uDetail) > .5;
    gl_Position = hide ? vec4(2., 2., 2., 1.) : projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`
const lineFrag = /* glsl */ `
  varying vec4 vInfo; varying float vValue; uniform float uHead, uRow;
  ${COMMON}
  void main() {
    float g = glow(vInfo.w, vInfo.y), p = max(passed(vInfo.w), uOpen);
    vec3 c = vec3(.62, .69, .74);
    float a;
    if (vInfo.z > -.5) {
      bool on = (uHead < 0. || abs(vInfo.z - uHead) < .5) && (uRow < 0. || abs(vInfo.y - uRow) < .5);
      a = on ? p * sqrt(vValue) * .8 : .015;
      c = BLUE;
    } else if (vInfo.z > -1.5) { a = .05 + p * .12 + g * .3; }
    else { a = .16 + p * .22 + g * .6; c = mix(c, BLUE, g); }
    gl_FragColor = vec4(c, a);
    #include <colorspace_fragment>
  }`
const slabVert = /* glsl */ `
  attribute vec3 aSlab; attribute float aSize; // depth, 0 attention or 1 feed-forward, block
  varying vec2 vUv; varying vec3 vSlab; varying float vSize; varying vec3 vN;
  ${COMMON}
  void main() {
    vUv = uv; vSlab = aSlab; vSize = aSize; vN = normalize(mat3(modelMatrix * instanceMatrix) * normal);
    float grown = max(uOpen, smoothstep(-.15, .5, uFront - aSlab.x));
    vec3 q = position; q.y *= mix(.5, .45 + 2.7 * aSize, grown);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(q, 1.);
  }`
const slabFrag = /* glsl */ `
  varying vec2 vUv; varying vec3 vSlab; varying float vSize; varying vec3 vN; uniform float uHover;
  ${COMMON}
  void main() {
    float p = max(passed(vSlab.x), uOpen), d = uFront - vSlab.x;
    float g = uOpen > .5 ? 0. : exp(-d * d * 1.6);
    vec2 e = min(vUv, 1. - vUv) / fwidth(vUv);
    float edge = 1. - smoothstep(.6, 1.8, min(e.x, e.y));
    vec3 hue = mix(BLUE, WARM, vSlab.y);
    vec3 c = mix(vec3(.42, .48, .53), hue, p);
    float light = .7 + .3 * abs(vN.y);
    float fill = mix(.05, .16 + .42 * vSize, p) + g * .35;
    if (abs(vSlab.z - uDetail) < .5) { fill *= .12; edge *= .7; }
    else if (uOpen > .5) { fill *= .35; edge *= .4; }
    if (abs(vSlab.z - uHover) < .5) fill += .25;
    gl_FragColor = vec4(mix(c, vec3(1.), g * .35) * light, max(fill, edge * mix(.3, .95, p)));
    #include <colorspace_fragment>
  }`

/** Two plates per block, attention then feed-forward. Height is how much that step changed the tokens. */
function Slabs({ rows, uniforms, trace, pass, interactive }: { rows: number; uniforms: U; trace: Trace | null; pass: number; interactive: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { invalidate, gl } = useThree()
  const n = MODEL.layers * 2
  const box = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1)
    const d = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) d.set([blockDepth(i >> 1) + (i % 2 ? OFF.ffn : OFF.attn), i % 2, i >> 1], i * 3)
    g.setAttribute('aSlab', new THREE.InstancedBufferAttribute(d, 3))
    g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(n).fill(0.35), 1))
    return g
  }, [n])
  const material = useMemo(() => new THREE.ShaderMaterial({ vertexShader: slabVert, fragmentShader: slabFrag, uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide }), [uniforms])
  useEffect(() => () => { box.dispose(); material.dispose() }, [box, material])
  useEffect(() => {
    const o = new THREE.Object3D()
    for (let i = 0; i < n; i++) {
      const d = blockDepth(i >> 1) + (i % 2 ? OFF.ffn : OFF.attn)
      o.position.set(...point(d))
      o.rotation.y = -angle(d)
      o.scale.set(0.42, 1, rows * 0.6 + 0.7)
      o.updateMatrix()
      mesh.current!.setMatrixAt(i, o.matrix)
    }
    mesh.current!.instanceMatrix.needsUpdate = true
    mesh.current!.computeBoundingSphere()
    invalidate()
  }, [n, rows, invalidate])
  useEffect(() => {
    if (!trace?.passes[pass]) return
    const a = box.getAttribute('aSize') as THREE.BufferAttribute
    ;(a.array as Float32Array).set(blockSizes(trace, pass))
    a.needsUpdate = true
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [box, trace?.id, pass, invalidate, !!trace?.passes[pass]])
  const hover = (l: number) => { uniforms.uHover.value = l; gl.domElement.style.cursor = l < 0 ? '' : 'pointer'; invalidate() }
  return (
    <instancedMesh ref={mesh} args={[box, material, n]} renderOrder={1}
      {...(interactive ? {
        onPointerMove: (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); hover((e.instanceId ?? -18) >> 1) },
        onPointerOut: () => hover(-9),
        onClick: (e: ThreeEvent<MouseEvent>) => { if (e.delta < 6 && e.instanceId !== undefined && useStore.getState().block !== e.instanceId >> 1) { e.stopPropagation(); useStore.getState().openBlock(e.instanceId >> 1) } },
      } : {})} />
  )
}

function Net({ layout, uniforms, trace, pass, interactive }: { layout: Layout; uniforms: U; trace: Trace | null; pass: number; interactive: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { invalidate, gl } = useThree()

  const box = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1)
    const d = new Float32Array(layout.nodes.length * 4)
    layout.nodes.forEach((n, i) => d.set([n.depth, n.row, n.layer, i], i * 4))
    g.setAttribute('aData', new THREE.InstancedBufferAttribute(d, 4))
    g.setAttribute('aValue', new THREE.InstancedBufferAttribute(new Float32Array(layout.nodes.length).fill(0.5), 1))
    return g
  }, [layout])
  const lines = useMemo(() => {
    const n = layout.edges.length
    const g = new THREE.BufferGeometry()
    const p = new Float32Array(n * 6)
    const info = new Float32Array(n * 8)
    layout.edges.forEach((e, i) => {
      p.set([...e.a, ...e.b], i * 6)
      info.set([e.layer, e.row, e.head, e.da, e.layer, e.row, e.head, e.db], i * 8)
    })
    g.setAttribute('position', new THREE.BufferAttribute(p, 3))
    g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4))
    g.setAttribute('aValue', new THREE.BufferAttribute(new Float32Array(n * 2).fill(0.1), 1))
    return g
  }, [layout])
  const mats = useMemo(() => ({
    node: new THREE.ShaderMaterial({ vertexShader: nodeVert, fragmentShader: nodeFrag, uniforms }),
    line: new THREE.ShaderMaterial({ vertexShader: lineVert, fragmentShader: lineFrag, uniforms, transparent: true, depthWrite: false }),
  }), [uniforms])
  useEffect(() => () => { box.dispose(); lines.dispose() }, [box, lines])
  useEffect(() => () => { mats.node.dispose(); mats.line.dispose() }, [mats])

  useEffect(() => {
    const m = new THREE.Matrix4()
    layout.nodes.forEach((n, i) => mesh.current!.setMatrixAt(i, m.makeScale(n.size, n.size, n.size).setPosition(n.x, n.y, n.z)))
    mesh.current!.instanceMatrix.needsUpdate = true
    mesh.current!.computeBoundingSphere()
    invalidate()
  }, [layout, invalidate])

  // Passes only ever get appended, so (run, pass) identifies the values.
  const run = trace?.id
  useEffect(() => {
    if (!trace?.passes[pass]) return
    const v = values(layout, trace, pass)
    const node = box.getAttribute('aValue') as THREE.BufferAttribute
    ;(node.array as Float32Array).set(v.node)
    node.needsUpdate = true
    const line = lines.getAttribute('aValue') as THREE.BufferAttribute
    v.edge.forEach((w, i) => { line.array[i * 2] = w; line.array[i * 2 + 1] = w })
    line.needsUpdate = true
    invalidate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout, box, lines, run, pass, invalidate, !!trace?.passes[pass]])

  const hover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    uniforms.uPick.value = e.instanceId ?? -1
    gl.domElement.style.cursor = 'pointer'
    invalidate()
  }
  const leave = () => { uniforms.uPick.value = -1; gl.domElement.style.cursor = ''; invalidate() }
  const click = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation()
    if (e.delta > 5 || e.instanceId === undefined) return
    const n = layout.nodes[e.instanceId]
    const s = useStore.getState()
    if (n.layer >= 0 && n.layer < MODEL.layers) s.openBlock(n.layer, n.kind === 'head' ? n.unit : null, trace?.passes[pass] ? shownPositions(trace, pass)[n.row] : null)
    else s.goTo(n.kind === 'token' ? 'tokens' : n.kind === 'embedding' ? 'embeddings' : 'prediction')
  }
  return (
    <>
      <lineSegments geometry={lines} material={mats.line} />
      <instancedMesh key={layout.nodes.length} ref={mesh} args={[box, mats.node, layout.nodes.length]}
        {...(interactive ? { onPointerMove: hover, onPointerOut: leave, onClick: click } : {})} />
    </>
  )
}

/** Copies playback state into the uniforms and asks for a frame only when the store changes. */
function Playback({ uniforms, rows }: { uniforms: U; rows: number }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const sync = () => {
      const s = useStore.getState()
      const f = s.trace && s.segments.length ? frameAt(s.playhead, s.segments, s.trace) : null
      uniforms.uFront.value = f?.front ?? -1
      uniforms.uLast.value = f?.stage === 'prediction' && f.pass > 0 ? 1 : 0
      uniforms.uRows.value = rows
      uniforms.uDetail.value = detailBlock(s) ?? -9
      uniforms.uOpen.value = s.block !== null && s.trace ? 1 : 0
      uniforms.uHead.value = s.head ?? -1
      uniforms.uRow.value = s.trace && f && s.pos !== null ? shownPositions(s.trace, f.pass).indexOf(s.pos) : -1
      invalidate()
    }
    sync()
    return useStore.subscribe(sync)
  }, [uniforms, rows, invalidate])
  return null
}

/** Camera for the whole arc. `turn` swings it sideways. */
function wholeView(aspect: number, turn = 0): [THREE.Vector3, THREE.Vector3] {
  const dist = Math.max((RADIUS * 2 + 7) * 1.32 / (VIEW * aspect), 21 / VIEW)
  const t = new THREE.Vector3(0, 0.6, -RADIUS * 0.42)
  return [t.clone().add(new THREE.Vector3(Math.sin(turn) * 0.84, 0.54, Math.cos(turn) * 0.84).multiplyScalar(dist)), t]
}

/** Travels with the signal from inside the arc, then pulls back to show the whole model. */
function CameraRig() {
  const { camera, invalidate } = useThree()
  const controls = useRef<any>(null)
  const settled = useRef(false)
  const size = useThree((s) => s.size)
  useEffect(() => useStore.subscribe(() => { settled.current = false }), [])
  useEffect(() => { settled.current = false; invalidate() }, [size, invalidate])
  useFrame((_, dt) => {
    const s = useStore.getState()
    if (!controls.current || !s.follow || settled.current) return
    const aspect = size.width / size.height
    const depth = followDepth(s)
    let p: THREE.Vector3, t: THREE.Vector3
    if (depth === null) [p, t] = wholeView(aspect)
    else {
      const near = s.block !== null
      const a = angle(depth) - (near ? 0.3 : 0.36)
      const back = (near ? 8 : 11.5) * Math.max(1, 1.35 / aspect)
      t = new THREE.Vector3(...point(depth, near ? -0.1 : 0.35))
      p = new THREE.Vector3(Math.sin(a) * (RADIUS - back), near ? 3.2 : 5, -Math.cos(a) * (RADIUS - back))
    }
    const k = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 1 - Math.exp(-3.2 * Math.min(dt, 0.05))
    camera.position.lerp(p, k)
    controls.current.target.lerp(t, k)
    controls.current.update()
    if (camera.position.distanceTo(p) < 0.02) settled.current = true
    else invalidate()
  })
  return <OrbitControls ref={controls} makeDefault enableDamping minDistance={3} maxDistance={90} onStart={() => useStore.setState({ follow: false })} />
}

/** The topic picture floating above the block the signal has reached. */
function FloatingPicture() {
  const pictures = useStore((s) => s.pictures)
  const sprite = useRef<THREE.Sprite>(null)
  const invalidate = useThree((s) => s.invalidate)
  const maps = useMemo(() => pictures.map(({ image }) => {
    const H = 420
    const W = Math.round(H * Math.min(1.6, Math.max(0.7, image.width / image.height)))
    const c = document.createElement('canvas')
    c.width = W; c.height = H
    const ctx = c.getContext('2d')!
    const k = Math.max(W / image.width, H / image.height)
    ctx.drawImage(image, (W - image.width * k) / 2, (H - image.height * k) / 3, image.width * k, image.height * k)
    ctx.strokeStyle = '#38bdf0'
    ctx.lineWidth = 6
    ctx.strokeRect(3, 3, W - 6, H - 6)
    const map = new THREE.CanvasTexture(c)
    map.colorSpace = THREE.SRGBColorSpace
    return { map, ratio: W / H }
  }), [pictures])
  useEffect(() => () => maps.forEach((m) => m.map.dispose()), [maps])
  useEffect(() => {
    const sync = () => {
      const o = sprite.current
      if (!o) return
      const now = currentPicture(useStore.getState())
      const m = now && maps[now.index]
      o.visible = !!m
      if (now && m) {
        const material = o.material as THREE.SpriteMaterial
        if (material.map !== m.map) { material.map = m.map; material.needsUpdate = true }
                // Constant size on screen: about a quarter of the view.
        const size = 0.17 * now.pop
        o.position.set(...point(now.depth, 1.9))
        o.scale.set(size * m.ratio, size, 1)
        material.opacity = now.fade
      }
      invalidate()
    }
    sync()
    return useStore.subscribe(sync)
  }, [maps, invalidate])
  return (
    <sprite ref={sprite} visible={false} center={[0.5, 0] as unknown as THREE.Vector2} raycast={() => null} renderOrder={5}>
      <spriteMaterial depthTest={false} transparent sizeAttenuation={false} />
    </sprite>
  )
}

/** Text drawn to a sprite: constant size on screen, no font download, no DOM nodes over the canvas. */
function Label({ at, text, color, align, onClick, size = 1 }: { at: [number, number, number]; text: string; color: string; align: 0.5 | 1; onClick?: () => void; size?: number }) {
  const height = useThree((s) => s.size.height)
  const { map, w } = useMemo(() => {
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')!
    const font = `44px 'Commit Mono', monospace`
    ctx.font = font
    c.width = Math.ceil(ctx.measureText(text).width) + 8
    c.height = 56
    ctx.font = font
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 4, 28)
    const map = new THREE.CanvasTexture(c)
    map.colorSpace = THREE.SRGBColorSpace
    map.generateMipmaps = false
    map.minFilter = THREE.LinearFilter
    return { map, w: c.width / 2 }
  }, [text, color])
  useEffect(() => () => map.dispose(), [map])
  // World height at distance 1 divided by pixels: keeps text at half its canvas size (11px).
  const px = (2 * Math.tan((35 * Math.PI) / 360)) / height / 2 * size
  return (
    <sprite position={at} center={[align, 0.5] as unknown as THREE.Vector2} scale={[w * px, 28 * px, 1]} renderOrder={2}
      {...(onClick ? { onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onClick() } } : { raycast: () => null })}>
      <spriteMaterial map={map} sizeAttenuation={false} depthTest={false} transparent />
    </sprite>
  )
}

function Labels({ trace, pass, rows }: { trace: Trace | null; pass: number; rows: number }) {
  const openBlock = useStore((s) => s.openBlock)
  const [detail, stage, generated] = useStore(useShallow((s) => {
    const f = s.trace && s.segments.length ? frameAt(s.playhead, s.segments, s.trace) : null
    return [detailBlock(s), f?.stage ?? null, f?.generated ?? 0]
  }))
  const p = trace?.passes[pass]
  const soft = '#a9b3ba'
  const word = (g: { text: string }) => tokenLabel(g as never).replace(/^·/, '').slice(0, 16) || 'space'
  const guess = p && detail !== null ? guesses(p, detail + 1)[0] : null
  const start = stage === 'tokens' || stage === 'embeddings'
  const next = p && stage === 'prediction' && generated > pass ? chosen(p) : null
  return (
    <>
      {start && p && shownPositions(trace, pass).map((at, i) => (
        <Label key={i} at={point(-0.35, (rows / 2 - i) * 0.42, rowZ(i, rows))} align={1} color="#e9edef" size={1.25} text={word(trace.tokens[at])} />
      ))}
      {stage === 'embeddings' && <Label at={point(D_EMBED, 1.4)} align={0.5} color={soft} size={1.2} text="Numbers for each word" />}
      {Array.from({ length: MODEL.layers }, (_, l) => l).filter((l) => l !== detail && (l === 0 || (l + 1) % 5 === 0)).map((l) => (
        <Label key={`b${l}`} at={point(blockDepth(l) + 0.95, -2.1)} align={0.5} color={soft} text={`${l + 1}`} onClick={() => openBlock(l)} />
      ))}
      {detail !== null && <Label at={point(blockDepth(detail) + 0.95, -2)} align={0.5} color={soft} size={1.15} text={`Block ${detail + 1}`} />}
      {guess && <Label at={point(blockDepth(detail!) + 0.95, -2.65)} align={0.5} color={guess.id === chosen(p!).id ? '#38bdf0' : '#e9edef'} size={2.3} text={word(guess)} />}
      {next && <Label at={point(D_END, 1.6)} align={0.5} color="#38bdf0" size={2} text={word(next)} />}
      {stage !== null && !start && !next && detail === null && <Label at={point(D_END, 1.5)} align={0.5} color={soft} text="Next word" />}
    </>
  )
}

export function NetworkScene() {
  const lite = useStore((s) => s.lite)
  const trace = useStore((s) => s.trace)
  const pass = useStore((s) => (s.trace && s.segments.length ? frameAt(s.playhead, s.segments, s.trace).pass : 0))
  const rows = trace?.passes.length ? shownPositions(trace, 0).length : 6
  const layout = useMemo(() => buildLayout(rows), [rows])
  const uniforms = useMemo(makeUniforms, [])
  return (
    <Canvas frameloop="demand" dpr={lite ? 1 : [1, 1.75]} camera={{ fov: FOV, position: [0, 24, 34], near: 0.1, far: 250 }} aria-label="3D view of the network. The 2D view works with a keyboard.">
      <Playback uniforms={uniforms} rows={rows} />
      <CameraRig />
      <Slabs rows={rows} uniforms={uniforms} trace={trace} pass={pass} interactive />
      <Net layout={layout} uniforms={uniforms} trace={trace} pass={pass} interactive />
      <Labels trace={trace} pass={pass} rows={rows} />
      <FloatingPicture />
    </Canvas>
  )
}

function HeroMotion({ uniforms, still }: { uniforms: U; still: boolean }) {
  const { camera, size } = useThree()
  const t = useRef(0)
  useFrame((_, dt) => {
    if (!still) t.current += Math.min(dt, 0.05)
    uniforms.uFront.value = still ? D_END * 0.6 : ((t.current * 7) % (D_END + 14)) - 1
    const [p, target] = wholeView(size.width / size.height, Math.sin(t.current * 0.1) * 0.3)
    camera.position.copy(p)
    camera.lookAt(target)
  })
  return null
}

export function HeroScene() {
  const layout = useMemo(() => buildLayout(6), [])
  const uniforms = useMemo(makeUniforms, [])
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <Canvas frameloop={still ? 'demand' : 'always'} dpr={[1, 1.5]} camera={{ fov: FOV, far: 250 }} aria-hidden="true">
      <HeroMotion uniforms={uniforms} still={still} />
      <Slabs rows={6} uniforms={uniforms} trace={null} pass={0} interactive={false} />
      <Net layout={layout} uniforms={uniforms} trace={null} pass={0} interactive={false} />
    </Canvas>
  )
}
