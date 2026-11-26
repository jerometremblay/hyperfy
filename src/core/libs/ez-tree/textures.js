import * as THREE from 'three'

const textureLoader = new THREE.TextureLoader()
const textureRoot = '/tree-textures'

const barkSources = {
  birch: {
    ao: `${textureRoot}/bark/birch_ao_1k.jpg`,
    color: `${textureRoot}/bark/birch_color_1k.jpg`,
    normal: `${textureRoot}/bark/birch_normal_1k.jpg`,
    roughness: `${textureRoot}/bark/birch_roughness_1k.jpg`,
  },
  oak: {
    ao: `${textureRoot}/bark/oak_ao_1k.jpg`,
    color: `${textureRoot}/bark/oak_color_1k.jpg`,
    normal: `${textureRoot}/bark/oak_normal_1k.jpg`,
    roughness: `${textureRoot}/bark/oak_roughness_1k.jpg`,
  },
  pine: {
    ao: `${textureRoot}/bark/pine_ao_1k.jpg`,
    color: `${textureRoot}/bark/pine_color_1k.jpg`,
    normal: `${textureRoot}/bark/pine_normal_1k.jpg`,
    roughness: `${textureRoot}/bark/pine_roughness_1k.jpg`,
  },
  willow: {
    ao: `${textureRoot}/bark/willow_ao_1k.jpg`,
    color: `${textureRoot}/bark/willow_color_1k.jpg`,
    normal: `${textureRoot}/bark/willow_normal_1k.jpg`,
    roughness: `${textureRoot}/bark/willow_roughness_1k.jpg`,
  },
}

const leafSources = {
  ash: `${textureRoot}/leaves/ash_color.png`,
  aspen: `${textureRoot}/leaves/aspen_color.png`,
  oak: `${textureRoot}/leaves/oak_color.png`,
  pine: `${textureRoot}/leaves/pine_color.png`,
}

const barkTypes = {
  Bark001: 'oak',
  Bark002: 'birch',
  Bark003: 'pine',
  birch: 'birch',
  oak: 'oak',
  pine: 'pine',
  willow: 'willow',
}

const textureCache = new Map()

function loadTexture(url, color = false) {
  if (!textureCache.has(url)) {
    const loading = textureLoader.loadAsync(url).then(texture => {
      texture.premultiplyAlpha = true
      if (color) texture.colorSpace = THREE.SRGBColorSpace
      return texture
    }).catch(error => {
      textureCache.delete(url)
      throw new Error(`Failed to load tree texture ${url}`, { cause: error })
    })
    textureCache.set(url, loading)
  }
  return textureCache.get(url)
}

/**
 * Fill missing maps using the texture set associated with the tree preset.
 * Bark maps are cloned per asset because EZ-Tree applies each tree's texture
 * scale to the supplied maps. Leaf maps are shared and treated as read-only.
 * @returns {Promise<THREE.Texture[]>} Textures owned by the generated tree asset
 */
export async function applyTreeTextureDefaults(options) {
  const bark = options.bark
  const barkSourcesForType = barkSources[barkTypes[bark?.type] || 'oak']
  const missingBarkMaps = bark?.textured !== false && bark?.maps
    ? Object.entries(barkSourcesForType).filter(([kind]) => !bark.maps[kind])
    : []
  const leaves = options.leaves
  const [maps, leafMap] = await Promise.all([
    Promise.all(missingBarkMaps.map(async ([kind, url]) => [kind, await loadTexture(url, kind === 'color')])),
    leaves && !leaves.map ? loadTexture(leafSources[leaves.type] || leafSources.oak, true) : null,
  ])

  const ownedTextures = []
  for (const [kind, texture] of maps) {
    const clone = texture.clone()
    bark.maps[kind] = clone
    ownedTextures.push(clone)
  }
  if (leafMap) leaves.map = leafMap
  return ownedTextures
}
