# Fire

A client-side volumetric fireplace fire powered by [Fire Pro](https://github.com/dgreenheck/threejs-fire-pro). It requires the experimental WebGPU renderer (`?renderer=webgpu`); on WebGL it does not render. Keep a fallback visible until `onReady` is called.

```javascript
if (world.isClient) {
  const fire = app.create('fire', {
    position: [0, 0.5, 0],
    radius: 0.4,
    onReady: () => { /* hide the fallback flame */ },
  })
  app.add(fire)
}
```

`radius` is the emitter radius in metres, from 0.01 to 16; the default is 0.48. The emitter follows the node's position, rotation and scale, but the simulation runs in world space, so moving it leaves existing smoke and flame behind. For non-uniform scales, the largest axis sets the spherical emitter radius. `onReady` runs on the client after the simulation has warmed up; it is not called on WebGL or if initialization fails.

`settings` accepts a JSON object with `simulation`, `emitter`, and `turbulence` properties. `simulation` takes Fire Pro's simulation options, including its `grid`, `flame`, `smoke`, `motion`, `fuel`, `lighting`, and `rendering` groups. `emitter` accepts the continuous fire emitter's `active`, `emission`, and `velocity` options; the node's `radius` supplies its spherical shape. `turbulence` accepts `active`, `strength`, and `scale`. Most changes apply to the running simulation. Changes to `voxelSize`, `brickSize`, `velocityDivisor`, `smokeDivisor`, `scalarMacCormack`, or `seed`, and removing settings, rebuild it. The voxel budget is limited to eight million.

The default simulation has a one-million-voxel budget and uses half-resolution rendering. It does not supply sound or collision; Fire Pro scene lighting is configurable and disabled by default. Each active fire uses GPU compute and memory, so use sparingly. The standalone `Fire Pro Fireplace` app exposes these settings in its properties.
