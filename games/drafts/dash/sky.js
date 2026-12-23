import { loadTexture, THREE, toColor } from '@coinop/engine'
import { paintUniforms } from './paint.js'

// The sky of the last blue minutes: real clouds, lit from below by the city.
// It also makes the light that every wet and metal surface mirrors.

export function createSky(ctx) {
  const { scene, sky, theme, renderer } = ctx
  // The engine sets the main light, the haze and the shadows. Its own rain falls straight, rain.js has a better one.
  const wet = theme.weather === 'rain'
  sky.set({ weather: wet ? 'clear' : theme.weather, clouds: 0, fog: 0.0088, sunHeight: 0.62, sunTurn: 0.7 })
  const top = toColor(theme.sky), haze = toColor(theme.fog), warm = toColor(theme.accent)
  sky.fog.color.copy(haze).multiplyScalar(0.72).lerp(warm, 0.03)
  sky.sun.color.set('#8fb4e6'); sky.sun.intensity = 1.5
  sky.hemi.color.copy(haze).lerp(new THREE.Color('#a9c6ea'), 0.4); sky.hemi.groundColor.set('#3b3a3c'); sky.hemi.intensity = 1.25
  Object.assign(renderer.post, { exposure: 1.12, bloom: 0.62, bloomThreshold: 1.25, vignette: 0.34, saturation: 1.02, contrast: 0.34, ao: 0.95 })
  renderer.post.lift.set('#16283c')

  const uniforms = { tClouds: { value: loadTexture('/game-assets/real/light-scan/sky-storm.webp') }, uTop: { value: top }, uHaze: { value: sky.fog.color }, uWarm: { value: warm }, uClock: paintUniforms.uClock, uCity: { value: 1 } }
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), new THREE.ShaderMaterial({ uniforms, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D tClouds; uniform vec3 uTop, uHaze, uWarm; uniform float uClock, uCity; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir); float h = max(d.y, 0.), a = atan(d.x, d.z) / 6.2831853;
        vec2 uv = vec2(a + uClock * .0006, .04 + h * 1.15);
        float c = dot(textureGrad(tClouds, uv, vec2(.0007, 0.), vec2(0., .0028)).rgb, vec3(.33)); c = c * c;
        vec3 col = mix(uHaze * 1.1, uTop * 1.75, smoothstep(.0, .5, h));
        // Thin places between the clouds still hold the blue of the evening, thick ones the orange of the street lamps.
        col *= .42 + 2.3 * c;
        float low = exp(-h * 7.5), side = .5 + .5 * cos((a - .06) * 6.2831853);
        col += uWarm * exp(-h * 13.) * (.03 + .2 * side * side * side) * uCity * (.7 + .9 * c);
        col += vec3(.3, .52, .85) * low * .16;
        gl_FragColor = vec4(d.y < 0. ? mix(col, uHaze * .8, min(1., -d.y * 6.)) : col, 1.);
      }` }))
  dome.frustumCulled = false; dome.renderOrder = -999
  scene.add(dome)

  /** Reflections: this sky plus a few lit signs and windows, so chrome and wet cloth have something to show. */
  function reflections() {
    const pm = new THREE.PMREMGenerator(renderer.three), s = new THREE.Scene(), d = new THREE.Mesh(dome.geometry, dome.material)
    d.frustumCulled = false; s.add(d)
    const panel = (color, power, x, y, z, w, h) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide, fog: false })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m) }
    panel('#ffb066', 7, -9, 1.2, 4, 2.4, 1.1); panel('#ffb066', 6, 9, 0.8, -3, 3, 0.8); panel('#ffd9a8', 8, 5, 4.5, 9, 1.4, 0.5); panel('#a9d4ff', 3, -4, 6, -9, 4, 1); panel('#ffb066', 3, 0, -1, 10, 8, 0.7)
    const env = pm.fromScene(s, 0.02, 0.1, 200)
    scene.environment = env.texture; scene.environmentIntensity = 0.62
    pm.dispose()
  }
  const wait = () => { if (uniforms.tClouds.value.image) reflections(); else ctx.scene.userData.sky = wait }
  reflections()
  return { dome, reflections, wait, ready: () => !!uniforms.tClouds.value.image }
}
