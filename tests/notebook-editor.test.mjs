import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('the editor writes only explicit changes and keeps the public entry read-only',async()=>{
  const repo=fileURLToPath(new URL('..',import.meta.url));
  const dir=await mkdtemp(path.join(tmpdir(),'branch-notebook-'));
  const data=path.join(dir,'public/data'),file=name=>path.join(data,name);
  const sketches={version:1,roots:['week'],nodes:{week:{id:'week',kind:'root',children:['one']},
    one:{id:'one',kind:'normal',files:{'sketch.js':'function setup() {}'},thumbnailPath:'/thumbs/old.png'}}};
  const docs={'sketches.json':sketches,'textboxes.json':{version:1,textBoxes:[]},'canvas-images.json':{version:1,images:[]}};
  let child;
  try {
    await mkdir(data,{recursive:true});
    for(const folder of ['canvas-images','thumbs'])await mkdir(path.join(dir,'public',folder));
    for(const [name,doc] of Object.entries(docs))await writeFile(file(name),JSON.stringify(doc));
    await cp(path.join(repo,'scripts'),path.join(dir,'scripts'),{recursive:true});
    await cp(path.join(repo,'index.html'),path.join(dir,'index.html'));
    await writeFile(path.join(dir,'package.json'),'{"type":"module"}');
    await symlink(path.join(repo,'node_modules'),path.join(dir,'node_modules'),'dir');
    child=spawn(process.execPath,['scripts/notebook-editor.js'],{cwd:dir,env:{...process.env,PORT:'0',NOTEBOOK_HOST:'127.0.0.1'}});
    const [message]=await once(child.stdout,'data');
    const port=String(message).match(/Editor http:\/\/127\.0\.0\.1:(\d+)\/editor\/editor\.html/)[1],base='http://127.0.0.1:'+port;
    const get=url=>fetch(base+url);
    const save=(url,etag,content)=>fetch(base+url,{method:'POST',headers:{'Content-Type':'application/json','If-Match':etag},body:JSON.stringify(content)});
    assert.match(await (await get('/')).text(),/data-notebook-mode="viewer"/);
    const editor=await (await get('/editor/editor.html')).text();
    assert.match(editor,/data-notebook-mode="editor"/);
    assert.doesNotMatch(editor,/mode-switch|Author demo|Visitor demo/i);
    const mediaPort=editor.match(/data-media-port="(\d+)"/)[1];
    assert.equal((await fetch('http://127.0.0.1:'+mediaPort+'/api/save',{method:'POST'})).status,404);
    assert.match(await (await get('/runtime/p5.min.js')).text(),/p5.js v1\.9\.0/);
    for(const [name,doc] of Object.entries(docs))assert.equal(await readFile(file(name),'utf8'),JSON.stringify(doc));
    const version=(await get('/api/textboxes')).headers.get('etag');
    const changed={version:1,textBoxes:[{id:'note',text:'Look at these two sketches',chapterId:'week'}]};
    assert.equal((await save('/api/textboxes',version,changed)).status,200);
    assert.equal((await save('/api/textboxes',version,docs['textboxes.json'])).status,412);
    assert.deepEqual(await (await get('/data/textboxes.json')).json(),changed);
    assert.equal(await readFile(file('sketches.json'),'utf8'),JSON.stringify(sketches));
    const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jac0AAAAASUVORK5CYII=';
    const bytes=Buffer.from(png,'base64'),form=new FormData();
    form.append('image',new Blob([bytes],{type:'image/png'}),'example.png');
    const upload=await fetch(base+'/api/canvas-image-upload',{method:'POST',body:form});
    assert.equal(upload.status,200);
    const {path:src}=await upload.json();
    assert.deepEqual(Buffer.from(await (await get(src)).arrayBuffer()),bytes);
    const picture={version:1,images:[{id:'picture',chapterId:'week',src}]};
    assert.equal((await save('/api/canvas-images',(await get('/api/canvas-images')).headers.get('etag'),picture)).status,200);
    const saved=await save('/api/save',(await get('/api/data')).headers.get('etag'),{document:sketches,thumbnail:{id:'one',image:'data:image/png;base64,'+png}});
    assert.equal(saved.status,200);
    const {thumbnailPath}=await saved.json();
    assert.match(thumbnailPath,/^\/thumbs\/[a-f0-9]{64}\.png$/);
    assert.deepEqual(Buffer.from(await (await get(thumbnailPath)).arrayBuffer()),bytes);
    const updated=await (await get('/data/sketches.json')).json();
    assert.deepEqual(updated.nodes.one,{...sketches.nodes.one,thumbnailPath});
    assert.deepEqual((await readdir(data)).sort(),Object.keys(docs).sort());
  } finally {
    if(child && child.exitCode===null){const ended=once(child,'exit');child.kill();await ended;}
    await rm(dir,{recursive:true,force:true});
  }
});
