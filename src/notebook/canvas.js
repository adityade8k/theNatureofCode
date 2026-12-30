import {$,el,button,svg,position,size,plainNote,richNote,icon,renderIcons} from './ui.js';
import {filesFor,mountSketch} from './runner.js';
import {openWorkbench} from './workbench.js';
import {layoutProcessMap,layoutProcessItems,annotationWidth,processWire,previewGuide} from './process-map.js';

import {formatText,formattingControls,layoutCover} from './typography.js';
import { coverId, addChapter, addSketch, deleteSketch, setFeatured } from './archive.js';
import { openNotebook, uploadCanvasImage } from './store.js';
import { CANVAS_INTRO_CONFIG } from '../config.js';

renderIcons();
const author=document.body.dataset.notebookMode==='editor';
document.body.classList.toggle('author',author);
const vp=$('#viewport'), canvas=$('#canvas'), plane=$('#plane'), cover=$('#cover'), info=$('#info');
const root=document.documentElement, sectionName=$('#current-section'), deleteDialog=$('#delete-dialog');
const leftPanRoom=24; // Screen pixels from the opening position to the native scroll limit.
let store, book, selected=null, activeChapter=null, zoom=1;
let nodes=new Map(), owners=new Map(), wires=[], tiles=[], parts=new Map();
let activeTrace=null, lockedTrace=null, selectedHero=null, stopHover=()=>{}, hoverJob=0, hoverTimer=0, toastTimer=0;
let placement=null, infoOnClose=null;
let pan=null;
let viewFrame=0;
let baseFit=1, scale=1, planeWidth=0, planeHeight=0, referenceWidth=1;
let renderedCompact=false, renderedViewportWidth=0, lastDockTop=null;
const minNoteWidth=96;
const compactMap=()=>vp.clientWidth<=700;
const whenMotionOK=()=>!matchMedia('(prefers-reduced-motion: reduce)').matches;
const safeId=()=> 'n'+crypto.randomUUID();
const caught=task=>task.catch(error=>{toast(error.message);if(book)renderAll()});
async function save(key,update,topology=false,thumbnail=null){
  await store.change(key,update,topology,thumbnail);
  const chapterId=activeChapter?.id;
  book=store.view();
  activeChapter=book.chapters.find(ch=>ch.id===chapterId)||book.cover;
  renderAll();
}
function saveItem(ch,item,fields){
  if(item.field){
    return save('sketches',raw=>{
      const meta=raw.notebook??={};
      const styles=meta.styles??={};
      const {text,...style}=fields;
      if(text!==undefined)meta[item.field]=text;
      styles[item.field]={...styles[item.field],...style};
    });
  }
  const image=item.type==='image',key=image?'images':'notes',list=image?'images':'textBoxes';
  return save(key,raw=>{
    const record=raw[list].find(i=>i.id===item.id);
    if(!record)throw new Error('This item is no longer in the chapter.');
    Object.assign(record,{chapterId:ch.id},fields);
  });
}
function names(){
  nodes=new Map();owners=new Map();
  for(const chapter of book.chapters){
    for(const node of chapter.nodes){nodes.set(node.id,node);owners.set(node.id,chapter)}
  }
  for(const node of book.unplaced)nodes.set(node.id,node);
}
function pathTo(id) {
  const arr=[],visited=new Set();
  while(id && nodes.has(id)&&!visited.has(id)){visited.add(id);const n=nodes.get(id);arr.unshift(n);id=n.from}
  return arr;
}
function toast(message){clearTimeout(toastTimer);const t=$('#toast');t.textContent=message;t.hidden=false;toastTimer=setTimeout(()=>{t.hidden=true},3200)}
function showInfo(title,content,onClose=null){
  if(info.open)info.close();
  $('#info-title').textContent=title;info.setAttribute('aria-labelledby','info-title');
  $('#info-body').replaceChildren(content);infoOnClose=onClose;info.showModal();
}
info.addEventListener('close',()=>{const done=infoOnClose;infoOnClose=null;if(done)done()});
$('#close-info').onclick=()=>info.close();
info.addEventListener('click',e=>{if(e.target===info)info.close()});
$('#close-delete').onclick=()=>deleteDialog.close('cancel');
deleteDialog.addEventListener('click',e=>{if(e.target===deleteDialog)deleteDialog.close('cancel')});

function miniMap(chapter){
  const process=parts.get(chapter.id).process;
  const map=svg('svg',{viewBox:'0 0 205 81','aria-hidden':'true'});
  const sx=188/process.width,sy=70/process.height;
  const lines=svg('g',{transform:'translate(6 5) scale('+sx+' '+sy+')'});
  for(const entry of process.entries){
    if(!entry.parent)continue;
    lines.append(svg('path',{d:processWire(entry.parent,entry,process.vertical),stroke:'var(--wire)','stroke-width':.7,'vector-effect':'non-scaling-stroke',fill:'none'}));
  }
  map.append(lines);
  for(const entry of process.entries){
    map.append(svg('rect',{x:6+(entry.x+entry.thumb/2)*sx-1.6,y:5+(entry.y+entry.thumb/2)*sy-1.3,width:3.2,height:2.6,fill:'var(--body)'}));
  }
  if(process.group){
    const group=process.group;
    for(const item of group.items.values()){
      map.append(svg('circle',{cx:6+(group.x+item.x+group.thumb/2)*sx,cy:5+(group.y+item.y+group.thumb/2)*sy,r:2.2,fill:'var(--ink)'}));
    }
  }
  return map;
}
function chaptersDialog(){
  const list=el('div','chapter-list');
  if(author){
    const create=button('',()=>{info.close();newChapter()},'tool new-chapter');
    create.append(icon('Plus'),'New chapter');list.append(create);
  }
  for(const ch of [book.cover,...book.chapters]){
    const isCover=ch===book.cover;
    const row=button('',()=>{info.close();jumpChapter(ch)},'index-row'),name=el('span');
    if(isCover)name.append(el('strong','',ch.title));
    else name.append(el('small','',ch.label),el('strong','',ch.title));
    const count=el('span','',isCover?'':ch.nodes.length+(ch.nodes.length===1?' sketch':' sketches'));
    if(activeChapter===ch){
      row.setAttribute('aria-current','location');
      count.append(icon('Check'));
    }
    row.append(isCover?icon('FileText'):miniMap(ch),name,count);
    list.append(row);
  }
  showInfo('Chapters',list);
}
function goCover(){
  if(!book)return;
  if(placement)cancelPlacement();
  vp.scrollTo({left:leftPanRoom,top:0,behavior:'instant'});clearTraceLock();updateDock(book.cover);
}
function jumpChapter(ch){
  if(ch===book.cover)return goCover();
  const part=parts.get(ch.id);
  if(!part)return;
  if(placement && placement.chapter!==ch)cancelPlacement();
  vp.scrollTo({left:leftPanRoom,top:Math.max(0,(part.y-18)*scale),behavior:'instant'});
  clearTraceLock();updateDock(ch);
}
function locate(id){
  const ch=owners.get(id),p=parts.get(ch?.id),entry=p?.process.byId.get(id);
  if(!entry)return;
  const x=p.x+entry.x+entry.thumb/2;
  const y=p.y+p.bodyY+entry.y+entry.thumb/2;
  vp.scrollTo({left:leftPanRoom+Math.max(0,x*scale-vp.clientWidth*.47),top:Math.max(0,y*scale-vp.clientHeight*.44),behavior:'instant'});
  updateDock(ch);
}
function applyTransform(){
  scale=baseFit*zoom;
  plane.style.left=leftPanRoom+'px';
  plane.style.transform='scale('+scale+')';
  size(canvas,leftPanRoom+Math.max(vp.clientWidth,planeWidth*scale),Math.max(vp.clientHeight,planeHeight*scale));
  root.style.setProperty('--action-scale',String(Math.min(1.5,1/scale)));
  $('#zoom-value').textContent=Math.round(zoom*100)+'%';
  $('#zoom-in').disabled=zoom>=1.8;
  $('#zoom-out').disabled=zoom<=.14;
}
function setZoom(next,anchor=null){
  const value=Math.min(1.8,Math.max(.14,Math.round(next*100)/100));
  if(value===zoom)return;
  const cx=anchor?.x??vp.clientWidth*.5,cy=anchor?.y??vp.clientHeight*.4;
  const x=(vp.scrollLeft-leftPanRoom+cx)/scale,y=(vp.scrollTop+cy)/scale;
  zoom=value;applyTransform();
  vp.scrollTo({left:Math.max(0,leftPanRoom+x*scale-cx),top:Math.max(0,y*scale-cy),behavior:'instant'});
  updateDock();
}
function applySizing(){
  const compact=compactMap(),gutter=compact?12:24;
  baseFit=Math.min(1.06,Math.max(compact?.7:.80,(vp.clientWidth-2*gutter)/referenceWidth));
  const openingWidth=vp.clientWidth/baseFit;
  const padding=compact?4:18;
  const firstMap=parts.get(book.chapters[0]?.id)?.process;
  const labelInset=firstMap?.grid.left??gutter;
  const coverLeft=padding+labelInset;
  position(cover,coverLeft,compact?20:30);
  cover.style.width=Math.max(220,Math.min(1280,openingWidth-coverLeft-padding-gutter))+'px';
  sizeCover(cover.clientWidth,compact);
  let y=cover.offsetTop+cover.offsetHeight+(compact?29:40);
  let right=cover.offsetLeft+cover.offsetWidth;
  let firstTileY;
  for(const ch of book.chapters){
    const p=parts.get(ch.id);if(!p)continue;
    const {height:h,grid}=p.process;
    const w=Math.max(p.process.width,openingWidth-2*padding-gutter);
    p.x=padding;
    position(p.head,labelInset,0);
    p.head.style.maxWidth=Math.max(220,Math.min(870,openingWidth-2*(padding+gutter)))+'px';
    p.bodyY=p.head.offsetHeight+(compact?4:7);
    p.y=y;
    const top=y+p.bodyY+grid.top;
    firstTileY??=top;
    p.y+=firstTileY+Math.ceil((top-firstTileY)/grid.pitchY)*grid.pitchY-top;
    position(p.section,p.x,p.y);
    p.height=p.bodyY+h;
    size(p.section,w,p.height);position(p.shell,0,p.bodyY);
    size(p.shell,w,h);size(p.world,w,h);
    p.wireLayer.setAttribute('width',w);p.wireLayer.setAttribute('height',h);
    y=p.y+p.height+(compact?28:45);
    right=Math.max(right,p.x+w);
  }
  planeWidth=right+padding+gutter;
  planeHeight=y+(compact?42:55);
  size(plane,planeWidth,planeHeight);applyTransform();
}
function fitWidth(){
  if(!book)return;
  const section=activeChapter??book.cover;
  const p=parts.get(section.id);
  const width=section===book.cover?cover.offsetLeft*2+cover.offsetWidth:p.process.width+2*p.x;
  const y=vp.scrollTop/scale;
  setZoom(Math.min(1.6,Math.floor(100*vp.clientWidth/(width*baseFit))/100));
  vp.scrollTo({left:leftPanRoom,top:y*scale,behavior:'instant'});
  updateDock(section);
}
function updateDock(target=null){
  if(!book)return;
  const top=vp.scrollTop;
  if(target)activeChapter=target;
  else if(!activeChapter || top!==lastDockTop){
    activeChapter=book.cover;
    if(top>0){
      const y=(top+Math.min(110,vp.clientHeight*.2))/scale;
      for(const ch of book.chapters){
        if(parts.get(ch.id)?.y<=y)activeChapter=ch;else break;
      }
      if(top+vp.clientHeight>=vp.scrollHeight-1 && book.chapters.length)activeChapter=book.chapters.at(-1);
    }
  }
  lastDockTop=top;
  const name=activeChapter.title;
  if(sectionName.textContent!==name || !$('#index-button').title){
    sectionName.textContent=name;
    $('#index-button').setAttribute('aria-label','Chapters, current section '+name);
    $('#index-button').title='Switch section · '+name;
    for(const [id,label] of [['#add-text','text'],['#add-image','image']]){
      $(id).title='Add '+label+' to '+name;
    }
  }
  alignTileActions();
}
vp.addEventListener('scroll',()=>{if(!viewFrame)viewFrame=requestAnimationFrame(()=>{viewFrame=0;updateDock()})},{passive:true});
vp.addEventListener('wheel',e=>{
  if(!book||!(e.ctrlKey||e.metaKey))return;
  e.preventDefault();const b=vp.getBoundingClientRect();setZoom(zoom*Math.exp(-e.deltaY*.007),{x:e.clientX-b.left,y:e.clientY-b.top});
},{passive:false});
window.addEventListener('resize',()=>{
  if(!book || !parts.size)return;
  const current=activeChapter,p=parts.get(current?.id);
  const onCover=current===book.cover;
  const fraction=p&&!onCover?Math.max(0,Math.min(1,(vp.scrollTop/scale-p.y)/p.height)):0;
  if(renderedCompact!==compactMap() || (renderedCompact && renderedViewportWidth!==vp.clientWidth))renderAll();
  else applySizing();
  if(onCover)goCover();
  else if(p){
    const next=parts.get(current.id);
    vp.scrollTo({left:leftPanRoom,top:(next.y+fraction*next.height)*scale,behavior:'instant'});
  }
  updateDock();
});

function clearTraceLock(){lockedTrace=null;setTrace(null)}
function setTrace(id){
  if(id===activeTrace)return;
  parts.get(owners.get(activeTrace)?.id)?.previewGuide?.removeAttribute('d');
  activeTrace=id;const path=id?pathTo(id):[],at=new Map(path.map((n,i)=>[n.id,i+1]));
  const part=parts.get(owners.get(id)?.id);
  if(part?.process?.group?.items.has(id))part.previewGuide.setAttribute('d',previewGuide(part.process,id));
  document.body.classList.toggle('tracing',!!id);
  for(const t of tiles){
    const keep=at.has(t.id);
    t.element.classList.toggle('on-path',keep);
    t.element.classList.toggle('trace-target',t.id===id);
    if(t.badge&&keep)t.badge.textContent='Step '+at.get(t.id);
  }
  for(const note of plane.querySelectorAll('[data-note-anchor]')){
    note.classList.toggle('on-path',at.has(note.dataset.noteAnchor));
  }
  for(const w of wires){
    const keep=at.has(w.from)&&at.has(w.to);
    w.element.classList.toggle('on-path',!!id&&keep);
    w.element.setAttribute('marker-end','url(#'+(id&&keep?'lit-':'tip-')+w.chapter+')');
    if(id&&keep)w.element.parentNode.append(w.element);
  }
  const hint=$('#path-hint');
  hint.textContent=id&&path.length?path.at(-1).title+' · '+path.length+(path.length===1?' step':' steps')+(path.length>1?' · From '+path.at(-2).title:''):'';
}
function clearHover(){
  hoverJob++;clearTimeout(hoverTimer);stopHover();stopHover=()=>{};selectedHero=null;
}
function activateTile(element,n,hero){
  if(placement || $('#sketch').open || info.open || (author && !hero))return;
  if(author && selected)clearSelection();
  clearHover();const job=hoverJob;selectedHero=element;setTrace(n.id);
  if(!hero||!whenMotionOK())return;
  hoverTimer=setTimeout(async()=>{
    try{
      const files=await filesFor(n);
      if(hoverJob!==job || !element.isConnected)return;
      if(Object.values(files).some(f=>typeof f==='string'&&/createCapture\s*\(/.test(f)))return;
      const cleanup=await mountSketch(element.querySelector('.tile-image'),files,{nodeId:n.id,title:n.title,thumbnail:true,isCurrent:()=>hoverJob===job&&element.isConnected});
      if(hoverJob===job)stopHover=cleanup;else cleanup();
    }catch{ /* Keep the saved artwork visible if this sketch cannot run. */ }
  },190);
}
function wireTile(element,n,hero){
  const hover=e=>{
    if(!pan && e.pointerType!=='touch' && selectedHero!==element)activateTile(element,n,hero);
  };
  element.addEventListener('pointerenter',hover);
  element.addEventListener('focus',()=>{if(element.matches(':focus-visible'))activateTile(element,n,hero)});
  const leave=()=>{if(selectedHero===element){clearHover();setTrace(lockedTrace)}};
  element.addEventListener('pointerleave',leave);element.addEventListener('blur',leave);
  element.addEventListener('click',e=>{
    if(placement)return;
    e.stopPropagation();clearHover();
    if(author && !hero)selectNode(n.id);
    openSketch(n,element);
  });
}
function artTile(n,type,marked=false){
  const isNode=type==='node',featured=marked||!isNode;
  const b=button('',null,'card'+(!isNode?' featured':'')+(featured?' is-featured':''));
  b.dataset.sketch=n.id;
  b.setAttribute('aria-label',(featured?(isNode?'Featured step, ':'Featured sketch, '):'Sketch, ')+n.title);
  if(isNode)b.dataset.canonical=n.id;
  const pic=el('span','tile-image');
  if(n.thumb){
    const img=el('img'),openingPreview=!isNode&&owners.get(n.id)===book.chapters[0];
    img.loading=openingPreview?'eager':'lazy';
    if(openingPreview)img.fetchPriority='high';
    img.alt='';img.decoding='async';img.src=n.thumb;pic.append(img);
  }
  else pic.append(el('span','empty-thumbnail','p5.js'));
  const caption=el('span','card-title');
  if(featured){
    const star=icon('Star');star.classList.add('sketch-star');caption.append(star);
  }
  caption.append(document.createTextNode(n.title));
  b.append(pic,caption);
  let badge=null;
  if(isNode){badge=el('span','step-badge');badge.setAttribute('aria-hidden','true');b.append(badge)}
  tiles.push({id:n.id,element:b,badge});
  wireTile(b,n,featured && (!isNode || !author));return b;
}

function canAddNextStep(chapter,node){
  return parts.get(chapter.id)?.process.byId.get(node.id)?.children.length === 0;
}

function deleteButton(action,label='Delete'){
  const remove=button('',action,'tile-action delete-action');
  remove.setAttribute('aria-label',label);
  remove.setAttribute('aria-haspopup','dialog');
  remove.append(icon('Trash2'),el('span','action-label','Delete'));
  return remove;
}

function tileActions(chapter,node){
  const group = el('div','tile-actions');
  group.setAttribute('role','group');
  group.setAttribute('aria-label','Branch controls for '+node.title);

  if(canAddNextStep(chapter,node)){
    const advance = button('',() => createChild(chapter,node,'continue'),'tile-action next-action');
    advance.title = 'Continue this thread with a copy of this sketch';
    advance.append(icon('Plus'),el('span','action-label','Add next step'));
    group.append(advance);
  }

  const branch = button('',() => createChild(chapter,node,'branch'),'tile-action branch-action');
  branch.title = 'Explore a different direction with a copy of this sketch';
  branch.setAttribute('aria-label','Start a branch');
  branch.append(icon('GitBranch'),el('span','action-label','Start a branch'));
  group.append(branch,deleteButton(()=>confirmDeleteSketch(chapter,node)));
  return group;
}

function mapTile(chapter,node,card,spot){
  const wrap = el('div','map-tile');
  position(wrap,spot.x,spot.y);size(wrap,spot.width,spot.height);
  const toggle=button('',()=>{
    if(selected===node.id)clearSelection();else selectNode(node.id);
  },'action-toggle');
  toggle.append(icon('Ellipsis'));
  toggle.setAttribute('aria-label','Branch actions for '+node.title);
  toggle.setAttribute('aria-expanded','false');
  wrap.append(card,toggle,tileActions(chapter,node));
  wrap.addEventListener('pointerenter',event => {
    if(author && !pan && event.pointerType !== 'touch' && !info.open && !$('#sketch').open)selectNode(node.id);
  });
  wrap.addEventListener('pointerleave',event => {
    if(event.pointerType !== 'touch' && selected === node.id)clearSelection();
  });
  wrap.addEventListener('focusin',event => {
    if(event.target.matches(':focus-visible') || (event.target!==toggle && wrap.matches(':hover')))selectNode(node.id);
  });
  wrap.addEventListener('focusout',event => {
    if(selected !== node.id || wrap.contains(event.relatedTarget) || wrap.matches(':hover'))return;
    if(!event.relatedTarget?.closest('dialog'))clearSelection();
  });
  return wrap;
}
function renderCover(){
  document.title=book.title+' · BranchNotebook';
  const title=el('h1'),body=el('div','cover-content');
  title.id='title';
  cover.replaceChildren(title,body);
  parts.set(coverId,{section:cover,shell:cover,world:body,title,
    process:{vertical:renderedCompact,entries:[]}});
}
function sizeCover(width,compact){
  const ch=book.cover,{world,title}=parts.get(coverId);
  function block(field){
    return {...ch.styles[field],field,id:'cover-'+field,type:'note',text:book[field]};
  }
  const heading=block('title'),titleWidth=Math.min(width,heading.textWidth??width);
  const titleBox=annotation(ch,heading,titleWidth,width);
  titleBox.style.width=titleWidth+'px';
  title.replaceChildren(titleBox);
  const items=[block('byline'),block('description'),...ch.items].map(source=>{
    const image=source.type==='image';
    const fallback=source.field==='byline'?(compact?width:Math.min(250,Math.round(width*.24)-20)):
      source.field==='description'?Math.min(585,compact?width:width*.72):320;
    const w=Math.min(width,Math.max(minNoteWidth,source.textWidth??fallback));
    const element=annotation(ch,source,w,width);
    element.style.width=w+'px';
    if(image)element.style.height=Math.round(w*source.height/source.width)+'px';
    return {source,element,width:w};
  });
  world.replaceChildren(...items.map(item=>item.element));
  for(const item of items)item.height=item.element.offsetHeight;
  world.style.height=layoutCover(items,width,compact)+'px';
  for(const item of items)position(item.element,item.x,item.y);
}
function editHeading(ch){
  formDialog('Edit chapter',[
    {key:'title',label:'Chapter title',value:ch.title,required:true,max:95,format:'heading',style:ch.headingStyle},
    {key:'label',label:'Week or chapter label',value:ch.label,required:true,max:45}
  ],'Save chapter',values=>save('sketches',raw=>{
    const root=raw.nodes[ch.id];
    root.title=values.label+': '+values.title;
    root.headingStyle=values.style;
  }));
}
function processTile(entry){
  const card=artTile(entry.node,'node',entry.featured);
  if(!author)position(card,entry.x,entry.y);
  card.classList.add('process-card');
  card.style.width=entry.width+'px';
  card.style.setProperty('--thumb',entry.thumb+'px');
  card.style.height=entry.height+'px';
  return card;
}

function placeFeaturedArt(ch,part){
  const group=part.process.group;
  if(!group)return;
  const area=el('div','chapter-previews');
  area.setAttribute('role','group');area.setAttribute('aria-label','Featured sketches in '+ch.title);
  position(area,group.x,group.y);size(area,group.width,group.height);
  area.style.setProperty('--preview-thumb',group.thumb+'px');
  const title=el('h3','preview-heading','Featured sketches');
  area.append(title);
  for(const [id,item] of group.items){
    const node=part.process.byId.get(id).node;
    const cell=el('div','preview-cell');position(cell,item.x,item.y);size(cell,group.cellW,group.cellH);
    const art=artTile(node,'preview');
    art.title=node.title;
    cell.append(art);area.append(cell);
  }
  const guide=svg('path',{class:'preview-guide'});
  part.wireLayer.append(guide);part.previewGuide=guide;
  part.world.append(area);
}
function markArrow(layer,id,color,strokeWidth){
  const m=svg('marker',{id,viewBox:'0 0 8 8',refX:6.5,refY:4,markerWidth:8,markerHeight:8,orient:'auto',markerUnits:'userSpaceOnUse',overflow:'visible'});
  m.append(svg('path',{d:'M 0.5 4 H 6.5 M 1.5 1 L 6.5 4 L 1.5 7',fill:'none',stroke:color,'stroke-width':strokeWidth,
    'stroke-linecap':'round','stroke-linejoin':'round'}));
  layer.append(m);
}
function renderChapter(ch){
  const process=layoutProcessMap(ch,renderedCompact);
  const section=el('div','chapter process-chapter');
  section.id='chapter-'+ch.id;section.setAttribute('role','region');section.setAttribute('aria-label',ch.label+' '+ch.title);
  const head=el('div','chapter-head'),meta=el('div','chapter-meta');
  meta.append(el('span','week-label',ch.label),el('span','count-label',ch.nodes.length+(ch.nodes.length===1?' sketch':' sketches')));
  const heading=el('h2','chapter-name',ch.title);
  formatText(heading,ch.headingStyle,'heading');
  head.append(meta,heading);
  if(author){
    const edit=button('',()=>editHeading(ch),'heading-edit');
    edit.setAttribute('aria-label','Edit chapter '+ch.title);
    edit.title='Edit chapter title and label';
    edit.append(icon('Pencil'));
    head.append(edit);
  }
  const shell=el('div','stage-shell process-shell'+(process.vertical?' compact-process':'')),world=el('div','world');
  const wireLayer=svg('svg',{class:'wires','aria-hidden':'true'});
  const defs=svg('defs');markArrow(defs,'tip-'+ch.id,'var(--wire)',1.55);markArrow(defs,'lit-'+ch.id,'var(--body)','var(--trace-width)');wireLayer.append(defs);
  world.append(wireLayer);
  const part={section,head,shell,world,wireLayer,canonical:new Map(),process};
  parts.set(ch.id,part);
  section.append(head,shell);shell.append(world);plane.append(section);
  placeFeaturedArt(ch,part);
  placeProcessItems(ch,part);
  for(const entry of process.entries){
    const card=processTile(entry);
    part.canonical.set(entry.node.id,card);
    world.append(author?mapTile(ch,entry.node,card,entry):card);
    if(!entry.parent)continue;
    const wire=svg('path',{d:processWire(entry.parent,entry,process.vertical),class:'wire process-wire','marker-end':'url(#tip-'+ch.id+')'});
    wireLayer.append(wire);
    wires.push({from:entry.parent.node.id,to:entry.node.id,chapter:ch.id,element:wire});
  }
  if(!author)return;
  if(placement?.chapter===ch)shell.classList.add('place-target');
  if(!process.entries.length){
    const first=button('Add first sketch',()=>addFirst(ch),'primary first-sketch');
    first.prepend(icon('Plus'));
    position(first,process.grid.left,process.grid.top);world.append(first);
  }
}
plane.addEventListener('click',e=>{
  if(!placement)return;
  const {world,shell}=parts.get(placement.chapter.id);
  if(!shell.contains(e.target))return;
  e.preventDefault();e.stopImmediatePropagation();
  const rect=world.getBoundingClientRect();
  finishPlacement((e.clientX-rect.left)/scale,(e.clientY-rect.top)/scale);
},true);
function renderAll(){
  const oldX=parts.size?vp.scrollLeft:leftPanRoom,oldY=vp.scrollTop;
  clearHover();activeTrace=null;document.body.classList.remove('tracing');
  for(const part of parts.values())if(part.section!==cover)part.section.remove();
  parts=new Map();tiles=[];wires=[];names();
  renderedCompact=compactMap();renderedViewportWidth=vp.clientWidth;renderCover();
  for(const ch of book.chapters)renderChapter(ch);
  if(placement)parts.get(placement.chapter.id)?.shell.classList.add('place-target');
  const filled=book.chapters.filter(ch=>ch.nodes.length);
  const opening=renderedCompact?filled:filled.slice(0,1);
  referenceWidth=Math.max(320,...opening.map(ch=>parts.get(ch.id).process.width));
  applySizing();vp.scrollTo({left:oldX,top:oldY,behavior:'instant'});updateDock();
  if(author && selected)selectNode(selected);else if(lockedTrace)setTrace(lockedTrace);
}
function placeProcessItems(ch,part){
  const map=part.process;
  const maxNoteWidth=map.vertical ? Math.max(map.grid.width+map.grid.pitchX,vp.clientWidth-map.grid.left-16) :
    map.width-map.grid.left-16;
  const items=ch.items.map(source=>{
    const note=source.type==='note';
    const width=note && Number.isFinite(source.textWidth) ?
      Math.max(minNoteWidth,Math.min(source.textWidth,maxNoteWidth)) : annotationWidth(map,source);
    const element=annotation(ch,source,width,maxNoteWidth);
    element.style.width=width+'px';
    if(!note)element.style.height=Math.round(width*source.height/source.width)+'px';
    part.world.append(element);
    return {source,element,width};
  });
  for(const item of items)item.height=item.element.offsetHeight;
  layoutProcessItems(map,items);
  for(const {element,source,anchor,x,y} of items){
    position(element,x,y);
    if(map.byId.has(source.anchorId))element.dataset.noteAnchor=source.anchorId;
    if(anchor){
      element.classList.add(y<anchor.y?'above-tile':'below-tile');
      element.style.setProperty('--anchor-left',(anchor.x-x)+'px');
      element.style.setProperty('--anchor-width',anchor.thumb+'px');
    }
  }
}
function annotation(ch,a,width,maxWidth){
  const image=a.type==='image',box=el('div','process-item');
  const b=a.field&&!author?el('span','note-card'):button('',null,image?'ref-image':'note-card');
  if(a.field)box.classList.add('cover-'+a.field);
  b.dataset.annotation=a.id;
  if(image){const img=el('img');img.loading='lazy';img.draggable=false;img.alt=a.alt||'Chapter image';img.src=a.src;b.append(img);b.setAttribute('aria-label','Open chapter image')}
  else{
    b.textContent=plainNote(a.text);
    if(!a.style && a.field==='byline'){
      const [name,...lines]=a.text.split('\n');
      b.replaceChildren(el('strong','',name),...lines.map(line=>el('span','',line)));
    }
    if(a.style)formatText(b,a.style,a.field==='title'?'title':'note');
    if(author||!a.field)b.setAttribute('aria-label',a.field?'Edit '+fieldNames[a.field]:
      (author?'Edit chapter text. ':'Read chapter note. ')+b.textContent);
    if(author)b.title=a.field==='title'?'Edit notebook title':'Click to edit · Drag to move';
  }
  box.append(b);
  if(!image && !a.field && a.text?.includes('*[')){
    // Keep links independent of the button that opens or drags the paragraph.
    const content=richNote(a.text);
    if(content.querySelector('a')){
      const copy=el('span','linked-copy');
      copy.append(content);
      b.replaceChildren();
      b.classList.add('linked-note');
      box.append(copy);
      if(a.style)formatText(copy,a.style);
    }
  }
  if(author){
    if(a.field!=='title')bindAnnotationDrag(ch,a,box,b);
    if(!image)box.append(noteWidthHandle(ch,a,box,width,maxWidth));
    if(!a.field){
      const actions=el('div','annotation-actions');
      actions.append(deleteButton(()=>confirmDeleteAnnotation(ch,a),image?'Delete image':'Delete text'));
      box.append(actions);
    }
  }
  if(!author&&a.field)return box;
  b.addEventListener('click',e=>{
    e.stopPropagation();if(placement)return;
    if(author&&!image)editNote(ch,a);
    else if(image){
      const content=el('div','form'),img=el('img','image-read');img.src=a.src;img.alt=a.alt||'Chapter reference';content.append(img);
      if(author){
        const foot=el('div','form-foot');foot.append(deleteButton(()=>confirmDeleteAnnotation(ch,a),'Delete image'));
        content.append(foot);
      }
      showInfo('Image · '+ch.title,content);
    }
    else{const read=el('div','note-read');read.append(richNote(a.text));showInfo('Note · '+ch.title,read)}
  });
  return box;
}
function annotationButton(ch,id){
  return parts.get(ch.id).section.querySelector('[data-annotation="'+CSS.escape(id)+'"]');
}
function pinAnnotation(ch,a,box){
  const profile=parts.get(ch.id).process.vertical?'compact':'wide';
  return {...a.positions,[profile]:{x:box.offsetLeft,y:box.offsetTop,keepSpace:a.positions?.[profile]?.keepSpace??true}};
}
function bindAnnotationDrag(ch,a,box,b){
  let down=null,dragged=false;
  b.addEventListener('pointerdown',e=>{
    if(placement||e.button!==0||!e.isPrimary)return;
    dragged=false;
    down={x:e.clientX,y:e.clientY,oldX:box.offsetLeft,oldY:box.offsetTop,id:e.pointerId};
    b.setPointerCapture(e.pointerId);
  });
  b.addEventListener('pointermove',e=>{
    if(down?.id!==e.pointerId)return;
    const dx=e.clientX-down.x,dy=e.clientY-down.y;
    if(!dragged && Math.hypot(dx,dy)<5)return;
    dragged=true;
    const world=parts.get(ch.id).world;
    const x=Math.max(0,Math.min(world.offsetWidth-box.offsetWidth,down.oldX+dx/scale));
    const movedY=Math.max(0,down.oldY+dy/scale);
    const y=ch===book.cover?movedY:Math.max(0,Math.min(world.offsetHeight-box.offsetHeight,movedY));
    position(box,x,y);
  });
  b.addEventListener('pointerup',e=>{
    if(down?.id!==e.pointerId)return;
    down=null;
    if(dragged)caught(saveItem(ch,a,{positions:pinAnnotation(ch,a,box)}));
  });
  b.addEventListener('lostpointercapture',e=>{
    if(down?.id!==e.pointerId)return;
    position(box,down.oldX,down.oldY);down=null;dragged=true;
  });
  b.addEventListener('click',e=>{if(dragged && e.detail)e.stopImmediatePropagation()});
}
function noteWidthHandle(ch,a,box,initialWidth,maxWidth){
  const handle=el('span','note-width-handle');
  handle.tabIndex=0;handle.setAttribute('role','slider');
  handle.setAttribute('aria-label',a.field?fieldNames[a.field]+' width':'Text box width');
  handle.setAttribute('aria-valuemin',minNoteWidth);handle.setAttribute('aria-valuemax',maxWidth);
  handle.title='Drag to resize text, or use the left and right arrow keys';
  let drag=null,width=initialWidth;
  function setWidth(value){
    width=Math.max(minNoteWidth,Math.min(maxWidth,Math.round(value)));
    box.style.width=width+'px';
    handle.setAttribute('aria-valuenow',width);handle.setAttribute('aria-valuetext',width+' pixels');
  }
  function commit(){
    if(width===initialWidth)return;
    const fields={textWidth:width};
    if(!a.field)fields.positions=pinAnnotation(ch,a,box);
    caught(saveItem(ch,a,fields).then(()=>{
      annotationButton(ch,a.id)?.parentElement.querySelector('.note-width-handle')?.focus({preventScroll:true});
    }));
  }
  setWidth(initialWidth);
  handle.addEventListener('pointerdown',e=>{
    if(placement||e.button!==0||!e.isPrimary)return;
    e.preventDefault();handle.focus({preventScroll:true});
    drag={id:e.pointerId,x:e.clientX,scale};handle.setPointerCapture(e.pointerId);
    box.classList.add('resizing');
  });
  handle.addEventListener('pointermove',e=>{
    if(drag?.id===e.pointerId)setWidth(initialWidth+(e.clientX-drag.x)/drag.scale);
  });
  handle.addEventListener('pointerup',e=>{
    if(drag?.id!==e.pointerId)return;
    setWidth(initialWidth+(e.clientX-drag.x)/drag.scale);
    drag=null;box.classList.remove('resizing');commit();
  });
  handle.addEventListener('lostpointercapture',e=>{
    if(drag?.id!==e.pointerId)return;
    drag=null;box.classList.remove('resizing');setWidth(initialWidth);
  });
  handle.addEventListener('keydown',e=>{
    if(placement||drag)return;
    const step=e.shiftKey?32:8;
    const values={ArrowLeft:width-step,ArrowRight:width+step,ArrowDown:width-step,ArrowUp:width+step,Home:minNoteWidth,End:maxWidth};
    if(!Object.hasOwn(values,e.key))return;
    e.preventDefault();setWidth(values[e.key]);commit();
  });
  return handle;
}

function formDialog(title,fields,submitLabel,submit,leadingAction=null){
  const form=el('form','form'),inputs={};
  let formatting;
  for(const field of fields){
    const label=el('label','',field.label);
    const input=el(field.long?'textarea':'input');
    if(!field.long)input.type=field.type||'text';
    if(field.type==='file')input.accept='image/png,image/jpeg,image/gif,image/webp,image/avif,image/bmp';else input.value=field.value||'';
    input.required=!!field.required;if(field.max)input.maxLength=field.max;
    if(field.placeholder)input.placeholder=field.placeholder;
    label.append(input);form.append(label);inputs[field.key]=input;
    if(field.format){
      formatting=formattingControls(input,field.style,field.format);
      form.append(formatting.group);
    }
  }
  const foot=el('div','form-foot'),cancel=button('Cancel',()=>info.close(),'bare'),ok=el('button','primary',submitLabel);
  if(leadingAction)foot.append(leadingAction);
  ok.type='submit';foot.append(cancel,ok);form.append(foot);
  form.addEventListener('submit',e=>{
    e.preventDefault();if(!form.reportValidity())return;
    const values={};for(const [k,input]of Object.entries(inputs)){
      values[k]=input.type==='file'?input.files[0]:input.value.trim();
      if(input.required&&!values[k]){input.setCustomValidity('Enter a value.');input.reportValidity();input.setCustomValidity('');return}
    }
    if(formatting)values.style=formatting.read();
    info.close();caught(Promise.resolve().then(()=>submit(values)));
  });
  showInfo(title,form);
  Object.values(inputs)[0]?.focus({preventScroll:true});
}
function newChapter(){
  if(!author)return;
  if(placement)cancelPlacement();
  formDialog('New chapter',[{key:'title',label:'Chapter title',placeholder:'e.g. Cellular automata',required:true,max:95},{key:'label',label:'Week or chapter label',placeholder:'e.g. Week 7',max:45}],'Create chapter',async v=>{
    const id=safeId(),label=v.label||'Chapter '+(book.chapters.length+1);
    clearSelection();
    await save('sketches',raw=>addChapter(raw,id,label,v.title),true);
    jumpChapter(book.chapters.find(ch=>ch.id===id));toast('Chapter created · add a first sketch');
  });
}
function sketchForm(heading,suggestedTitle,create){
  formDialog(heading,[
    {key:'title',label:'Sketch title',value:suggestedTitle,placeholder:'e.g. First walker',required:true,max:110},
    {key:'description',label:'Description',long:true,required:true,max:1600}
  ],'Create sketch',create);
}
async function openCreatedSketch(ch,node){
  await save('sketches',raw=>addSketch(raw,ch.id,node),true);
  const created=nodes.get(node.id);
  selectNode(node.id);locate(node.id);openSketch(created,parts.get(ch.id).canonical.get(node.id));
}
function addFirst(ch){
  sketchForm('First sketch','',({title,description})=>{
    const node={id:safeId(),title,description,kind:'root',from:null,thumb:'',files:{
      'index.html':'<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><script src="https://cdn.jsdelivr.net/npm/p5@1.9.0/lib/p5.min.js"></script><script src="sketch.js"></script></body></html>',
      'style.css':'body { margin: 0; }',
      'sketch.js':'function setup() {\n  createCanvas(400, 400);\n}\n\nfunction draw() {\n  background(18);\n  fill(245);\n  circle(mouseX, mouseY, 60);\n}\n'
    }};
    return openCreatedSketch(ch,node);
  });
}
function newItem(ch,type){
  if(!author || !ch)return;
  if(placement)cancelPlacement();
  clearHover();clearSelection();
  const isText=type==='note',label=isText?'text':'image';
  const fields=isText?
    [{key:'text',label:'Text',long:true,required:true,placeholder:'Write your text…',format:'note'}]:
    [{key:'file',label:'Image file',type:'file',required:true},{key:'alt',label:'Image description',placeholder:'What is in the image?',max:250}];
  formDialog('Add '+label+' to '+ch.title,fields,'Choose position',async values=>{
    if(!isText && !values.file.type.startsWith('image/')){toast('Choose an image file');return}
    const item=isText?{id:safeId(),type,text:values.text,style:values.style}:{id:safeId(),type,alt:values.alt||values.file.name,src:URL.createObjectURL(values.file),width:220,height:162};
    if(!isText){
      const image=new Image();image.src=item.src;
      try {await image.decode();} catch {URL.revokeObjectURL(item.src);throw new Error('This image could not be opened.');}
      item.aspectRatio=image.naturalWidth/image.naturalHeight;
      item.height=Math.round(item.width/item.aspectRatio);
    }
    const part=parts.get(ch.id),area=part.shell.getBoundingClientRect(),view=vp.getBoundingClientRect();
    if(Math.min(area.bottom,view.bottom)-Math.max(area.top,view.top)<60 ||
       Math.min(area.right,view.right)-Math.max(area.left,view.left)<80)jumpChapter(ch);
    placement={chapter:ch,item,file:isText?null:values.file};
    clearTimeout(toastTimer);$('#toast').hidden=true;
    document.body.classList.add('placing');part.shell.classList.add('place-target');
    const gesture=matchMedia('(pointer: coarse)').matches?'Tap':'Click';
    $('#place-center').textContent=ch===book.cover?'Place below':'Place in view';
    $('#place-label').textContent=gesture+' a spot in '+ch.title+' to place your '+label+'.';
    $('#place-bar').hidden=false;$('#place-center').focus({preventScroll:true});
  });
}
function cancelPlacement(restoreFocus=false){
  const trigger=placement?.item.type==='note'?$('#add-text'):$('#add-image');
  if(placement?.item?.src?.startsWith('blob:'))URL.revokeObjectURL(placement.item.src);
  placement=null;document.body.classList.remove('placing');document.querySelectorAll('.place-target').forEach(e=>e.classList.remove('place-target'));$('#place-bar').hidden=true;
  if(restoreFocus && author)trigger.focus({preventScroll:true});
}
async function finishPlacement(x,y){
  if(!placement||placement.busy)return;
  const current=placement;current.busy=true;
  const {chapter,item}=placement,{process:map,world}=parts.get(chapter.id);
  const profile=map.vertical?'compact':'wide';
  const itemWidth=chapter===book.cover?320:map.grid.width+(map.vertical&&item.type==='image'?0:map.grid.pitchX);
  const left=Math.max(0,Math.min(world.offsetWidth-itemWidth,Math.round(x)));
  const top=Math.max(0,Math.round(chapter===book.cover?y:Math.min(world.offsetHeight-1,y)));
  item.positions={[profile]:{x:left,y:top,keepSpace:false}};
  let closest=Infinity,index=0;
  map.entries.forEach((entry,i)=>{
    const distance=Math.hypot(left-entry.x,top-entry.y);
    if(distance<closest){closest=distance;index=i}
  });
  item.readingFraction=index/Math.max(1,map.entries.length-1);
  try {
    const image=item.type==='image';
    if(image && !current.path)current.path=await uploadCanvasImage(current.file);
    const record={...item,chapterId:chapter.id,x:left,y:top};
    delete record.type;
    if(image)record.src=current.path;
    else {record.width=220;record.height=96;record.fontSize=item.style.size||16;}
    await save(image?'images':'notes',raw=>{raw[image?'images':'textBoxes'].push(record)});
    if(placement===current)cancelPlacement();
    annotationButton(chapter,item.id)?.focus({preventScroll:true});
    toast((image?'Image':'Text')+' added to '+chapter.title);
  }catch(error){current.busy=false;toast(error.message)}

}
$('#cancel-place').onclick=()=>cancelPlacement(true);
$('#place-center').onclick=()=>{
  if(!placement)return;const p=parts.get(placement.chapter.id),r=p.world.getBoundingClientRect(),v=vp.getBoundingClientRect();
  // The title page has no empty sketch grid. Append below its last block.
  if(placement.chapter===book.cover)return finishPlacement(0,p.world.offsetHeight+18);
  const visibleTop=Math.max(v.top,r.top),visibleBottom=Math.min(v.bottom,r.bottom);
  const y=visibleBottom>visibleTop?((visibleBottom+visibleTop)/2-r.top)/scale:60;
  finishPlacement((v.left+v.width*.42-r.left)/scale,y);
};
const fieldNames={title:'notebook title',byline:'byline',description:'introduction'};
function editNote(ch,a){
  const heading=a.field==='title';
  const label=a.field?fieldNames[a.field]:'text';
  const field={key:'text',label:label.charAt(0).toUpperCase()+label.slice(1),value:a.text,
    long:!heading,required:true,format:heading?'title':'note',style:a.style};
  formDialog('Edit '+label,[field],'Save changes',values=>{
    return saveItem(ch,a,values).then(()=>toast('Text updated'));
  },a.field?null:deleteButton(()=>confirmDeleteAnnotation(ch,a),'Delete text'));
}
function confirmDeleteAnnotation(ch,a){
  if(!author || placement || !ch.items.includes(a))return;
  const image=a.type==='image',label=image?'image':'text';
  const description=image?a.alt:plainNote(a.text);
  const excerpt=(description||'').trim().replace(/\s+/g,' ');
  const message=excerpt?'“'+(excerpt.length>120?excerpt.slice(0,119)+'…':excerpt)+'”':'This '+label+' will be removed from the chapter.';
  let focusId=a.id;
  confirmDeletion('Delete '+label+' from '+ch.title+'?',message,async()=>{
    const i=ch.items.indexOf(a);focusId=(ch.items[i+1]??ch.items[i-1])?.id;
    await save(image?'images':'notes',raw=>{const list=image?'images':'textBoxes';raw[list]=raw[list].filter(item=>item.id!==a.id)});
    toast(image?'Image deleted':'Text deleted');
  },()=>{
    const target=focusId?annotationButton(ch,focusId):$(image?'#add-image':'#add-text');
    target?.focus({preventScroll:true});
  });
}
function alignTileActions(){
  if(!selected)return;
  const wrap=parts.get(owners.get(selected)?.id)?.canonical.get(selected)?.parentElement;
  const actions=wrap?.querySelector('.tile-actions');
  if(!actions)return;
  const tile=wrap.getBoundingClientRect(),bar=actions.getBoundingClientRect(),view=vp.getBoundingClientRect();
  const left=Math.max(view.left+4,Math.min(tile.left,view.left+vp.clientWidth-bar.width-4));
  actions.style.left=(left-tile.left)/scale+'px';
  const bottom=view.top+vp.clientHeight-4;
  // Prefer the other side of the tile when this menu would hide a paragraph.
  const notes=[...wrap.parentElement.querySelectorAll('.process-item')].map(n=>n.getBoundingClientRect());
  const coversNote=top=>notes.some(n=>left<n.right && left+bar.width>n.left &&
    top<n.bottom && top+bar.height>n.top);
  const above=tile.top-bar.height;
  actions.classList.toggle('above',above>=view.top &&
    (tile.bottom+bar.height>bottom || (coversNote(tile.bottom) && !coversNote(above))));
}
function markSelected(id,on){
  const wrap=parts.get(owners.get(id)?.id)?.canonical.get(id)?.parentElement;
  if(!wrap)return;
  wrap.classList.toggle('is-current',on);
  wrap.querySelector('.action-toggle')?.setAttribute('aria-expanded',String(on));
}
function clearSelection(){
  if(selected)markSelected(selected,false);
  selected=null;clearTraceLock();
}
function selectNode(id){
  if(!author || placement || !owners.has(id))return;
  if(selected && selected!==id)markSelected(selected,false);
  selected=id;markSelected(id,true);alignTileActions();lockedTrace=id;setTrace(id);
}
function createChild(ch,n,kind){
  if(!author || placement)return;
  const branch=kind==='branch',heading=(branch?'Branch from ':'Next step from ')+n.title;
  if(!branch && !canAddNextStep(ch,n))return;
  sketchForm(heading,n.title+(branch?' variation':' — next step'),({title,description})=>{
    if(!branch && !canAddNextStep(ch,n)){
      toast('This thread has a next step already');return;
    }
    const source={files:{...n.files}};
    const child={id:safeId(),title,description,from:n.id,kind,thumb:n.thumb,...source};
    if(branch)child.startsThread=true;
    return openCreatedSketch(ch,child);
  });
}
function confirmDeleteSketch(ch,node){
  const entry=parts.get(ch.id)?.process.byId.get(node.id);
  if(!author || placement || !entry)return;
  let message='This sketch will be removed from the chapter.';
  if(entry.children.length){
    message=entry.parent ? 'The sketches that follow will reconnect to “'+entry.parent.node.title+'”.' :
      'Each sketch directly following this one will become the start of its own branch.';
  }
  let focusId=node.id;
  confirmDeletion('Delete “'+node.title+'”?',message,async()=>{
    focusId=entry.parent?.node.id ?? entry.children[0]?.node.id;
    clearSelection();await save('sketches',raw=>deleteSketch(raw,ch.id,node.id),true);
    toast('Deleted “'+node.title+'”');
  },()=>{
    const part=parts.get(ch.id);
    const target=part.canonical.get(focusId) ?? part.canonical.values().next().value ?? part.world.querySelector('.first-sketch');
    target?.focus({preventScroll:true});
  });
}
function confirmDeletion(title,message,remove,restoreFocus){
  $('#delete-title').textContent=title;$('#delete-description').textContent=message;
  deleteDialog.returnValue='';
  deleteDialog.onclose=async()=>{
    deleteDialog.onclose=null;
    if(deleteDialog.returnValue==='delete'){
      if(info.open){info.close();$('#info-body').replaceChildren()}
      try{await remove()}catch(error){toast(error.message)}
    }
    if(!info.open)restoreFocus();
  };
  deleteDialog.showModal();
}
function openSketch(n,trigger){
  clearHover();
  const pos={x:vp.scrollLeft,y:vp.scrollTop};
  const ch=owners.get(n.id);
  const featured=ch?.heroes.some(hero=>hero.source===n.id) ?? false;
  openWorkbench({node:n,author,featured,
    onSave:async(files,details)=>{
      await save('sketches',raw=>{
        const node=raw.nodes[n.id];if(!node)throw new Error('This sketch no longer exists.');
        if(files)node.files=files;
        if(n.savedTitle!==details.title)node.title=details.title;
        if(n.description!==details.description)node.description=details.description;
        if(ch && details.featured!==featured)setFeatured(raw,ch.id,n.id,details.featured);
      },false,details.thumbnail?{id:n.id,image:details.thumbnail}:null);
      toast('Sketch saved');
    },
    onClose:()=>{
      const focusTarget=trigger?.isConnected?trigger:parts.get(ch?.id)?.canonical.get(n.id);
      focusTarget?.focus({preventScroll:true});
      vp.scrollTo({left:pos.x,top:pos.y,behavior:'instant'});
      clearHover();setTrace(lockedTrace);
    }
  });
}
const canvasBackground = '#canvas, #plane, #cover, .cover-content, .chapter, .stage-shell, .world, .wires, .chapter-head';
document.addEventListener('pointermove',event => {
  // Following a step can move the selected tile away from a stationary pointer.
  if(selected && !pan && event.pointerType !== 'touch' && !event.target.closest('.map-tile'))clearSelection();
});
canvas.addEventListener('click',e=>{
  if(!placement && e.target.matches(canvasBackground)){clearHover();clearSelection()}
});
vp.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='mouse'||e.button!==0||placement||!e.target.matches(canvasBackground))return;
  pan={id:e.pointerId,x:e.clientX,y:e.clientY,left:vp.scrollLeft,top:vp.scrollTop,dragging:false};
});
window.addEventListener('pointermove',e=>{
  if(pan?.id!==e.pointerId)return;
  if(!(e.buttons&1)){pan=null;return}
  const dx=e.clientX-pan.x,dy=e.clientY-pan.y;
  if(!pan.dragging){
    if(Math.hypot(dx,dy)<5)return;
    // Capture only a drag so a click still reaches the canvas background.
    vp.setPointerCapture(e.pointerId);
    pan.dragging=true;
  }
  vp.scrollLeft=pan.left-dx;
  vp.scrollTop=pan.top-dy;
});
for(const event of ['pointerup','pointercancel','lostpointercapture']){
  window.addEventListener(event,e=>{if(pan?.id===e.pointerId)pan=null});
}
$('#index-button').onclick=()=>{if(book)chaptersDialog()};
$('#add-text').onclick=()=>newItem(activeChapter,'note');
$('#add-image').onclick=()=>newItem(activeChapter,'image');
$('#home').onclick=e=>{e.preventDefault();goCover()};
$('#about').onclick=()=>{
  const about=CANVAS_INTRO_CONFIG.about,content=el('div','note-read');
  let text=about.text;
  for(const link of about.links)text=text.replace(link.text,'*'+link.text+'*['+link.href+']');
  content.append(richNote(text));showInfo(about.title,content);
};
$('#zoom-value').onclick=()=>setZoom(1);
$('#zoom-in').onclick=()=>setZoom(zoom*1.25);$('#zoom-out').onclick=()=>setZoom(zoom/1.25);$('#zoom-fit').onclick=fitWidth;
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!info.open&&!deleteDialog.open&&!$('#sketch').open){
    if(placement)cancelPlacement(true);else{clearHover();clearSelection()}
  }
});
async function openCanvas(){
  try{
    store=await openNotebook(author);book=store.view();
    await document.fonts.ready;renderAll();
    $('#load-status').hidden=true;goCover();
  }catch(error){$('#load-status').hidden=false;$('#load-status').textContent=error.message}
}
openCanvas();
