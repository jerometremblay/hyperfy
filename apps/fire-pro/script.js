// Fire Pro: a movable, client-side fireplace fire for this Hyperfy fork.
app.resetOnMove = false
const section = label => ({ type: 'section', label })
const restart = new Set(['voxelSize', 'brickSize', 'velocityDivisor', 'smokeDivisor', 'scalarMacCormack', 'seed'])
const range = (key, label, initial, min, max, step) => ({
  type: 'range', key, label, initial, min, max, step, live: !restart.has(key),
  instant: !restart.has(key) && key !== 'maxVoxels' && key !== 'raySteps',
})
const toggle = (key, label, initial) => ({ type: 'toggle', key, label, initial, live: !restart.has(key) })
const color = (key, label, initial) => ({ type: 'color', key, label, initial, live: true })
const choice = (key, label, initial, values) => ({
  type: 'switch', key, label, initial, live: !restart.has(key), options: values.map(value => ({ value, label: String(value) })),
})

app.configure([
  section('Emitter'),
  toggle('emitting', 'Emitting', true),
  range('radius', 'Radius (m)', 0.4, 0.01, 4, 0.01),
  range('height', 'Height above base (m)', 0.32, -2, 4, 0.01),
  range('sourceX', 'Emitter X offset (m)', 0, -4, 4, 0.01),
  range('sourceZ', 'Emitter Z offset (m)', 0, -4, 4, 0.01),
  range('sourceFlame', 'Source flame', 1, 0, 1, 0.01),
  range('sourceHeat', 'Source heat', 3, 0, 100, 0.1),
  range('sourceSmoke', 'Source smoke', 0, 0, 100, 0.1),
  range('sourceFuel', 'Source fuel', 0, 0, 100, 0.1),
  range('velocityX', 'Launch direction X', 0, -1, 1, 0.01),
  range('velocityY', 'Launch direction Y', 1, -1, 1, 0.01),
  range('velocityZ', 'Launch direction Z', 0, -1, 1, 0.01),
  range('velocitySpeed', 'Launch speed (m/s)', 0, 0, 50, 0.1),
  section('Flame'),
  range('lifespan', 'Flame lifetime (s)', 0.65, 0.01, 5, 0.01),
  range('heatRate', 'Heat production', 3, 0, 20, 0.1),
  range('smokeRate', 'Smoke production', 0.15, 0, 20, 0.01),
  range('expansionRate', 'Expansion', 0.3, 0, 20, 0.1),
  range('cooling', 'Cooling', 0.62, 0, 20, 0.01),
  color('flameColor', 'Flame color', '#ffffff'),
  range('brightness', 'Flame brightness', 0.9, 0, 20, 0.1),
  range('opacity', 'Flame opacity', 1, 0, 20, 0.05),
  range('temperature', 'Temperature (K)', 3200, 800, 10000, 100),
  range('sootGlow', 'Soot glow', 1, 0, 5, 0.1),
  section('Smoke'),
  range('dissipation', 'Smoke dissipation', 0.8, 0, 20, 0.05),
  color('smokeColor', 'Smoke color', '#25292e'),
  range('density', 'Smoke density', 1, 0, 20, 0.1),
  range('scattering', 'Smoke scattering', 0.38, -0.9, 0.9, 0.01),
  range('shadowDensity', 'Smoke shadow density', 3.5, 0, 20, 0.1),
  section('Motion'),
  range('buoyancy', 'Buoyancy', 1.6, 0, 20, 0.1),
  range('smokeWeight', 'Smoke weight', 0.12, 0, 20, 0.01),
  range('damping', 'Damping', 0.1, 0, 20, 0.01),
  range('vorticity', 'Vorticity', 3.2, 0, 20, 0.1),
  toggle('turbulenceActive', 'Turbulence enabled', true),
  range('turbulenceStrength', 'Turbulence strength', 0.6, 0, 50, 0.1),
  range('turbulenceScale', 'Turbulence scale', 4.8, 0.01, 32, 0.1),
  section('Fuel'),
  toggle('fuelEnabled', 'Fuel combustion', false),
  range('ignitionHeat', 'Ignition heat', 0.5, 0, 100, 0.1),
  range('burnRate', 'Burn rate', 4, 0, 100, 0.1),
  section('Simulation quality'),
  range('voxelSize', 'Voxel size (m)', 0.06, 0.01, 0.5, 0.005),
  choice('brickSize', 'Brick size', 16, [8, 16, 32]),
  choice('velocityDivisor', 'Velocity grid divisor', 2, [1, 2, 4]),
  choice('smokeDivisor', 'Smoke grid divisor', 2, [1, 2, 4]),
  toggle('scalarMacCormack', 'Fine detail', true),
  range('seed', 'Simulation seed', 1, 0, 1000000, 1),
  range('maxVoxels', 'Maximum voxels', 1000000, 4096, 8000000, 4096),
  range('cutoff', 'Grid cutoff', 0.05, 0, 1, 0.01),
  toggle('ground', 'Solid world ground', false),
  section('Rendering'),
  choice('filter', 'Reconstruction filter', 'quadratic', ['trilinear', 'quadratic', 'cubic']),
  range('raySteps', 'Ray steps', 96, 8, 1024, 8),
  toggle('halfResolution', 'Half-resolution fire', true),
  choice('lightingDivisor', 'Volume lighting divisor', 4, [1, 2, 4]),
  toggle('fireLighting', 'Fire Pro scene lighting', false),
  range('fireLightingIntensity', 'Fire Pro light intensity', 1, 0, 20, 0.1),
  section('Fireplace'),
  toggle('showLogs', 'Show logs', true),
  toggle('lightEnabled', 'Hearth light', true),
  color('lightColor', 'Hearth light color', '#ff8138'),
  range('lightIntensity', 'Hearth light intensity', 18, 0, 250, 0.5),
  range('lightDistance', 'Hearth light range (m)', 8, 0.1, 30, 0.1),
  range('lightDecay', 'Hearth light decay', 2, 0, 4, 0.05),
  range('lightHeight', 'Hearth light height (m)', 0.54, -2, 4, 0.01),
  range('lightX', 'Hearth light X offset (m)', 0, -4, 4, 0.01),
  range('lightZ', 'Hearth light Z offset (m)', -0.18, -4, 4, 0.01),
  toggle('lightShadows', 'Hearth light shadows', false),
])

if (world.isClient) {
  let current = props
  // Fire Pro's volume is not in Hyperfy's picking tree. A build-only target
  // keeps the app selectable even when the decorative logs are hidden.
  const selection = app.create('prim', {
    type: 'box',
    position: [props.sourceX, props.height + props.radius, props.sourceZ],
    size: [Math.max(0.3, props.radius * 2.4), Math.max(0.4, props.radius * 3), Math.max(0.3, props.radius * 2)],
    opacity: 0, physics: null, castShadow: false, receiveShadow: false,
  })
  function setBuildSelection(enabled) {
    if (enabled) app.add(selection)
    else app.remove(selection)
  }
  world.on('build-mode', setBuildSelection)
  if (world.isBuilding) setBuildSelection(true)

  const cylinder = (a, b, radius, tint) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
    const h = Math.hypot(dx, dz)
    const node = app.create('prim', {
      type: 'cylinder', size: [radius, radius, Math.hypot(dx, dy, dz)],
      position: a.map((v, i) => (v + b[i]) / 2),
      rotation: h === 0 ? [dy >= 0 ? 0 : Math.PI, 0, 0] : [Math.atan2(h, dy), Math.atan2(dx, dz), 0],
      color: tint, roughness: 0.9, metalness: 0, physics: null, castShadow: false, receiveShadow: true,
    })
    app.add(node)
    return node
  }
  const logs = [
    cylinder([-0.56, 0.103, -0.12], [0.50, 0.123, -0.10], 0.105, '#3e2920'),
    cylinder([-0.48, 0.113, 0.12], [0.57, 0.143, 0.10], 0.11, '#513426'),
    cylinder([-0.43, 0.263, -0.05], [0.42, 0.283, 0.06], 0.10, '#60402b'),
  ]
  for (const log of logs) log.active = props.showLogs
  const light = app.create('light', {
    type: 'point', position: [props.lightX, props.lightHeight, props.lightZ], color: props.lightColor,
    intensity: props.lightIntensity, distance: props.lightDistance, decay: props.lightDecay,
    castShadow: props.lightShadows,
  })
  light.active = props.lightEnabled
  app.add(light)

  const fallback = []
  for (let i = 0; !world.isWebGPU && i < 9; i++) {
    const flame = app.create('prim', {
      type: 'sphere', size: [props.radius * 0.3],
      position: [props.sourceX - props.radius * 1.2 + i * props.radius * 0.3, props.height + 0.11, props.sourceZ + (i % 2) * 0.08],
      scale: [0.85, 2.2, 0.7], color: '#ff861e', emissive: '#ff5c0d',
      emissiveIntensity: 3.5, opacity: 0.8, castShadow: false, receiveShadow: false, physics: null,
    })
    flame.active = props.emitting && props.sourceFlame > 0
    app.add(flame)
    fallback.push(flame)
  }
  let ready = false
  let time = 0
  function animateFallback(delta) {
    time += delta
    for (let i = 0; i < fallback.length; i++) fallback[i].scale.y = 1.8 + 0.6 * Math.sin(time * (5 + i * 0.23) + i * 2)
  }
  if (fallback.length) app.on('update', animateFallback)
  const fireSettings = props => {
    const direction = [props.velocityX, props.velocityY, props.velocityZ]
    const velocity = props.velocitySpeed > 0 && Math.hypot(...direction) > 0
      ? { direction, speed: props.velocitySpeed } : null
    return {
      simulation: {
        voxelSize: props.voxelSize, brickSize: props.brickSize, velocityDivisor: props.velocityDivisor,
        smokeDivisor: props.smokeDivisor, scalarMacCormack: props.scalarMacCormack, seed: props.seed,
        grid: { maxVoxels: props.maxVoxels, cutoff: props.cutoff, ground: props.ground },
        flame: { lifespan: props.lifespan, heatRate: props.heatRate, smokeRate: props.smokeRate,
          expansionRate: props.expansionRate, cooling: props.cooling, color: props.flameColor,
          brightness: props.brightness, opacity: props.opacity, temperature: props.temperature, sootGlow: props.sootGlow },
        smoke: { dissipation: props.dissipation, color: props.smokeColor, density: props.density,
          scattering: props.scattering, shadowDensity: props.shadowDensity },
        motion: { buoyancy: props.buoyancy, smokeWeight: props.smokeWeight, damping: props.damping, vorticity: props.vorticity },
        fuel: { enabled: props.fuelEnabled, ignitionHeat: props.ignitionHeat, burnRate: props.burnRate },
        lighting: { illuminateScene: props.fireLighting, intensity: props.fireLightingIntensity },
        rendering: { filter: props.filter, raySteps: props.raySteps, halfResolution: props.halfResolution,
          lightingDivisor: props.lightingDivisor },
      },
      emitter: { active: props.emitting, emission: { flame: props.sourceFlame, heatRate: props.sourceHeat,
        smokeRate: props.sourceSmoke, fuelRate: props.sourceFuel }, velocity },
      turbulence: { active: props.turbulenceActive, strength: props.turbulenceStrength, scale: props.turbulenceScale },
    }
  }
  const fire = app.create('fire', {
    position: [props.sourceX, props.height, props.sourceZ], radius: props.radius,
    settings: fireSettings(props),
    onReady: () => {
      ready = true
      app.off('update', animateFallback)
      for (const flame of fallback) app.remove(flame)
    },
  })
  app.add(fire)
  app.on('props', next => {
    const previous = current
    current = next
    const sourceMoved = current.sourceX !== previous.sourceX || current.height !== previous.height ||
      current.sourceZ !== previous.sourceZ
    const radiusChanged = current.radius !== previous.radius
    if (sourceMoved || radiusChanged) {
      selection.position.set(current.sourceX, current.height + current.radius, current.sourceZ)
      selection.size = [Math.max(0.3, current.radius * 2.4), Math.max(0.4, current.radius * 3), Math.max(0.3, current.radius * 2)]
    }
    for (const log of logs) log.active = current.showLogs
    if (current.lightX !== previous.lightX || current.lightHeight !== previous.lightHeight || current.lightZ !== previous.lightZ) {
      light.position.set(current.lightX, current.lightHeight, current.lightZ)
    }
    light.color = current.lightColor
    light.intensity = current.lightIntensity
    light.distance = current.lightDistance
    light.decay = current.lightDecay
    light.castShadow = current.lightShadows
    light.active = current.lightEnabled
    if (!ready && (sourceMoved || radiusChanged || current.emitting !== previous.emitting || current.sourceFlame !== previous.sourceFlame)) {
      for (let i = 0; i < fallback.length; i++) {
        const flame = fallback[i]
        flame.position.set(current.sourceX - current.radius * 1.2 + i * current.radius * 0.3, current.height + 0.11, current.sourceZ + (i % 2) * 0.08)
        flame.size = [current.radius * 0.3]
        flame.active = current.emitting && current.sourceFlame > 0
      }
    }
    if (sourceMoved) fire.position.set(current.sourceX, current.height, current.sourceZ)
    if (radiusChanged) fire.radius = current.radius
    fire.settings = fireSettings(current)
  })
}
