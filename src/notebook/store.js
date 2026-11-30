import { projectNotebook } from './archive.js';

const collections = {
  sketches: { file:'sketches.json', get:'data', post:'save' },
  notes: { file:'textboxes.json', get:'textboxes', post:'textboxes' },
  images: { file:'canvas-images.json', get:'canvas-images', post:'canvas-images' }
};

export async function openNotebook(editor) {
  const documents={}, versions={};
  await Promise.all(Object.entries(collections).map(async ([key,source]) => {
    const response=await fetch(editor ? '/api/'+source.get : '/data/'+source.file,{cache:'no-store'});
    if (!response.ok) throw new Error('Could not open '+source.file+'.');
    documents[key]=await response.json();versions[key]=response.headers.get('ETag');
  }));
  const view=()=>projectNotebook(documents.sketches, documents.notes, documents.images);
  let pending=Promise.resolve();
  async function write(key,update,topology,thumbnail) {
    if (!editor) throw new Error('Open the editor link to save changes.');
    const next=structuredClone(documents[key]);
    // The older files located annotations only by world coordinates. Preserve
    // those chapter memberships before an explicit edit changes the old tree.
    if (topology) {
      const membership={...next.notebook?.annotationChapters};
      for (const ch of view().chapters) for (const item of ch.items) {
        if (!item.chapterId) membership[item.id]=ch.id;
      }
      next.notebook={...next.notebook,annotationChapters:membership};
    }
    update(next);
    const headers={'Content-Type':'application/json'};
    if (versions[key]) headers['If-Match']=versions[key];
    const payload=thumbnail?{document:next,thumbnail}:next;
    const response=await fetch('/api/'+collections[key].post,{method:'POST',headers,body:JSON.stringify(payload)});
    if (response.status===412) throw new Error('This notebook changed in another tab. Reload before saving.');
    if (!response.ok) throw new Error('Could not save '+collections[key].file+'. Your change has not been saved.');
    if(thumbnail)next.nodes[thumbnail.id].thumbnailPath=(await response.json()).thumbnailPath;
    documents[key]=next;versions[key]=response.headers.get('ETag');
  }
  return {view, change(key,update,topology=false,thumbnail=null) {
    const task=pending.then(()=>write(key,update,topology,thumbnail));
    pending=task.catch(()=>{});return task;
  }};
}

export async function uploadCanvasImage(file) {
  const data=new FormData();data.append('image',file);
  const response=await fetch('/api/canvas-image-upload',{method:'POST',body:data});
  if (!response.ok) throw new Error('Could not upload this image.');
  return (await response.json()).path;
}
