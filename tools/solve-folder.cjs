const fs=require('fs'), path=require('path'), {PNG}=require('pngjs');
const L=require(__dirname+'/../dist/qr-core.cjs');
const dir=process.argv[2];
const files=fs.readdirSync(dir).filter(f=>f.endsWith('.png')&&f!=='out.png');
const tiles=files.map(f=>{
  const p=PNG.sync.read(fs.readFileSync(path.join(dir,f)));
  const b=new Uint8Array(p.width*p.height);
  for(let i=0;i<p.width*p.height;i++) b[i]=p.data[i*4]<128?1:0;
  return {name:f,w:p.width,h:p.height,bits:b};
});
const t0=Date.now();
let out={solved:false};
try{
  const o={}; if(process.env.CAP) o.maxSolutions=+process.env.CAP;
  const res=L.solve(tiles,o);
  const b=res.results[0];
  out={solved:!!(b&&b.decoded), payload:b&&b.decoded, errors:b&&b.errors,
       version:res.version, sols:res.results.length, nodes:res.nodes};
}catch(e){ out={solved:false, error:e.message}; }
out.ms=Date.now()-t0; out.tiles=tiles.length;
console.log(JSON.stringify(out));
