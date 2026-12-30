import {readSketchDetails} from './details.js';
import {$,button,icon,el} from './ui.js';
import {filesFor,mountSketch} from './runner.js';

const dialog=$('#sketch'), closeButton=$('#close-sketch'), saveButton=$('#save-sketch');
const titleInput=$('#sketch-title'), descriptionInput=$('#edit-description');
const fileList=$('#sketch-files'), fileHeading=$('#current-file'), code=$('#sketch-code');
const stage=$('#sketch-output'), status=$('#run-status'), runButton=$('#run-sketch'), stopButton=$('#stop-sketch');
const detailsDialog=$('#sketch-details'), detailsForm=$('#details-form');
const detailsTitle=$('#details-title-input'), detailsDescription=$('#details-description');
let finishSession=null;

$('#cancel-details').onclick=()=>detailsDialog.close();
function showMissingDetails(values) {
  detailsTitle.value=titleInput.value;
  detailsDescription.value=descriptionInput.value;
  detailsDialog.showModal();
  (values.missing==='title'?detailsTitle:detailsDescription).focus();
}
function validateDetails() {
  detailsForm.querySelector('[type=submit]').disabled=
    !!readSketchDetails(detailsTitle.value,detailsDescription.value).missing;
}
detailsForm.addEventListener('input',validateDetails);

closeButton.addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close()});
dialog.addEventListener('close',()=>{if(!dialog.open)finishSession?.()});

export async function openWorkbench({node,author,featured,onSave,onClose}){
  if(dialog.open)return;
  finishSession?.();
  const listeners=new AbortController(), options={signal:listeners.signal};
  let files=null, currentFile=null, runVersion=0, unmount=null, codeChanged=false;
  const isOpen=()=>dialog.open && !listeners.signal.aborted;

  $('#sketch-readout').hidden=author;
  $('#sketch-fields').hidden=!author;
  saveButton.hidden=!author;
  $('#sketch-heading').textContent=node.title;
  $('#sketch-description').textContent=node.description||'';
  $('#sketch-description').hidden=!node.description;
  titleInput.value=node.savedTitle??node.title;
  descriptionInput.value=node.description||'';
  $('#feature-sketch').checked=featured;
  $('#edit-scope').textContent=author?'⌘ / Ctrl + Enter to run':'Changes reset when you close this sketch.';
  saveButton.disabled=false;
  fileHeading.textContent='Code';
  fileHeading.removeAttribute('title');
  code.setAttribute('aria-label','Sketch source code');
  code.disabled=true;
  runButton.disabled=true;
  stopButton.disabled=true;

  function report(message,error=false){
    if(status.textContent!==message)status.textContent=message;
    status.classList.toggle('error',error);
  }
  function stop(){
    // Invalidate a run even if its assets are still loading and it has no frame yet.
    runVersion++;
    unmount?.();
    unmount=null;
    stage.replaceChildren();
    stopButton.disabled=true;
  }
  async function run(){
    if(!isOpen() || runButton.disabled)return;
    stop();
    const version=runVersion, snapshot={...files};
    const current=()=>isOpen() && version===runVersion;
    stopButton.disabled=false;
    report('Starting…');
    try{
      const cleanup=await mountSketch(stage,snapshot,{
        nodeId:node.id,title:(author?titleInput.value.trim()||node.title:node.title)+' live output',isCurrent:current,
        onStatus:(kind,message)=>{
          if(!current())return;
          if(kind==='error')stop();
          report(message,kind==='error');
        }
      });
      if(current())unmount=cleanup;
      else cleanup();
    }catch(error){
      if(current()){stop();report(error.message,true)}
    }
  }
  function selectFile(name){
    currentFile=name;
    for(const item of fileList.children){
      if(item.dataset.file===name)item.setAttribute('aria-current','true');
      else item.removeAttribute('aria-current');
    }
    fileHeading.textContent=name;
    fileHeading.title=name;
    const source=files[name], text=typeof source==='string'?source:'';
    const asset=text.startsWith('#UPLOADED_FILE#');
    code.value=asset?text.replace(/^#UPLOADED_FILE#[^#]*#\s*/,''):text;
    code.readOnly=asset || typeof source!=='string';
    code.disabled=false;
    code.setAttribute('aria-label','Sketch source code, '+name);
    code.scrollTop=0;code.scrollLeft=0;
  }

  code.addEventListener('input',()=>{
    if(!currentFile || code.readOnly)return;
    files[currentFile]=code.value;
    codeChanged=true;
    stop();
    report('Stopped · Press Run to preview your changes.');
  },options);
  runButton.addEventListener('click',run,options);
  stopButton.addEventListener('click',()=>{stop();report('Stopped')},options);
  dialog.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey) && event.key==='Enter' && !event.isComposing){
      event.preventDefault();if(!event.repeat)run();
    }
  },options);
  if(author){
    function requestSave(){
      if(!isOpen() || saveButton.disabled || detailsDialog.open)return;
      const values=readSketchDetails(titleInput.value,descriptionInput.value);
      if(values.missing){
        showMissingDetails(values);
        validateDetails();
        return;
      }
      // Preserve the original whitespace of unchanged, nonempty fields.
      const title=titleInput.value===node.title?node.title:values.title;
      const description=descriptionInput.value===node.description?node.description:values.description;
      saveSketch({title,description,featured:$('#feature-sketch').checked});
    }
    async function saveSketch(details){
      const source=files?{...files}:null;
      saveButton.disabled=true;
      try {
        if((codeChanged || !node.thumb) && unmount?.thumbnail)details.thumbnail=await unmount.thumbnail();
        if(!isOpen())return;
        await onSave(source,details);
        if(isOpen())dialog.close();
      } catch(error) {
        if(isOpen()){saveButton.disabled=false;report(error.message,true);}
      }
    }
    saveButton.addEventListener('click',requestSave,options);
    detailsForm.addEventListener('submit',event=>{
      event.preventDefault();
      const values=readSketchDetails(detailsTitle.value,detailsDescription.value);
      if(values.missing)return;
      titleInput.value=values.title;
      descriptionInput.value=values.description;
      detailsDialog.close();
      requestSave();
    },options);
  }
  finishSession=()=>{
    finishSession=null;
    listeners.abort();
    if(detailsDialog.open)detailsDialog.close();
    stop();
    fileList.replaceChildren();
    code.value='';
    files=null;
    onClose?.();
  };
  dialog.showModal();
  closeButton.focus({preventScroll:true});
  report('Loading sketch…');
  try{
    const loaded=await filesFor(node);
    if(!isOpen())return;
    files=loaded;
    const names=Object.keys(files).sort((a,b)=>Number(b==='sketch.js')-Number(a==='sketch.js') || a.localeCompare(b));
    if(!names.length){report('No sketch files',true);return}
    for(const name of names){
      const item=button('',()=>selectFile(name),'file-button');
      item.append(icon('FileCode'),el('span','',name));
      item.dataset.file=name;item.title=name;fileList.append(item);
    }
    selectFile(names[0]);
    runButton.disabled=false;
    await run();
  }catch(error){if(isOpen())report(error.message,true)}
}
