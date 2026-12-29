import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { useShallow } from 'zustand/react/shallow'
import { frameAt } from '../animations/schedule'
import { MODEL } from '../services/models'
import { currentPicture } from './picture'
import { useStore } from '../services/store'
import { chosen, guesses, label as tokenLabel, type Trace } from '../services/trace'
import { BLOCK, blockDepth, buildLayout, D_EMBED, D_END, PER_TIER, place, rowZ, shownPositions, tierOf, TIER, values, type Layout } from './layout'

/** Playback runs on the GPU from these uniforms. Recorded values are uploaded once per pass. */
const makeUniforms = () => ({
  uFront: { value: -1 }, uLast: { value: 0 }, uRows: { value: 1 }, uBlock: { value: -9 },
  uHead: { value: -1 }, uRow: { value: -1 }, uPick: { value: -1 }, uAttn: { value: 0 },
})
type U = ReturnType<typeof makeUniforms>

const COMMON = /* glsl */ `
  uniform float uFront, uLast, uRows, uBlock;
  float glow(float depth, float row) {
    if (uLast > .5 && row < uRows - 1.5) return 0.;
    float d = uFront - depth;
    return d < 0. ? exp(-d * d * 30.) : exp(-d * d * 1.2);
  }
  float passed(float depth) { return step(depth, uFront); }
  float dim(float layer) { return (uBlock < -1.5 || abs(layer - uBlock) < .5) ? 1. : .18; }
`
const nodeVert = /* glsl */ `
  attribute vec4 aData; attribute float aValue;
  varying vec3 vN; varying vec4 vData; varying float vValue;
  uniform float uFront;
  float passed(float depth) { return step(depth, uFront); }
  void main() {
    vData = aData; vValue = aValue; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position * mix(1., .35 + 1.5 * aValue, passed(aData.x)), 1.);
  }`
const nodeFrag = /* glsl */ `
  varying vec3 vN; varying vec4 vData; varying float vValue; uniform float uPick;
  ${COMMON}
  void main() {
    float light = .6 + .4 * max(0., dot(vN, normalize(vec3(.3, .9, .5))));
    vec3 c = mix(vec3(.14, .16, .18), mix(vec3(.2, .23, .25), vec3(.86, .9, .92), vValue), passed(vData.x));
    c = mix(c, vec3(.22, .74, .94), glow(vData.x, vData.y) * .85);
    c *= light * dim(vData.z);
    if (abs(vData.w - uPick) < .5) c = vec3(1.);
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`
const lineVert = /* glsl */ `
  attribute vec4 aInfo; attribute float aValue; // aInfo: layer, row, head (-1 for wiring), depth
  varying vec4 vInfo; varying float vValue;
  void main() { vInfo = aInfo; vValue = aValue; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
const lineFrag = /* glsl */ `
  varying vec4 vInfo; varying float vValue; uniform float uHead, uRow, uAttn;
  ${COMMON}
  void main() {
    float g = glow(vInfo.w, vInfo.y), p = passed(vInfo.w);
    bool attn = vInfo.z > -.5;
    vec3 c = vec3(.5, .57, .62);
    float a;
    if (attn) {
      float w = sqrt(vValue);
      a = .012 + p * w * .3 + g * w * .7;
      c = mix(c, vec3(.22, .74, .94), max(g, .6 * w));
      bool open = abs(vInfo.x - uBlock) < .5;
      if (open || uAttn > .5) {
        bool on = (uHead < 0. || abs(vInfo.z - uHead) < .5) && (uRow < 0. || abs(vInfo.y - uRow) < .5);
        a = on ? w * (open ? .95 : .5) : .01;
        c = vec3(.22, .74, .94);
      }
    } else {
      a = .06 + p * .1 + g * .5;
      c = mix(c, vec3(.22, .74, .94), g);
    }
    gl_FragColor = vec4(c, a * dim(vInfo.x));
    #include <colorspace_fragment>
  }`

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
      uniforms.uBlock.value = s.block ?? -9
      uniforms.uHead.value = s.head ?? -1
      uniforms.uAttn.value = f?.stage === 'attention' ? 1 : 0
      uniforms.uRow.value = s.trace && f && s.pos !== null ? shownPositions(s.trace, f.pass).indexOf(s.pos) : -1
      invalidate()
    }
    sync()
    return useStore.subscribe(sync)
  }, [uniforms, rows, invalidate])
  return null
}

const TIERS = Math.ceil(MODEL.layers / PER_TIER)
const CENTER: [number, number] = [(PER_TIER * BLOCK - 3) / 2, (-(TIERS - 1) * TIER) / 2 + 0.7]

function CameraRig() {
  // Leaves headroom above the first row for pictures.
  const pictured = useStore((s) => s.pictures.length > 0)
  const block = useStore((s) => s.block)
  const { camera, size, invalidate } = useThree()
  const controls = useRef<any>(null)
  const goal = useRef<{ p: THREE.Vector3; t: THREE.Vector3 } | null>(null)
  const aspect = size.width / size.height
  useEffect(() => {
    const whole = block === null
    const [bx, by] = whole ? [CENTER[0], CENTER[1] + (pictured ? 1.9 : 0)] : place(blockDepth(block) + 0.85, block)
    const tan = 2 * Math.tan((35 * Math.PI) / 360)
    const [w, h] = whole ? [PER_TIER * BLOCK + 8.5, TIERS * TIER + (pictured ? 7.2 : 3.4)] : [5.4, 4.2]
    const dist = Math.max(w / (tan * aspect), h / tan) + 2
    const t = new THREE.Vector3(bx, by, 0)
    goal.current = { t, p: t.clone().addScaledVector(new THREE.Vector3(-0.3, 0.42, 1).normalize(), dist) }
    invalidate()
  }, [block, aspect, pictured, invalidate])
  useFrame((_, dt) => {
    const g = goal.current
    if (!g || !controls.current) return
    const k = 1 - Math.exp(-6 * Math.min(dt, 0.05))
    camera.position.lerp(g.p, k)
    controls.current.target.lerp(g.t, k)
    controls.current.update()
    if (camera.position.distanceTo(g.p) < 0.02) goal.current = null
    else invalidate()
  })
  return <OrbitControls ref={controls} makeDefault enableDamping minDistance={3} maxDistance={90} onStart={() => { goal.current = null }} />
}

/** The topic picture floating above the block the signal has reached. */
function FloatingPicture() {
  const pictures = useStore((s) => s.pictures)
  const sprite = useRef<THREE.Sprite>(null)
  const invalidate = useThree((s) => s.invalidate)
  const maps = useMemo(() => pictures.map(({ image }) => {
    const H = 300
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
        const [x, y] = place(now.depth, now.layer)
        const size = (y === 0 ? 3.2 : 3.7) * now.pop
        o.position.set(x, y + 2.5, rowZ(0, 8))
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
      <spriteMaterial depthTest={false} transparent />
    </sprite>
  )
}

/** Text drawn to a sprite: constant size on screen, no font download, no DOM nodes over the canvas. */
function Label({ at, text, color, align, onClick }: { at: [number, number, number]; text: string; color: string; align: 0.5 | 1; onClick?: () => void }) {
  const height = useThree((s) => s.size.height)
  const { map, w } = useMemo(() => {
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')!
    const font = `22px 'Commit Mono', monospace`
    ctx.font = font
    c.width = Math.ceil(ctx.measureText(text).width) + 4
    c.height = 28
    ctx.font = font
    ctx.fillStyle = color
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 2, 14)
    const map = new THREE.CanvasTexture(c)
    map.colorSpace = THREE.SRGBColorSpace
    map.generateMipmaps = false
    map.minFilter = THREE.LinearFilter
    return { map, w: c.width }
  }, [text, color])
  useEffect(() => () => map.dispose(), [map])
  // World height at distance 1 divided by pixels: keeps text at half its canvas size (11px).
  const px = (2 * Math.tan((35 * Math.PI) / 360)) / height / 2
  return (
    <sprite position={at} center={[align, 0.5] as unknown as THREE.Vector2} scale={[w * px, 28 * px, 1]} renderOrder={2}
      {...(onClick ? { onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onClick() } } : { raycast: () => null })}>
      <spriteMaterial map={map} sizeAttenuation={false} depthTest={false} transparent />
    </sprite>
  )
}

function Labels({ trace, pass, rows }: { trace: Trace | null; pass: number; rows: number }) {
  // Blocks the signal has finished with, so each guess appears as the signal passes.
  const reached = useStore((s) => (s.trace && s.segments.length ? Math.min(MODEL.layers, Math.floor((frameAt(s.playhead, s.segments, s.trace).front - blockDepth(0)) / BLOCK)) : 0))
  const p = trace?.passes[pass]
  const final = p ? chosen(p).id : -1
  const [block, openBlock] = useStore(useShallow((s) => [s.block, s.openBlock]))
  const width = useThree((s) => s.size.width)
  const narrow = width < 620
  const back = rowZ(0, rows)
  const pos = trace?.passes[pass] ? shownPositions(trace, pass) : []
  const at = block === null ? [-2.6, 0] : [place(blockDepth(block), block)[0] - 0.2, place(0, block)[1]]
  return (
    <>
      {!(narrow && block === null) && pos.map((p, i) => (
        <Label key={`t${i}`} at={[at[0], at[1] + (block === null ? ((rows - 1) / 2 - i) * 0.24 : 0), rowZ(i, rows)]} align={1} color="#e9edef" text={tokenLabel(trace!.tokens[p]).replace(/^·/, '').slice(0, 12)} />
      ))}
      {block === null && !narrow && <Label at={[place(D_EMBED, -1)[0], 1.35, back]} align={0.5} color="#a9b3ba" text="Embed" />}
      {Array.from({ length: MODEL.layers }, (_, l) => (block === null || Math.abs(l - block) < 2) && (
        <Label key={l} at={[place(blockDepth(l) + 0.9, l)[0], -tierOf(l) * TIER + 1.35, back]} align={0.5} color={block === l ? '#38bdf0' : '#a9b3ba'}
          text={block === null ? `${l + 1}` : `Block ${l + 1}`} onClick={() => openBlock(l)} />
      ))}
      {p && width >= 420 && Array.from({ length: Math.max(0, reached) }, (_, l) => {
        if (block !== null && Math.abs(l - block) > 1) return null
        const g = guesses(p, l + 1)[0]
        return <Label key={`g${l}`} at={[place(blockDepth(l) + 0.9, l)[0], -tierOf(l) * TIER + 1.35 + (block !== null ? 0.22 : 0.5 + (width < 900 ? (l % 2) * 0.4 : 0)), back]} align={0.5}
          color={g.id === final ? '#38bdf0' : '#e9edef'} text={tokenLabel(g).replace(/^·/, '').slice(0, block === null ? 7 : 14) || '·'} onClick={() => openBlock(l)} />
      })}
      {block === null && !narrow && <Label at={[place(D_END, MODEL.layers)[0] + 0.3, -(TIERS - 1) * TIER + 1.35, rowZ(rows - 1, rows)]} align={0.5} color="#a9b3ba" text="Output" />}
    </>
  )
}

export function NetworkScene() {
  const lite = useStore((s) => s.lite)
  const trace = useStore((s) => s.trace)
  const pass = useStore((s) => (s.trace && s.segments.length ? frameAt(s.playhead, s.segments, s.trace).pass : 0))
  const rows = trace?.passes.length ? shownPositions(trace, 0).length : 5
  const layout = useMemo(() => buildLayout(rows), [rows])
  const uniforms = useMemo(makeUniforms, [])
  return (
    <Canvas frameloop="demand" dpr={lite ? 1 : [1, 1.75]} camera={{ fov: 35, position: [0, 14, 50], near: 0.1, far: 250 }} aria-label="3D view of the network. The 2D view works with a keyboard.">
      <Playback uniforms={uniforms} rows={rows} />
      <CameraRig />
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
    uniforms.uFront.value = still ? D_END * 0.5 : ((t.current * 6) % (D_END + 8)) - 1
    const wide = size.width / size.height
    const a = -0.42 + Math.sin(t.current * 0.12) * 0.14
    const d = wide > 1.6 ? 19 : 40 / wide
    camera.position.set(CENTER[0] + Math.sin(a) * d, CENTER[1] + d * 0.3, Math.cos(a) * d)
    camera.lookAt(CENTER[0] - (wide > 1.6 ? 5 : 0), CENTER[1] + (wide > 1.6 ? 0.8 : 0), 0)
  })
  return null
}

export function HeroScene() {
  const layout = useMemo(() => buildLayout(6), [])
  const uniforms = useMemo(makeUniforms, [])
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <Canvas frameloop={still ? 'demand' : 'always'} dpr={[1, 1.5]} camera={{ fov: 35, far: 250 }} aria-hidden="true">
      <HeroMotion uniforms={uniforms} still={still} />
      <Net layout={layout} uniforms={uniforms} trace={null} pass={0} interactive={false} />
    </Canvas>
  )
}
