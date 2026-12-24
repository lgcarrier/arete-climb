// Capture the live director through the WebGL canvas at fixed simulation
// intervals. This silent render is for inspecting movement, not benchmarking.
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { once } = require('node:events');
const url = process.argv[2] || 'http://127.0.0.1:8630/';
const out = 'output/playwright';
const fps = 30, seconds = 16;
(async () => {
  fs.mkdirSync(out, { recursive:true });
  const browser = await chromium.launch({channel:'chrome', args:['--enable-gpu','--ignore-gpu-blocklist']});
  const encoder = spawn('ffmpeg', ['-loglevel','error','-y','-f','image2pipe','-framerate',String(fps),
    '-vcodec','mjpeg','-i','-','-an','-c:v','libx264','-preset','fast','-crf','16','-pix_fmt','yuv420p',
    '-movflags','+faststart',out+'/arete.mp4'], {stdio:['pipe','ignore','inherit']});
  const done = once(encoder,'close');
  try {
    const page = await browser.newPage({viewport:{width:1440,height:810}});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.addInitScript(fps=>{
      let r=9213;
      Math.random=()=>((r=(Math.imul(r,1664525)+1013904223)>>>0)/4294967296);
      window.__areteFixedDt=1/fps;
      window.requestAnimationFrame=f=>{window.renderStep=f;return 1;};
    },fps);
    await page.goto(url+'?q=high');
    await page.waitForFunction(()=>window.ARETE?.ready && window.renderStep,null,{polling:50});
    for(let i=0;i<seconds*fps;i++){
      const data=await page.evaluate(()=>{
        renderStep(performance.now());
        return document.querySelector('canvas').toDataURL('image/jpeg',0.955);
      });
      if(errors.length) throw new Error(errors.join('\n'));
      const jpeg=Buffer.from(data.split(',')[1],'base64');
      if(!encoder.stdin.write(jpeg)) await once(encoder.stdin,'drain');
    }
    console.log(await page.evaluate(()=>({seconds:ARETE.G.t,frames:ARETE.frames,s:ARETE.G.s})));
  } finally {
    encoder.stdin.end();
    await browser.close();
  }
  if ((await done)[0]) throw new Error('ffmpeg encoding failed');
})().catch(e=>{console.error(e);process.exitCode=1;});
