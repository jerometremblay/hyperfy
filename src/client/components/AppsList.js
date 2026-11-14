import { css } from '@firebolt-dev/css'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BoxIcon,
  BrickWallIcon,
  CrosshairIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  FolderPlusIcon,
  PencilIcon,
  Trash2Icon,
  EyeIcon,
  EyeOffIcon,
  FileCode2Icon,
  HardDriveIcon,
  HashIcon,
  OctagonXIcon,
  Rows3Icon,
  SettingsIcon,
  TriangleIcon,
} from 'lucide-react'

import { cls } from './cls'
import { orderBy } from 'lodash-es'
import { formatBytes } from '../../core/extras/formatBytes'
import { useRank } from './useRank'

const defaultStats = {
  geometries: 0,
  triangles: 0,
  textureBytes: 0,
  fileBytes: 0,
}

export function AppsList({ world, query, perf, hidden, refresh, setRefresh }) {
  const { isBuilder } = useRank(world, world.entities.player)
  const [groups, setGroups] = useState(world.settings.appGroups)
  const [collapsed, setCollapsed] = useState({})
  const [drag, setDrag] = useState(null)
  useEffect(() => {
    const update = changes => {
      if (changes.appGroups) setGroups(changes.appGroups.value)
    }
    world.settings.on('change', update)
    return () => world.settings.off('change', update)
  }, [world])
  const saveGroups = value => {
    if (world.settings.set('appGroups', value, true)) setGroups(value)
    else window.alert('Could not save groups. Check group names and the number of groups or apps.')
  }
  const createGroup = parent => {
    const name = window.prompt('Group name')?.trim()
    if (!name) return
    saveGroups({ ...groups, groups: [...groups.groups, { id: crypto.randomUUID(), name, parent }] })
    if (parent) setCollapsed(value => ({ ...value, [parent]: false }))
  }
  const move = parent => {
    if (!drag) return
    if (drag.type === 'app') {
      const apps = { ...groups.apps }
      if (parent) apps[drag.id] = parent
      else delete apps[drag.id]
      saveGroups({ ...groups, apps })
    } else {
      let ancestor = parent
      while (ancestor) {
        if (ancestor === drag.id) return
        ancestor = groups.groups.find(group => group.id === ancestor)?.parent
      }
      saveGroups({
        ...groups,
        groups: groups.groups.map(group => (group.id === drag.id ? { ...group, parent } : group)),
      })
    }
    if (parent) setCollapsed(value => ({ ...value, [parent]: false }))
    setDrag(null)
  }
  const [sort, setSort] = useState('count')
  const [asc, setAsc] = useState(false)
  const [target, setTarget] = useState(null)
  const [, setProfileVersion] = useState(0)
  useEffect(() => {
    world.profiler.setAppsView(perf && !hidden)
    return () => world.profiler.setAppsView(false)
  }, [world, perf, hidden])
  useEffect(() => {
    if (!perf) return
    const update = () => setProfileVersion(n => n + 1)
    world.profiler.on('change', update)
    return () => world.profiler.off('change', update)
  }, [world, perf])
  let items = useMemo(() => {
    const itemMap = new Map() // id -> { blueprint, count }
    let items = []
    for (const [_, entity] of world.entities.items) {
      if (!entity.isApp) continue
      const blueprint = world.blueprints.get(entity.data.blueprint)
      if (!blueprint) continue // still loading?
      if (!blueprint.model) continue // corrupt app?
      let item = itemMap.get(blueprint.id)
      if (!item) {
        let count = 0
        const type = blueprint.model.endsWith('.vrm') ? 'avatar' : 'model'
        const model = world.loader.get(type, blueprint.model)
        const stats = model?.getStats() || defaultStats
        const name = blueprint.name || '-'
        item = {
          blueprint,
          keywords: name.toLowerCase(),
          name,
          count,
          geometries: stats.geometries.size,
          triangles: stats.triangles,
          textureBytes: stats.textureBytes,
          textureSize: formatBytes(stats.textureBytes),
          code: blueprint.script ? 1 : 0,
          fileBytes: stats.fileBytes,
          fileSize: formatBytes(stats.fileBytes),
        }
        itemMap.set(blueprint.id, item)
      }
      item.count++
    }
    for (const [_, item] of itemMap) {
      items.push(item)
    }
    return items
  }, [refresh])
  {
    const profiler = world.profiler
    const samples = new Map(profiler.rows.map(row => [row.id, row]))
    const totals = new Map()
    if (perf && profiler.active && profiler.allowed()) {
      for (const entity of world.entities.items.values()) {
        const row = samples.get(entity.data.id)
        if (!entity.isApp || !row) continue
        const id = entity.data.blueprint
        const total = totals.get(id) || {
          cpu: 0,
          serverCpu: 0,
          network: 0,
          lights: 0,
          samples: 0,
          serverMissing: false,
        }
        total.samples++
        total.cpu += row.cpu
        total.network += row.network
        total.lights += row.lights
        if (row.serverCpu == null || !profiler.serverReady()) total.serverMissing = true
        else total.serverCpu += row.serverCpu
        totals.set(id, total)
      }
    }
    items = items.map(item => {
      const sample = totals.get(item.blueprint.id)
      const total = sample?.samples === item.count ? sample : null
      return {
        ...item,
        cpu: total?.cpu ?? null,
        serverCpu: total && !total.serverMissing ? total.serverCpu : null,
        network: total?.network ?? null,
        lights: total?.lights ?? null,
      }
    })
  }
  items = useMemo(() => {
    let newItems = items
    if (query) {
      query = query.toLowerCase()
      newItems = newItems.filter(item => item.keywords.includes(query))
    }
    newItems = orderBy(newItems, sort, asc ? 'asc' : 'desc')
    return newItems
  }, [items, sort, asc, query])
  useEffect(() => {
    function onChange() {
      setRefresh(n => n + 1)
    }
    world.entities.on('added', onChange)
    world.entities.on('removed', onChange)
    world.blueprints.on('modify', onChange)
    return () => {
      world.entities.off('added', onChange)
      world.entities.off('removed', onChange)
      world.blueprints.off('modify', onChange)
    }
  }, [])
  const reorder = key => {
    if (sort === key) {
      setAsc(!asc)
    } else {
      setSort(key)
      setAsc(false)
    }
  }
  useEffect(() => {
    return () => world.target.hide()
  }, [])
  const getClosest = item => {
    // find closest entity
    const playerPosition = world.rig.position
    let closestEntity
    let closestDistance = null
    for (const [_, entity] of world.entities.items) {
      if (entity.blueprint === item.blueprint) {
        const distance = playerPosition.distanceTo(entity.root.position)
        if (closestDistance === null || closestDistance > distance) {
          closestEntity = entity
          closestDistance = distance
        }
      }
    }
    return closestEntity
  }
  const toggleTarget = item => {
    if (target === item) {
      world.target.hide()
      setTarget(null)
      return
    }
    const entity = getClosest(item)
    if (!entity) return
    world.target.show(entity.root.position)
    setTarget(item)
  }
  const inspect = item => {
    const entity = getClosest(item)
    world.ui.setApp(entity)
    // world.ui.setMenu({ type: 'app', app: entity })
  }
  const toggle = item => {
    const blueprint = world.blueprints.get(item.blueprint.id)
    const version = blueprint.version + 1
    const disabled = !blueprint.disabled
    world.blueprints.modify({ id: blueprint.id, version, disabled })
    world.network.send('blueprintModified', { id: blueprint.id, version, disabled })
    setRefresh(n => n + 1)
  }
  return (
    <div
      className={cls('appslist', { hideperf: !perf })}
      css={css`
        flex: 1;
        display: table;
        width: ${perf ? 'max-content' : '100%'};
        min-width: 100%;
        .appslist-toolbar {
          display: table-caption;
          padding: 0.45rem 1rem;
          border-bottom: 1px solid rgba(255, 255, 255, 0.05);
        }
        .appslist-toolbar button,
        .group-action {
          appearance: none;
          border: 0;
          background: transparent;
          font: inherit;
          cursor: pointer;
        }
        .appslist-toolbar button {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0.3rem 0;
          color: #a6a9ba;
          font-size: 0.9375rem;
        }
        .appslist-toolbar button:hover,
        .group-action:hover {
          color: white;
        }
        .group-row {
          background: rgba(255, 255, 255, 0.025);
        }
        .group-row .name {
          white-space: nowrap;
        }
        .group-label {
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          padding: 0;
          color: rgba(255, 255, 255, 0.8);
        }
        .group-controls {
          display: inline-flex;
          margin-left: 0.75rem;
          gap: 0.5rem;
        }
        .group-controls .group-action {
          display: inline-flex;
          padding: 0;
          color: #5d6077;
        }
        .group-controls .group-action:hover {
          color: white;
        }
        .drop-root {
          display: inline-block;
          margin-left: 1rem;
          padding: 0.3rem 0.55rem;
          border: 1px dashed #5d6077;
          border-radius: 0.3rem;
          color: #a6a9ba;
          font-size: 0.875rem;
        }
        .appslist-head {
          display: table-row;
        }
        .appslist-headitem {
          display: table-cell;
          position: sticky;
          top: 0;
          padding: 0.6rem 0.5rem;
          vertical-align: middle;
          border-bottom: 1px solid rgba(255, 255, 255, 0.05);
          font-size: 1rem;
          font-weight: 500;
          white-space: nowrap;
          text-align: right;
          &.name {
            padding-left: 1rem;
          }
          &:hover:not(.active) {
            cursor: pointer;
          }
          &.active {
            color: #4088ff;
          }
        }
        .appslist-rows {
          display: table-row-group;
        }
        .appslist-row {
          display: table-row;
          &:hover {
            cursor: pointer;
            background: rgba(255, 255, 255, 0.03);
          }
        }
        .appslist-rowitem {
          display: table-cell;
          padding: 0.6rem 0.5rem;
          vertical-align: middle;
          font-size: 1rem;
          color: rgba(255, 255, 255, 0.8);
          white-space: nowrap;
          text-align: right;
          &.name {
            padding-left: 1rem;
            text-align: left;
          }
          &.actions {
            padding-right: 1rem;
          }
        }
        .appslist-action {
          display: inline-flex;
          border: 0;
          padding: 0;
          background: transparent;
          margin-left: 0.625rem;
          color: #5d6077;
          &.active {
            color: white;
          }
          &:hover {
            cursor: pointer;
          }
        }
        &.hideperf {
          .appslist-head {
            display: none;
          }
          .appslist-rowitem {
            &.count,
            &.code,
            &.geometries,
            &.triangles,
            &.textureSize,
            &.fileSize,
            &.profile {
              display: none;
            }
          }
        }
      `}
    >
      {isBuilder && (
        <div className='appslist-toolbar'>
          <button type='button' onClick={() => createGroup(null)}>
            <FolderPlusIcon size='1rem' /> Group
          </button>
          {drag && (
            <span
              className='drop-root'
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault()
                move(null)
              }}
            >
              Drop here for root
            </span>
          )}
        </div>
      )}
      <div className='appslist-head'>
        <div
          className={cls('appslist-headitem name', { active: sort === 'name' })}
          onClick={() => reorder('name')}
          title='Name'
        >
          <span></span>
        </div>
        <div
          className={cls('appslist-headitem count', { active: sort === 'count' })}
          onClick={() => reorder('count')}
          title='Instances'
        >
          <HashIcon size='1.125rem' />
        </div>
        <div
          className={cls('appslist-headitem geometries', { active: sort === 'geometries' })}
          onClick={() => reorder('geometries')}
          title='Geometries'
        >
          <BoxIcon size='1.125rem' />
        </div>
        <div
          className={cls('appslist-headitem triangles', { active: sort === 'triangles' })}
          onClick={() => reorder('triangles')}
          title='Triangles'
        >
          <TriangleIcon size='1.125rem' />
        </div>
        <div
          className={cls('appslist-headitem textureSize', { active: sort === 'textureBytes' })}
          onClick={() => reorder('textureBytes')}
          title='Texture Memory Size'
        >
          <BrickWallIcon size='1.125rem' />
        </div>
        <div
          className={cls('appslist-headitem code', { active: sort === 'code' })}
          onClick={() => reorder('code')}
          title='Code'
        >
          <FileCode2Icon size='1.125rem' />
        </div>
        <div
          className={cls('appslist-headitem fileSize', { active: sort === 'fileBytes' })}
          onClick={() => reorder('fileBytes')}
          title='File Size'
        >
          <HardDriveIcon size={16} />
        </div>
        {[
          ['cpu', 'Client CPU', 'Client script CPU (ms/s), summed across instances'],
          ['serverCpu', 'Server CPU', 'Server script CPU (ms/s), summed across instances'],
          ['network', 'Network', 'Network traffic (B/s), summed across instances'],
          ['lights', 'Lights', 'Mounted lights, summed across instances'],
        ].map(([key, label, title]) => (
          <div
            key={key}
            className={cls('appslist-headitem profile', { active: sort === key })}
            onClick={() => reorder(key)}
            title={title}
          >
            {label}
          </div>
        ))}
        <div className='appslist-headitem actions' />
      </div>
      <div className='appslist-rows'>{renderGroups(null, 0)}</div>
    </div>
  )

  function renderGroups(parent, depth) {
    return (
      <>
        {groups.groups
          .filter(group => group.parent === parent)
          .map(group => (
            <div key={group.id} style={{ display: 'contents' }}>
              <div
                className='appslist-row group-row'
                draggable={isBuilder}
                onDragStart={e => {
                  e.stopPropagation()
                  setDrag({ type: 'group', id: group.id })
                  e.dataTransfer.setData('text/plain', 'app-group-move')
                  e.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => setDrag(null)}
                onDragOver={e => {
                  if (isBuilder) e.preventDefault()
                }}
                onDrop={e => {
                  e.preventDefault()
                  e.stopPropagation()
                  move(group.id)
                }}
              >
                <div className='appslist-rowitem name' style={{ paddingLeft: `${1 + depth}rem` }}>
                  <button
                    type='button'
                    className='group-action group-label'
                    onClick={() => setCollapsed(value => ({ ...value, [group.id]: !value[group.id] }))}
                    aria-label={`${collapsed[group.id] ? 'Expand' : 'Collapse'} ${group.name}`}
                  >
                    {collapsed[group.id] && !query ? <ChevronRightIcon size='1rem' /> : <ChevronDownIcon size='1rem' />}
                    <FolderIcon size='1rem' /> {group.name}
                  </button>
                  {isBuilder && (
                    <span className='group-controls'>
                      <button
                        type='button'
                        className='group-action'
                        title='Add subgroup'
                        onClick={() => createGroup(group.id)}
                      >
                        <FolderPlusIcon size='1rem' />
                      </button>
                      <button
                        type='button'
                        className='group-action'
                        title='Rename group'
                        onClick={() => {
                          const name = window.prompt('Group name', group.name)?.trim()
                          if (name)
                            saveGroups({
                              ...groups,
                              groups: groups.groups.map(g => (g.id === group.id ? { ...g, name } : g)),
                            })
                        }}
                      >
                        <PencilIcon size='1rem' />
                      </button>
                      <button
                        type='button'
                        className='group-action'
                        title='Delete group; move contents to parent'
                        onClick={() => {
                          if (!window.confirm(`Delete ${group.name}? Its contents will move to its parent.`)) return
                          const apps = { ...groups.apps }
                          for (const id of Object.keys(apps))
                            if (apps[id] === group.id) {
                              if (group.parent) apps[id] = group.parent
                              else delete apps[id]
                            }
                          saveGroups({
                            groups: groups.groups
                              .filter(g => g.id !== group.id)
                              .map(g => (g.parent === group.id ? { ...g, parent: group.parent } : g)),
                            apps,
                          })
                        }}
                      >
                        <Trash2Icon size='1rem' />
                      </button>
                    </span>
                  )}
                </div>
                {[
                  'count',
                  'geometries',
                  'triangles',
                  'textureSize',
                  'code',
                  'fileSize',
                  'profile',
                  'profile',
                  'profile',
                  'profile',
                  'actions',
                ].map((column, index) => (
                  <div key={index} className={`appslist-rowitem ${column}`} />
                ))}
              </div>
              {(!collapsed[group.id] || query) && renderGroups(group.id, depth + 1)}
            </div>
          ))}
        {items
          .filter(item => (groups.apps[item.blueprint.id] || null) === parent)
          .map(item => (
            <div
              key={item.blueprint.id}
              className='appslist-row'
              draggable={isBuilder}
              onDragStart={e => {
                setDrag({ type: 'app', id: item.blueprint.id })
                e.dataTransfer.setData('text/plain', 'app-group-move')
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragEnd={() => setDrag(null)}
            >
              <div
                style={{ paddingLeft: `${1 + depth}rem` }}
                className='appslist-rowitem name'
                onClick={() => inspect(item)}
                title={item.name}
              >
                <span>{item.name}</span>
              </div>
              <div className='appslist-rowitem count'>
                <span>{item.count}</span>
              </div>
              <div className='appslist-rowitem geometries'>
                <span>{item.geometries}</span>
              </div>
              <div className='appslist-rowitem triangles'>
                <span>{formatNumber(item.triangles)}</span>
              </div>
              <div className='appslist-rowitem textureSize'>
                <span>{item.textureSize}</span>
              </div>
              <div className='appslist-rowitem code'>
                <span>{item.code ? 'Yes' : 'No'}</span>
              </div>
              <div className='appslist-rowitem fileSize'>
                <span>{item.fileSize}</span>
              </div>
              {['cpu', 'serverCpu', 'network', 'lights'].map(key => (
                <div key={key} className='appslist-rowitem profile'>
                  <span>{item[key] == null ? '—' : String(Math.round(item[key] * 100) / 100)}</span>
                </div>
              ))}
              <div className={'appslist-rowitem actions'}>
                {!item.blueprint.scene && (
                  <>
                    <div
                      className={cls('appslist-action', { active: item.blueprint.disabled })}
                      onClick={() => toggle(item)}
                    >
                      <OctagonXIcon size='1rem' />
                    </div>
                    <div
                      className={cls('appslist-action', { active: target === item })}
                      onClick={() => toggleTarget(item)}
                    >
                      <CrosshairIcon size='1rem' />
                    </div>
                  </>
                )}
              </div>
            </div>
          ))}
      </>
    )
  }
}

function formatNumber(num) {
  if (num === null || num === undefined || isNaN(num)) {
    return '0'
  }
  const million = 1000000
  const thousand = 1000
  let result
  if (num >= million) {
    result = (num / million).toFixed(1) + 'M'
  } else if (num >= thousand) {
    result = (num / thousand).toFixed(1) + 'K'
  } else {
    result = Math.round(num).toString()
  }
  return result
    .replace(/\.0+([KM])?$/, '$1') // Replace .0K with K or .0M with M
    .replace(/(\.\d+[1-9])0+([KM])?$/, '$1$2') // Trim trailing zeros (1.50M → 1.5M)
}
