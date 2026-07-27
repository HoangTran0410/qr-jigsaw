const fs=require('fs'),{PNG}=require('pngjs');const S=require(__dirname+'/../dist/qr-core.cjs');
const h=fs.readFileSync(__dirname+'/test-reassembly.cjs','utf8').replace(/^const img=[\s\S]*$/m,'');
eval(h.replace(/^const fs=.*$|^const \{PNG\}.*$|^const S=.*$/gm,''));
let pass=0,tot=0;
for(const f of fs.readdirSync(__dirname+'/fixtures/qrs').filter(x=>x.endsWith('.png'))){
  if(f.includes('_vM')) continue;
  const img=loadBits(__dirname+'/fixtures/qrs/'+f);
  for(const [parts,seed] of [[2,5],[3,9],[4,13],[4,21]]){
    if(img.w/parts<40) continue;
    tot++; if(run(`${f} ${parts}×${parts} s${seed}`,img,parts,seed)) pass++;
  }
}
const big=loadBits(__dirname+'/fixtures/qr-goc.png');
for(const seed of [1,7,42,99]){tot++; if(run('v40 s'+seed,big,4,seed))pass++;}
console.log(`\nĐáp án đúng nằm trong danh sách: ${pass}/${tot}`);
process.exit(pass === tot ? 0 : 1);
