import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { deflateRawSync } from 'node:zlib'
globalThis.FileReader = class { readAsArrayBuffer(b){b.arrayBuffer().then(x=>{this.result=x;this.onloadend?.()})} readAsDataURL(b){b.arrayBuffer().then(x=>{this.result=`data:${b.type};base64,${Buffer.from(x).toString('base64')}`;this.onloadend?.()})} }
const root=new THREE.Group(); root.name='Lakeside'
const cache=new Map(); const base=-3.7816707512632854
async function add(id,x,z,y=0,ry=0){if(!cache.has(id)){let b=await readFile(`outputs/lakeside/assets/${id}.glb`);cache.set(id,await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),''))}let obj=cache.get(id).scene.clone();obj.position.set(x,base+y,z);obj.rotation.y=ry;root.add(obj)}
function box(name,color,x,y,z,w,h,d){let m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshStandardMaterial({color,roughness:.9}));m.name=name;m.position.set(x,base+y,z);root.add(m)}
// The shore runs lengthwise: land at negative X, shallow water at positive X.
box('lake water','#4c929c',2.85,.025,0,6.1,.05,34.7)
box('grassy bank','#79915e',-4.15,.07,0,3.55,.14,34.7)
box('sandy shoreline','#c6b485',-1.95,.055,0,1.15,.11,34.7)
// Four dock bays reach from the bank toward the water.
for(let x of [-1.1,.9,2.9]) await add('lake-dock-run-f5380e',x,1,.02,Math.PI/2)
await add('camp-canoe-c65d2a',3.9,-6,.07,.14)
await add('canvas-ridge-tent-f0df0d',-4,-10,.14,0)
await add('heavy-timber-picnic-table-1ac060',-4,-4,.14,.15)
await add('camping-lantern-21d14b',-4,-4,.91,0)
await add('camp-cooler-8ba941',-4.9,-2.8,.14,.2)
await add('stone-ring-campfire-8a0c6f',-3.55,8,.14,0)
await add('folding-camp-chair-2fc7d1',-4.9,7,.14,.8)
await add('folding-camp-chair-2fc7d1',-4.8,9,.14,2.1)
await add('cordwood-pile-b5229b',-4.8,11.2,.14,Math.PI/2)
await add('propped-fishing-rod-072978',-.95,3.4,.14,1.3)
await add('tackle-box-efd0ee',-1.4,3.2,.14,0)
for(const [x,z,r] of [[-.9,-15,.3],[-1,-11,-.5],[-1,13,.5],[-1,16,-.2],[.2,-8,.3],[.4,14,-.2]]) await add('reed-bed-bbbefb',x,z,.1,r)
for(const [x,z,r] of [[3,-14,0],[4,-10,.9],[3.3,7,.3],[4,12,1],[2,15,.6]]) await add('lily-pads-b0c5d0',x,z,.06,r)
for(const [x,z,r] of [[-1.6,-14,.2],[-1.6,-7,.6],[-1.5,5,.3],[-1.6,12,-.3]]) await add('lake-pebbles-6c0359',x,z,.12,r)
const glb=Buffer.from(await new GLTFExporter().parseAsync(root,{binary:true}));await writeFile('outputs/lakeside/lakeside.glb',glb)
const hash=b=>createHash('sha256').update(b).digest('hex');const url=`asset://${hash(glb)}.glb`
const script=Buffer.from('// Static lakeside scene; +Y up, +X right, -Z forward.\n');const scriptUrl=`asset://${hash(script)}.js`
const blueprint={id:'lakeside-scene',version:0,name:'Lakeside Camp',author:'Polyfork and OpenAI',desc:'A detailed lakeside camp assembled from Polyfork Campground & Lake assets.',model:url,script:scriptUrl,props:{promptBoxRequestId:'pXZzaWNqXn',promptBoxTargetEntityId:'WOVQi3RBYN'},preload:false,public:false,locked:false,unique:true,disabled:false,scene:false}
const header=Buffer.from(JSON.stringify({blueprint,assets:[{type:'model',url,size:glb.length,mime:'model/gltf-binary'},{type:'script',url:scriptUrl,size:script.length,mime:'text/javascript'}]}));const len=Buffer.alloc(4);len.writeUInt32LE(header.length);await writeFile('outputs/lakeside/generated.hyp',Buffer.concat([len,header,glb,script]));console.log(JSON.stringify({bytes:glb.length,url,children:root.children.length}))
