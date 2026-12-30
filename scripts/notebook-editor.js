// Local authoring only. Vite builds the public viewer from index.html.
import express from 'express';
import multer from 'multer';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serveRuntime } from './p5-runtime.js';

const root=fileURLToPath(new URL('../',import.meta.url)), publicDir=path.join(root,'public');
const app=express(), port=Number(process.env.PORT || 3000);
app.use(serveRuntime);
const etag=bytes=>'"'+createHash('sha256').update(bytes).digest('hex')+'"';
app.use('/api', (req,res,next)=>{
  if (req.method!=='GET' && (req.get('Sec-Fetch-Site')==='cross-site' ||
      (req.get('Origin') && req.get('Origin')!=='http://'+req.get('Host') && req.get('Origin')!=='https://'+req.get('Host')))) {
    return res.sendStatus(403);
  }
  res.set('Cache-Control','no-store');next();
});
app.use('/api',express.json({limit:'25mb'}));

const tables=[
  ['data','save','sketches.json',value=>Array.isArray(value?.roots) && value.nodes && typeof value.nodes==='object' && !Array.isArray(value.nodes)],
  ['textboxes','textboxes','textboxes.json',value=>Array.isArray(value?.textBoxes)],
  ['canvas-images','canvas-images','canvas-images.json',value=>Array.isArray(value?.images)]
];
for (const [get,post,file,valid] of tables) {
  const target=path.join(publicDir,'data',file);
  app.get('/api/'+get,(_req,res)=>{
    const bytes=readFileSync(target);
    res.set('ETag',etag(bytes)).type('application/json').send(bytes);
  });
  app.post('/api/'+post,(req,res)=>{
    const thumbnail=post==='save'?req.body?.thumbnail:null;
    const document=thumbnail?req.body.document:req.body;
    if (!valid(document)) return res.status(400).json({error:'Invalid notebook document'});
    const previous=etag(readFileSync(target));
    if (req.get('If-Match')!==previous) return res.sendStatus(412);
    let thumbnailPath, newThumbnail;
    if(thumbnail){
      const node=Object.hasOwn(document.nodes,thumbnail.id) && document.nodes[thumbnail.id];
      const match=typeof thumbnail.image==='string' && thumbnail.image.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
      if(!node || !match)return res.status(400).json({error:'Invalid sketch thumbnail'});
      const image=Buffer.from(match[1],'base64');
      if(!image.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return res.sendStatus(400);
      const name=createHash('sha256').update(image).digest('hex')+'.png';
      const file=path.join(publicDir,'thumbs',name);
      if(!existsSync(file)){writeFileSync(file,image,{flag:'wx'});newThumbnail=file;}
      node.thumbnailPath=thumbnailPath='/thumbs/'+name;
    }
    const bytes=JSON.stringify(document,null,2)+'\n', temp=target+'.'+randomUUID()+'.tmp';
    try {writeFileSync(temp,bytes,{flag:'wx'});renameSync(temp,target);}
    catch(error){if(newThumbnail)unlinkSync(newThumbnail);throw error;}
    finally {try {unlinkSync(temp);} catch(e) {if(e.code!=='ENOENT') throw e;}}
    res.set('ETag',etag(bytes)).json({ok:true,thumbnailPath});
  });
}
const extensions=new Map([['image/png','.png'],['image/jpeg','.jpg'],['image/gif','.gif'],['image/webp','.webp'],['image/avif','.avif'],['image/bmp','.bmp']]);
const upload=multer({storage:multer.diskStorage({
  destination:path.join(publicDir,'canvas-images'),
  filename:(_req,file,done)=>done(null,randomUUID()+extensions.get(file.mimetype))
}),fileFilter:(_req,file,done)=>done(null,extensions.has(file.mimetype)),limits:{fileSize:25*1024*1024}});
app.post('/api/canvas-image-upload',upload.single('image'),(req,res)=>{
  if (!req.file) return res.status(400).json({error:'Choose a supported image file'});
  res.json({ok:true,path:'/canvas-images/'+req.file.filename});
});

// Browsers allow camera access only in an origin-bearing frame. Give the
// three saved camera sketches a loopback origin with assets and no write API.
const media=express();
media.use(serveRuntime);
media.get('/frame',(_req,res)=>res.type('html').send(`<!doctype html><title>Sketch preview</title><script>
addEventListener('message',function receive(event) {
  if(event.source!==parent || event.data?.type!=='P5_DOCUMENT') return;
  removeEventListener('message',receive);
  document.open();document.write(event.data.html);document.close();
});
parent.postMessage({type:'P5_FRAME_READY'},'*');
</script>`));
media.use('/assets',express.static(path.join(publicDir,'assets')));
const mediaServer=media.listen(0,'127.0.0.1');

app.get(['/','/editor/editor.html'],(req,res)=>{
  const mode=req.path==='/'?'viewer':'editor';
  const page=readFileSync(path.join(root,'index.html'),'utf8').replace('data-notebook-mode="viewer"','data-notebook-mode="'+mode+'" data-local-notebook data-media-port="'+mediaServer.address().port+'"');
  res.set('Cache-Control','no-store').type('html').send(page);
});
app.use(express.static(publicDir,{setHeaders(res){res.set('Access-Control-Allow-Origin','*');}}));
app.use('/src',express.static(path.join(root,'src')));
// Only the default port can move. Honor explicit PORT settings, including 0.
function listen(requestedPort) {
  const server=app.listen(requestedPort,process.env.NOTEBOOK_HOST || '127.0.0.1');
  server.once('error',error=>{
    if(error.code==='EADDRINUSE' && !process.env.PORT && requestedPort===3000){
      console.warn('Port 3000 is busy. Opening the notebook on another local port.');
      listen(0);
    } else {
      mediaServer.close();
      console.error(error.message);
      process.exitCode=1;
    }
  });
  server.once('listening',()=>{
    const address='http://127.0.0.1:'+server.address().port;
    console.log('Editor '+address+'/editor/editor.html');
    console.log('Viewer '+address+'/');
  });
}
listen(port);
