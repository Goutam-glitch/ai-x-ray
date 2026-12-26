import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import type { ModelSpec } from '../services/models'
import type { Token } from '../services/trace'
import { frameAt } from '../animations/schedule'
import { useStore } from '../services/store'
import { BLOCK, blockX, buildLayout, rowZ, X_EMBED, X_TOKEN, xLogits, type Layout, type NetNode } from './layout'

/** All animation happens on the GPU from these few uniforms. No buffers change per frame. */
const makeUniforms = () => ({
  uFront: { value: -1 }, uLast: { value: 0 }, uRows: { value: 1 }, uFocus: { value: -2 },
  uClose: { value: 0 }, uCloseLayer: { value: 0 }, uRow: { value: -1 }, uPick: { value: -1 },
})
type U = ReturnType<typeof makeUniforms>

const GLOW = /* glsl */ `
  uniform float uFront, uLast, uRows, uFocus;
  float glow(float depth, float row) {
    if (uLast > .5 && row < uRows - 1.5) return 0.;
    float d = uFront - depth;
    return d < 0. ? exp(-d * d * 30.) : exp(-d * d * 1.6);
  }
  float passed(float depth) { return step(depth, uFront); }
  float dim(float layer) { return (uFocus < -1.5 || abs(layer - uFocus) < .5) ? 1. : .22; }
`
const nodeVert = /* glsl */ `
  attribute vec4 aData; // depth, row, layer, id
  varying vec3 vN; varying vec4 vData;
  void main() {
    vData = aData; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
  }`
const nodeFrag = /* glsl */ `
  varying vec3 vN; varying vec4 vData; uniform float uPick;
  ${GLOW}
  void main() {
    float light = .55 + .45 * max(0., dot(vN, normalize(vec3(.3, .9, .5))));
    float g = glow(vData.x, vData.y);
    vec3 c = mix(vec3(.20, .23, .25), vec3(.55, .61, .65), passed(vData.x));
    c = mix(c, vec3(.22, .74, .94), g);
    c *= light * dim(vData.z);
    if (abs(vData.w - uPick) < .5) c = vec3(1.);
    gl_FragColor = vec4(c, 1.);
    #include <colorspace_fragment>
  }`
const lineVert = /* glsl */ `
  attribute vec3 aInfo; // layer, row, isAttention
  varying float vDepth; varying vec3 vInfo;
  void main() { vDepth = position.x; vInfo = aInfo; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`
const lineFrag = /* glsl */ `
  varying float vDepth; varying vec3 vInfo; uniform float uClose, uCloseLayer, uRow;
  ${GLOW}
  void main() {
    float g = glow(vDepth, vInfo.y);
    float base = vInfo.z > .5 ? .035 : .085;
    float a = base * (1. + passed(vDepth)) + g * (vInfo.z > .5 ? .30 : .55);
    if (uClose > .5) a = (vInfo.z > .5 && abs(vInfo.x - uCloseLayer) < .5 && (uRow < 0. || abs(vInfo.y - uRow) < .5)) ? (uRow < 0. ? .22 : .7) : a * .5;
    vec3 c = mix(vec3(.55, .62, .67), vec3(.22, .74, .94), max(g, uClose * step(.1, a)));
    gl_FragColor = vec4(c, a * dim(vInfo.x));
    #include <colorspace_fragment>
  }`

function Net({ layout, uniforms, interactive }: { layout: Layout; uniforms: U; interactive: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { invalidate, gl } = useThree()
  const select = useStore((s) => s.select)

  const box = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1)
    const d = new Float32Array(layout.nodes.length * 4)
    layout.nodes.forEach((n, i) => d.set([n.x, n.row, n.layer, i], i * 4))
    g.setAttribute('aData', new THREE.InstancedBufferAttribute(d, 4))
    return g
  }, [layout])
  const lines = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const p = new Float32Array(layout.edges.length * 6)
    const info = new Float32Array(layout.edges.length * 6)
    layout.edges.forEach((e, i) => {
      p.set([...e.a, ...e.b], i * 6)
      const v = [e.layer, e.row, e.attn ? 1 : 0]
      info.set([...v, ...v], i * 6)
    })
    g.setAttribute('position', new THREE.BufferAttribute(p, 3))
    g.setAttribute('aInfo', new THREE.BufferAttribute(info, 3))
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

  const picked = useRef<NetNode | null>(null)
  const hover = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation()
    uniforms.uPick.value = e.instanceId ?? -1
    gl.domElement.style.cursor = 'pointer'
    invalidate()
  }
  const leave = () => {
    uniforms.uPick.value = picked.current ? layout.nodes.indexOf(picked.current) : -1
    gl.domElement.style.cursor = ''
    invalidate()
  }
  useEffect(() => {
    if (!interactive) return
    return useStore.subscribe((s) => {
      if (s.selected === picked.current) return
      picked.current = s.selected
      uniforms.uPick.value = s.selected ? layout.nodes.indexOf(s.selected) : -1
    })
  }, [interactive, layout, uniforms])

  return (
    <>
      <lineSegments geometry={lines} material={mats.line} />
      <instancedMesh
        key={layout.nodes.length} ref={mesh} args={[box, mats.node, layout.nodes.length]}
        {...(interactive ? {
          onPointerMove: hover, onPointerOut: leave,
          onClick: (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); if (e.delta < 5 && e.instanceId !== undefined) select(layout.nodes[e.instanceId]) },
        } : {})}
      />
    </>
  )
}

/** Copies the playhead into the uniforms and asks for a frame only when the store changes. */
function Playback({ uniforms, rows }: { uniforms: U; rows: number }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const sync = () => {
      const s = useStore.getState()
      const f = s.trace ? frameAt(s.playhead, s.segments, s.trace) : null
      uniforms.uFront.value = f?.front ?? -1
      uniforms.uLast.value = f?.lastRowOnly ? 1 : 0
      uniforms.uRows.value = rows
      uniforms.uFocus.value = s.focusLayer ?? -2
      uniforms.uClose.value = f?.attentionCloseUp ? 1 : 0
      uniforms.uCloseLayer.value = s.focusLayer ?? 0
      uniforms.uRow.value = s.selected?.row ?? s.attentionRow ?? -1
      invalidate()
    }
    sync()
    return useStore.subscribe(sync)
  }, [uniforms, rows, invalidate])
  return null
}

function CameraRig({ layers }: { layers: number }) {
  const focus = useStore((s) => s.focusLayer)
  const { camera, size, invalidate } = useThree()
  const controls = useRef<any>(null)
  const goal = useRef<{ p: THREE.Vector3; t: THREE.Vector3 } | null>(null)
  const aspect = size.width / size.height
  useEffect(() => {
    const whole = focus === null
    const x = whole ? xLogits(layers) / 2 - 0.6 : blockX(focus) + BLOCK / 2
    const width = whole ? xLogits(layers) + 5.5 : 8
    const dist = Math.max(width / 2 / (Math.tan((35 * Math.PI) / 360) * aspect), whole ? 13 : 11.5)
    const dir = new THREE.Vector3(-0.3, 0.72, 1).normalize()
    const t = new THREE.Vector3(x, 0, 0)
    goal.current = { t, p: t.clone().addScaledVector(dir, dist) }
    invalidate()
  }, [focus, layers, aspect, invalidate])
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
  return <OrbitControls ref={controls} makeDefault enableDamping minDistance={3} maxDistance={70} onStart={() => { goal.current = null }} />
}

/** Text drawn to a sprite: constant size on screen, no font download, no DOM nodes over the canvas. */
function Label({ at, text, color, align }: { at: [number, number, number]; text: string; color: string; align: 0.5 | 1 }) {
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
    <sprite position={at} center={[align, 0.5] as unknown as THREE.Vector2} scale={[w * px, 28 * px, 1]} raycast={() => null} renderOrder={2}>
      <spriteMaterial map={map} sizeAttenuation={false} depthTest={false} transparent />
    </sprite>
  )
}

function Labels({ model, tokens, rows }: { model: ModelSpec; tokens: Token[]; rows: number }) {
  const focus = useStore((s) => s.focusLayer)
  const narrow = useThree((s) => s.size.width < 620)
  const back = rowZ(0, rows)
  const short = narrow && focus === null
  const SOFT = '#a9b3ba'
  return (
    <>
      {!short && tokens.slice(0, rows).map((t, i) => (
        <Label key={`t${i}`} at={[X_TOKEN - 0.4, 0, rowZ(i, rows)]} align={1} color="#e9edef" text={t.text.trim().slice(0, 12) || '·'} />
      ))}
      {!short && <Label at={[X_EMBED, 1.5, back]} align={0.5} color={SOFT} text="Embed" />}
      {Array.from({ length: model.layers }, (_, l) => (
        <Label key={l} at={[blockX(l) + BLOCK / 2, 1.7, back]} align={0.5} color={focus === l ? '#38bdf0' : SOFT} text={short ? `${l + 1}` : `Block ${l + 1}`} />
      ))}
      {!short && <Label at={[xLogits(model.layers), 1.7, rowZ(rows - 1, rows)]} align={0.5} color={SOFT} text="Vocabulary" />}
    </>
  )
}

export function NetworkScene({ model, tokens }: { model: ModelSpec; tokens: Token[] }) {
  const layout = useMemo(() => buildLayout(model, tokens.length || 6), [model, tokens.length])
  const uniforms = useMemo(makeUniforms, [])
  return (
    <Canvas frameloop="demand" dpr={[1, 1.75]} camera={{ fov: 35, position: [0, 14, 40], near: 0.1, far: 200 }} aria-label="3D view of the network. Use the 2D view for a keyboard-friendly version.">
      <Playback uniforms={uniforms} rows={layout.rows} />
      <CameraRig layers={model.layers} />
      <Net layout={layout} uniforms={uniforms} interactive />
      <Labels model={model} tokens={tokens} rows={layout.rows} />
    </Canvas>
  )
}

function HeroMotion({ uniforms, xEnd, still }: { uniforms: U; xEnd: number; still: boolean }) {
  const { camera, size } = useThree()
  const t = useRef(0)
  useFrame((_, dt) => {
    if (!still) t.current += Math.min(dt, 0.05)
    uniforms.uFront.value = still ? xEnd * 0.45 : ((t.current * 2.2) % (xEnd + 5)) - 1
    const a = -0.5 + Math.sin(t.current * 0.12) * 0.16
    const wide = size.width / size.height
    const d = wide > 1.6 ? 14.5 : 42 / wide
    camera.position.set(xEnd / 2 + Math.sin(a) * d, d * 0.3, Math.cos(a) * d)
    camera.lookAt(xEnd / 2 - (wide > 1.6 ? 1.5 : 0), 0, 0)
  })
  return null
}

export function HeroScene({ model }: { model: ModelSpec }) {
  const layout = useMemo(() => buildLayout(model, 8), [model])
  const uniforms = useMemo(makeUniforms, [])
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <Canvas frameloop={still ? 'demand' : 'always'} dpr={[1, 1.5]} camera={{ fov: 35 }} aria-hidden="true">
      <HeroMotion uniforms={uniforms} xEnd={layout.xEnd} still={still} />
      <Net layout={layout} uniforms={uniforms} interactive={false} />
    </Canvas>
  )
}
