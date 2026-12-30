import { CANVAS_INTRO_CONFIG } from '../config.js';
import { getNodeChildSets, makeColumnId } from '../tree/childrenModel.js';
import { layoutForest } from '../tree/layout.js';
import { getStarRootIdForRoot, isStarRootNode } from '../tree/starRoots.js';
import { layoutProcessMap, removeSketch } from './process-map.js';

// Cover annotations live in the existing collections, outside the sketch tree.
export const coverId='notebook-cover';

// The original editor stored a thread as a column. The first tile forks from
// the column's owner; each later tile continues from the one above it.
export function projectNotebook(sketches, notes, images) {
  const { nodes, roots } = sketches;
  const legacy = layoutForest(sketches, { startY: CANVAS_INTRO_CONFIG.treeStartY });
  const chapters = [], byChapter = new Map(), placed = new Set();
  const sectionStarts = [];
  const meta=sketches.notebook??{};
  const cover={id:coverId,title:'Title page',items:[],styles:meta.styles??{}};
  byChapter.set(cover.id,cover);
  const normal = id => nodes[id] && !isStarRootNode(nodes[id], id) &&
    nodes[id].kind !== 'star' && nodes[id].kind !== 'root';
  function tile(id, from, kind, spot) {
    const node = nodes[id], step = node.notebookStep;
    return { id, savedTitle:node.title??'', title:node.title?.trim()?node.title:'Untitled sketch', description:node.description||'',
      thumb: node.thumbnailPath || '', files: node.files || {}, from: step ? step.from : from,
      kind: step?.kind || kind, startsThread: !!step?.startsThread, ...spot };
  }
  for (const id of roots) {
    const root = nodes[id];
    if (!root || isStarRootNode(root, id)) continue;
    const heading = (root.title || root.label || '').split(/:\s*(.*)/s);
    const chapter = { id, label: heading[1] ? heading[0] : 'Chapter '+(chapters.length+1),
      headingStyle:root.headingStyle, title: heading[1] || heading[0] || 'Untitled chapter', nodes: [], heroes: [], items: [] };
    const visited = new Set(), added = [];
    let firstY = Infinity;
    function visit(owner) {
      if (visited.has(owner)) return;
      visited.add(owner);
      for (const set of getNodeChildSets(nodes[owner])) {
        const members = set.children.filter(normal);
        const pos = legacy.pos[makeColumnId(owner, set.id)];
        if (pos) firstY = Math.min(firstY, pos.yTop);
        for (const child of members) visit(child);
        for (const [i, child] of members.entries()) {
          if (placed.has(child)) continue;
          placed.add(child);
          const from = i ? members[i-1] : owner === id ? null : owner;
          const spot = pos ? { x: pos.x, y: pos.yTop + i*legacy.metrics.rowHeight } : {};
          const view = tile(child, from, i ? 'continue' : from ? 'branch' : 'root', spot);
          if (nodes[child].notebookStep?.created) added.push(view);
          else chapter.nodes.push(view);
        }
      }
    }
    visit(id);
    // Source order is the stable order for newly authored forks.
    const authored = new Map(added.map(n => [n.id,n]));
    for (const key of Object.keys(nodes)) if (authored.has(key)) chapter.nodes.push(authored.get(key));
    chapters.push(chapter);byChapter.set(id,chapter);
    sectionStarts.push({ chapter, top:firstY });
  }
  const owner = new Map(chapters.flatMap(ch => ch.nodes.map(n => [n.id,ch])));
  const starIds = new Set();
  const addStar = id => {
    const ref = nodes[id], ch = owner.get(ref?.sourceId);
    if (ref?.kind !== 'star' || !ch || starIds.has(ref.sourceId)) return;
    starIds.add(ref.sourceId);ch.heroes.push({source:ref.sourceId});
  };
  for (const [id,node] of Object.entries(nodes)) {
    if (isStarRootNode(node,id)) for (const set of getNodeChildSets(node)) set.children.forEach(addStar);
  }
  for (const id of Object.keys(nodes)) addStar(id);
  const unplaced = Object.keys(nodes).filter(id => normal(id) && !placed.has(id)).map(id => tile(id,null,'root'));
  // Old annotations were stored in world coordinates without a chapter ID.
  // Use the original chapter bands to keep them in their original neighborhood.
  for (const [rows,type] of [[notes.textBoxes,'note'],[images.images,'image']]) {
    for (const item of rows) {
      const center = item.y + (item.height || 0)/2;
      const ch = byChapter.get(item.chapterId || sketches.notebook?.annotationChapters?.[item.id]) ||
        sectionStarts.findLast(s => center >= s.top-150)?.chapter || chapters[0];
      ch?.items.push({ ...item, type });
    }
  }
  return {cover, title:meta.title??CANVAS_INTRO_CONFIG.header.text,
    byline:meta.byline??CANVAS_INTRO_CONFIG.subheader.text,
    description:meta.description??CANVAS_INTRO_CONFIG.body.text, chapters, unplaced};
}

function setChildren(node, sets) {
  node.childSets = sets;
  node.children = sets.flatMap(set => set.children);
  if (Array.isArray(node.expandedChildren)) node.expandedChildren = node.expandedChildren.filter(id => node.children.includes(id));
}

export function addChapter(raw, id, label, title) {
  if (raw.nodes[id]) throw new Error('This chapter already exists.');
  raw.roots.push(id);
  raw.nodes[id] = {id, label:id, title:label+': '+title, description:'', kind:'root', files:{},
    thumbnailPath:'', children:[], childSets:[{id:'default',label:'Children',children:[]}], expandedChildren:[]};
}

export function addSketch(raw, chapterId, node) {
  const parent = raw.nodes[node.from || chapterId];
  if (!parent || raw.nodes[node.id]) throw new Error('This sketch could not be added to its parent.');
  const sets = Array.isArray(parent.childSets) ? parent.childSets : getNodeChildSets(parent);
  let set = sets.find(s => !s.children.length);
  if (!set) {
    set = {id:'set-'+node.id,label:'Children',children:[]};
    sets.push(set);
  }
  set.children.push(node.id);setChildren(parent,sets);
  const step = {from:node.from || null, kind:node.kind, startsThread:!!node.startsThread, created:true};
  raw.nodes[node.id] = {id:node.id,label:node.id,kind:'normal',title:node.title,description:node.description || '',
    thumbnailPath:node.thumb || '',files:{...node.files},children:[],childSets:[],expandedChildren:[],starredId:'',notebookStep:step};
  // Legacy editors use expandedChildren to expose an owner's child columns.
  for (const candidate of Object.values(raw.nodes)) {
    if (candidate.children?.includes(parent.id) && !candidate.expandedChildren?.includes(parent.id)) {
      (candidate.expandedChildren ??= []).push(parent.id);
    }
  }
}

export function setFeatured(raw, chapterId, id, featured) {
  const source=raw.nodes[id];
  const refs=Object.values(raw.nodes).filter(node=>node.kind==='star' && node.sourceId===id);
  if (!source || featured===Boolean(refs.length)) return;
  if (featured) {
    const rootId=getStarRootIdForRoot(chapterId);
    const root=raw.nodes[rootId] ??= {id:rootId,label:rootId,title:'Starred',description:'',kind:'root-star',
      starForRoot:chapterId,thumbnailPath:'',files:{},expandedChildren:[],children:[],childSets:[]};
    const sets=getNodeChildSets(root);
    if(!sets.length)sets.push({id:'default',label:'Children',children:[]});
    const ref='n'+crypto.randomUUID();
    raw.nodes[ref]={id:ref,label:ref,kind:'star',sourceId:id,files:{},children:[],expandedChildren:[],childSets:[]};
    sets[0].children.push(ref);setChildren(root,sets);
    source.starredId=ref;
  } else {
    const ids=new Set(refs.map(node=>node.id));
    for(const root of Object.values(raw.nodes).filter(node=>isStarRootNode(node,node.id))){
      const sets=getNodeChildSets(root);
      if(sets.some(set=>set.children.some(child=>ids.has(child)))){
        setChildren(root,sets.map(set=>({...set,children:set.children.filter(child=>!ids.has(child))})));
      }
    }
    for(const ref of ids)delete raw.nodes[ref];
    source.starredId='';
  }
}

export function deleteSketch(raw, chapterId, id) {
  const emptyNotes={textBoxes:[]},emptyImages={images:[]};
  const project = () => projectNotebook(raw,emptyNotes,emptyImages).chapters.find(ch => ch.id === chapterId);
  const chapter=project(),entry=chapter && layoutProcessMap(chapter).byId.get(id);
  if (!entry) throw new Error('The sketch is no longer in this chapter.');
  removeSketch(chapter,entry);
  const children=getNodeChildSets(raw.nodes[id]).flatMap(s=>s.children);
  const removed=new Set([id,...Object.keys(raw.nodes).filter(key=>raw.nodes[key].kind==='star' && raw.nodes[key].sourceId===id)]);
  for (const key of removed) delete raw.nodes[key];
  for (const node of Object.values(raw.nodes)) {
    if (!getNodeChildSets(node).some(s=>s.children.some(child=>removed.has(child)))) continue;
    const sets = (node.childSets || getNodeChildSets(node)).map(set=>({...set,
      children:set.children.flatMap(child=>child===id ? children : removed.has(child) ? [] : [child])}));
    setChildren(node,sets);
  }
  // A splice in an old column can change which tile its following fork appears
  // to originate from. Only annotate records whose visible link needs restoring.
  const inferred=new Map(project().nodes.map(n=>[n.id,n]));
  for (const wanted of chapter.nodes) {
    const now=inferred.get(wanted.id);
    if (now && now.from===wanted.from && now.kind===wanted.kind && !!now.startsThread===!!wanted.startsThread) continue;
    raw.nodes[wanted.id].notebookStep={...raw.nodes[wanted.id].notebookStep,from:wanted.from,
      kind:wanted.kind,startsThread:!!wanted.startsThread};
  }
}
