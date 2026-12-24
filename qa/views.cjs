// Run from the project root with Playwright on NODE_PATH and Chrome installed.
// node qa/views.cjs LABEL [base URL] [comma separated shots | bench | live]
const fs = require('node:fs');
const { chromium } = require('playwright');
const [label = 'local', url = 'http://127.0.0.1:8630/', mode = 'ridge,axe,boots'] = process.argv.slice(2);
const out = 'output/playwright/' + label;
const width = Number(process.env.W || 1440), height = Number(process.env.H || 810);
const quality = process.env.Q || 'high', seed = 9213;
const shots = {
  ridge: [40, 0, 0.06], axe: [40, -0.21, -0.66, true], boots: [40, 0, -1.43],
  plant: [40,-0.36,-0.68,true], shade: [208,0,-1.28], traverse: [65,-0.36,-0.68,true],
  edge: [40, -0.35, -0.4], trail: [43, 0, -0.82], west: [40, 1.2, -0.12],
  east: [40, -1.02, -0.15], summit: [614, 0, 0.0], back: [510, 3.12, -0.25],
};
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({channel:'chrome', args:['--enable-gpu','--ignore-gpu-blocklist']});
  try {
    const page = await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if(m.type() === 'error'){ errors.push(m.text()); console.error(m.text()); } });
    page.on('response', r => { if(r.status() >= 400) errors.push([r.status(), r.url()]); });
    const realtime = ['bench','live'].includes(mode);
    await page.addInitScript(({seed, realtime})=>{
      let r = seed;
      Math.random = () => ((r = (Math.imul(r, 1664525) + 1013904223) >>> 0) / 4294967296);
      if(!realtime) window.__areteFixedDt = 1/60;
    },{seed,realtime});
    const start = Date.now();
    await page.goto(url + (quality === 'auto' ? '' : '?q='+quality),{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.ARETE?.ready && ARETE.frames >= 3,null,{timeout:60000});
    if(!realtime && process.env.FOV) await page.evaluate(fov=>{
      ARETE.camera.fov=fov;
      ARETE.camera.updateProjectionMatrix();
    }, Number(process.env.FOV));
    const meta = await page.evaluate(()=>{
      const a=ARETE, gl=document.querySelector('canvas').getContext('webgl2');
      return {gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
        fov:a.camera.fov, tier:a.tier(), buffer:[a.post.scene.width,a.post.scene.height],msaa:a.post.scene.samples,
        exposure:a.post.final.uniforms.uExposure.value};
    });
    Object.assign(meta,{seed, url, browser:browser.version(), startupMs:Date.now()-start});
    console.log(meta);
    if (realtime) {
      const duration = Number(process.env.MS || 10000);
      await page.keyboard.down('w');
      // Counterbalance rather than falling into the checkpoint reload.
      await page.evaluate(() => {
        const down = new Set();
        function key(k, on) {
          if (down.has(k) === on) return;
          if (on) down.add(k); else down.delete(k);
          dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { key:k,code:'Key'+k.toUpperCase() }));
        }
        setInterval(() => {
          const g=ARETE.G, lean=3*g.b + g.bV + 1.6*g.lat + 0.6*g.wind.str*g.wind.dir;
          key('a', lean > 0.22); key('d', lean < -0.22);
        },100);
      });
      await page.waitForTimeout(2000);
      const sample = await page.evaluate(async duration=>{
        const frames_ms=[], quality=[], a=ARETE;
        const t0=performance.now();
        let last=null;
        await new Promise(done=>requestAnimationFrame(function frame(t){
          if(last!=null) frames_ms.push(t-last); last=t;
          if(quality.at(-1)?.tier!==a.tier()) quality.push({tier:a.tier(),at:t-t0,width:a.post.scene.width,height:a.post.scene.height,msaa:a.post.scene.samples});
          if(t-t0<duration) requestAnimationFrame(frame); else done();
        }));
        return {frames_ms,quality,state:a.G.state,position:a.G.s,renderer:a.stats?.()};
      },duration);
      const dt=sample.frames_ms.slice().sort((a,b)=>a-b),n=dt.length,quant=p=>dt[Math.floor(p*n)];
      const stats={n, fps:1000*n/dt.reduce((a,b)=>a+b,0),median:quant(.5),p95:quant(.95),p99:quant(.99),over:dt.filter(t=>t>16.67).length,over34:dt.filter(t=>t>34).length,max:dt.at(-1)};
      console.log(stats,sample.quality,sample.state,sample.position);
      fs.writeFileSync(out+'/'+mode+'.json',JSON.stringify({meta,...sample,stats,errors},null,2));
    } else {
      await page.addStyleTag({content:'#title,#hud,#pads{display:none!important}'});
      const views={};
      for (const name of mode.split(',')) {
        const shot=shots[name] || name.split('_').map(Number);
        const view=await page.evaluate(async ([s,yaw,pitch,plant])=>{
          const a=ARETE,g=a.G;
          a.respawn(s);
          a.world.band.update(s, Infinity);
          const reset=()=>{
            Object.assign(g,{mode:'play',handoff:0,t:2,ex:0,phase:0,bobY:0,bobV:0,rollKick:0,shake:0,gY:null,plant:0,plantTarget:0,plantHold:0,axeCD:0,swing:0});
            Object.assign(g.wind,{dir:1,t:0,dur:0,str:0,next:1000});
            a.setLook(yaw,pitch);
          };
          reset();
          const frames=n=>new Promise(done=>requestAnimationFrame(function tick(){ if(--n)requestAnimationFrame(tick);else done(); }));
          await frames(3);
          if(plant) a.plantAxe();
          await frames(28);
          const {position,rotation}=a.camera;
          const info={s:g.s,t:g.t,xyz:position.toArray(),rot:rotation.toArray(),plant:g.plant,stats:a.stats?.()};
          a.post.render(a.scene,a.camera,g.t);
          return {info,png:document.querySelector('canvas').toDataURL()};
        },shot);
        views[name]=view.info;
        fs.writeFileSync(out+'/'+name+'.png',Buffer.from(view.png.split(',')[1],'base64'));
        console.log(name,view.info.s);
      }
      fs.writeFileSync(out+'/views.json',JSON.stringify({meta,views,errors},null,2));
    }
    if(errors.length) throw new Error(JSON.stringify(errors).slice(0,1200));
  }finally {await browser.close();}
})().catch(e=>{console.error(e); process.exitCode=1;});
