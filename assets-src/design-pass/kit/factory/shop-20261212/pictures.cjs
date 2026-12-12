// Run with a local Vite dev server. Render the original models in the game's studio light.
const {chromium}=require(process.env.PLAYWRIGHT);
const fs=require('node:fs');
const out='.scratch/upgrade/delivery';
fs.mkdirSync(out,{recursive:true});
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--use-angle=metal','--enable-gpu','--ignore-gpu-blocklist','--mute-audio']});
try {
const p=await browser.newPage();p.on('pageerror',console.error);
await p.goto(process.env.URL+'src/style.css');
const pics=await p.evaluate(async()=>{
 const T=await import('/node_modules/.vite/deps/three.js');
 const {model,loadModels}=await import('/src/parts/assets.ts');
 await loadModels(['factory-product-bear','factory-delivery-lorry']);
 const r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});
 r.setSize(288,288);r.toneMapping=T.NeutralToneMapping;
 const scene=new T.Scene(),cam=new T.OrthographicCamera(-.58,.58,.58,-.58,.01,50);
 const sun=new T.DirectionalLight('#fff3df',2.6);sun.position.set(-4,8,6);
 const rim=new T.DirectionalLight('#ffffff',1.8);rim.position.set(3,3,-5);
 scene.add(new T.HemisphereLight('#fffaf0','#d9c5ac',2.1),sun,rim);
 const pics={};
 for(const [id,color] of Object.entries({rose:'#ff5fa8',sky:'#5fc8ff',honey:'#ffd23f',mint:'#7dff6b',van:null})){
 const o=color?model('factory-product-bear',{height:1}):model('factory-delivery-lorry',{depth:1.06});
 o.rotation.y=color?-.14:1.15;
 if(color)o.traverse(m=>{if(m.isMesh)m.material.color.set(color)});
 const center=new T.Box3().setFromObject(o).getCenter(new T.Vector3());
 cam.position.copy(center).add(new T.Vector3(0,color?1.6:3.5,8));cam.lookAt(center);
 scene.add(o);r.render(scene,cam);pics[id]=r.domElement.toDataURL('image/webp',.94).split(',')[1];scene.remove(o);
 }
 return pics;
});
for(const [name,data] of Object.entries(pics))fs.writeFileSync(out+'/'+name+'.webp',Buffer.from(data,'base64'));
}finally{await browser.close()}
})();
