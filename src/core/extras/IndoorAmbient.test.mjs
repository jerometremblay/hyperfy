import assert from 'node:assert/strict'
import test from 'node:test'
import { Object3D, Scene, Vector3 } from 'three'
import { IndoorAmbient } from './IndoorAmbient.js'

test('the indoor ambient follows the house and the live fill property', () => {
  const house = {
    isApp: true,
    data: { id: 'house', blueprint: 'house' },
    blueprint: { props: { interiorFill: 1 } },
    root: new Object3D(),
  }
  const items = new Map([['house', house]])
  const world = {
    stage: { scene: new Scene() },
    entities: { items, get: id => items.get(id) },
    blueprints: { get: () => ({ name: 'Larch House — Wired Lighting Circuits' }) },
  }
  const ambient = new IndoorAmbient(world)
  house.root.position.set(10, 2, -4)
  house.root.rotation.y = 0.7
  house.root.updateMatrixWorld(true)
  ambient.update(0)
  assert.equal(ambient.light.intensity, 0.5)
  assert.equal(ambient.light.color.getHexString(), 'ffd29a')
  assert.ok(new Vector3().setFromMatrixPosition(house.root.matrixWorld)
    .applyMatrix4(ambient.light.houseInverse).length() < 1e-9)
  house.blueprint.props.interiorFill = 2
  ambient.update(1)
  assert.equal(ambient.light.intensity, 1)
  house.blueprint.props.interiorFill = 0
  ambient.update(2)
  assert.equal(ambient.light.intensity, 0)
  house.blueprint.props.interiorFill = 20
  ambient.update(3)
  assert.equal(ambient.light.intensity, 1.5)
  items.clear()
  ambient.update(4)
  assert.equal(ambient.light.intensity, 0)
  ambient.dispose()
  assert.equal(world.stage.scene.children.length, 0)
})
