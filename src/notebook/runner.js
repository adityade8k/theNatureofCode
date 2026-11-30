import { createP5Runner } from '../modal/runner.js';

export function filesFor(node) {
  return { ...node.files };
}

// An opaque sketch frame cannot depend on same-origin fetch, especially when
// the notebook runs on localhost. Load each dependency once in the host.
const resources=new Map();
function resourceUrl(path) {
  if (!resources.has(path)) {
    const task=fetch(path).then(response=>{
      if(!response.ok)throw new Error('Could not load '+path);
      return response.blob();
    }).then(blob=>new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=()=>reject(new Error('Could not read '+path));
      reader.readAsDataURL(blob);
    })).catch(error=>{resources.delete(path);throw error;});
    resources.set(path,task);
  }
  return resources.get(path);
}

export async function mountSketch(host, files, {nodeId, title, thumbnail=false, isCurrent=()=>true, onStatus=()=>{}}) {
  const runtimeUrls={}, uploadedUrls={};
  const libraries=['p5.min.js'];
  if(files['index.html']?.includes('p5.sound.min.js')) libraries.push('p5.sound.min.js');
  const loading=libraries.map(async name=>{runtimeUrls[name]=await resourceUrl('/runtime/'+name);});
  for(const source of Object.values(files)){
    const name=typeof source==='string' && source.match(/^#UPLOADED_FILE#(?:assets\/)?([^/#]+)#/)?.[1];
    if(name)loading.push(resourceUrl('/assets/'+encodeURIComponent(name)).then(url=>{uploadedUrls[name]=url;}));
  }
  await Promise.all(loading);
  if (!isCurrent()) return () => {};
  const frame=document.createElement('iframe');
  frame.title=title;
  frame.referrerPolicy='no-referrer';
  const usesMedia=!thumbnail && Object.values(files).some(source=>/\b(?:createCapture|getUserMedia)\s*\(/.test(source));
  const cameraPort=document.body.dataset.mediaPort;
  const isolatedLocal=usesMedia && cameraPort && ['localhost','127.0.0.1','[::1]'].includes(location.hostname);
  const previewOrigin=isolatedLocal ? 'http://127.0.0.1:'+cameraPort : null;
  // Media permission requires a non-opaque origin. Local camera sketches run
  // on a separate read-only origin. Ordinary sketches use an opaque sandbox.
  const cameraAllowed=usesMedia && (previewOrigin || !document.body.hasAttribute('data-local-notebook'));
  frame.setAttribute('sandbox',cameraAllowed?'allow-scripts allow-same-origin':'allow-scripts');
  if(cameraAllowed) frame.allow='camera; microphone';
  if(thumbnail) { frame.tabIndex=-1; frame.setAttribute('aria-hidden','true'); }
  const runner=createP5Runner({iframeEl:frame,fitToFrame:true,previewOrigin,runtimeUrls,uploadedUrls});
  runner.onCanvasDim(()=>onStatus('ready','Running'));
  runner.onConsole(({level,args})=>{
    if(level==='error') onStatus('error',args.map(String).join(' ').slice(0,400) || 'Sketch error');
  });
  host.append(frame);
  runner.run({nodeId,files});
  const close=() => { runner.destroy(); frame.remove(); };
  close.thumbnail=()=>new Promise(resolve=>{
    const nonce=crypto.randomUUID();
    const finish=image=>{clearTimeout(timer);off();offError();resolve(image);};
    const off=runner.onThumb((_id,image,key)=>{if(key===nonce)finish(image);});
    const offError=runner.onError((_id,_message,key)=>{if(key===nonce)finish(null);});
    const timer=setTimeout(()=>finish(null),1250);
    runner.requestThumbnail(nonce);
  });
  return close;
}
