import test from 'node:test';
import assert from 'node:assert/strict';
import { addChapter, addSketch, deleteSketch, projectNotebook, setFeatured } from '../src/notebook/archive.js';
import { layoutProcessMap, processWire } from '../src/notebook/process-map.js';

const notes={version:1,textBoxes:[]},images={version:1,images:[]};
const read=raw=>projectNotebook(raw,notes,images);
const map=raw=>layoutProcessMap(read(raw).chapters[0]);
function original() {
  const node=(id,children=[])=>({id,kind:'normal',title:id,description:'',files:{'sketch.js':'// '+id},
    children,expandedChildren:[...children],thumbnailPath:'/thumbs/'+id+'.png'});
  return {version:1,roots:['week'],nodes:{
    week:{...node('week',['one']),kind:'root',title:'Week 1: Randomness'},
    one:node('one',['two','three']),two:node('two',['variant']),three:node('three'),
    variant:{...node('variant'),starredId:'star'},unplaced:node('unplaced'),
    star:{id:'star',kind:'star',sourceId:'variant',children:[]},
    '__STARRED__:week':{id:'__STARRED__:week',kind:'root-star',starForRoot:'week',children:['star']}
  }};
}

test('reading native columns, star references, annotations, and an unplaced sketch is lossless',()=>{
  const raw=original(),originalRaw=structuredClone(raw);
  const items={version:1,textBoxes:[{id:'note',chapterId:'week',text:'A note about two sketches',x:4,y:9}]};
  const picture={version:1,images:[{id:'img',chapterId:'week',src:'/canvas-images/study.jpg'}]};
  const book=projectNotebook(raw,items,picture),chapter=book.chapters[0],placed=layoutProcessMap(chapter);
  assert.deepEqual(raw,originalRaw);
  assert.equal(placed.byId.get('three').parent.node.id,'two');
  assert.equal(placed.byId.get('variant').parent.node.id,'two');
  assert.equal(placed.byId.get('two').next.node.id,'three');
  assert.deepEqual(chapter.heroes,[{source:'variant'}]);
  assert.deepEqual(chapter.items.map(i=>i.id),['note','img']);
  assert.deepEqual(book.unplaced.map(n=>n.id),['unplaced']);
});

test('a new fork and continuation round-trip through the native file without moving earlier tiles',()=>{
  const raw=original();
  const before=map(raw);
  const child=(id,from,branch)=>({id,from,title:id,kind:branch?'branch':'continue',startsThread:branch,files:{'sketch.js':'// '+id}});
  addSketch(raw,'week',child('extra','two',true));
  addSketch(raw,'week',child('new-step','extra',false));
  const after=map(JSON.parse(JSON.stringify(raw)));
  for(const old of before.entries){
    const n=after.byId.get(old.node.id);
    assert.deepEqual([n.column,n.row],[old.column,old.row]);
    if(old.parent)assert.equal(processWire(old.parent,old,false),processWire(n.parent,n,false));
  }
  const fork=after.byId.get('extra'),next=after.byId.get('new-step');
  assert.equal(fork.parent.node.id,'two');
  assert.deepEqual([next.row,next.column],[fork.row,fork.column+1]);
  deleteSketch(raw,'week','extra');
  assert.equal(map(raw).byId.get('new-step').parent.node.id,'two');
  assert.deepEqual(raw.nodes['new-step'].files,{'sketch.js':'// new-step'});
});

test('a newly authored series folds after eight tiles and forks from a returning row to the right',()=>{
  const raw={roots:[],nodes:{}};
  addChapter(raw,'week','Week 4','Oscillation');
  for(let i=0;i<19;i++){
    addSketch(raw,'week',{id:'s'+i,from:i?'s'+(i-1):null,kind:i?'continue':'root',files:{},title:'s'+i});
  }
  const before=map(raw);
  assert.deepEqual(before.entries.map(n=>n.column),[0,1,2,3,4,5,6,7,7,6,5,4,3,2,1,0,0,1,2]);
  for(const [id,from] of [['edge','s8'],['returning','s12']]){
    addSketch(raw,'week',{id,from,title:id,kind:'branch',startsThread:true,files:{}});
    addSketch(raw,'week',{id:id+'-next',from:id,title:'Next',kind:'continue',files:{}});
  }
  const after=map(raw);
  assert.deepEqual([after.byId.get('edge').column,after.byId.get('edge-next').column],[0,1]);
  assert.deepEqual([after.byId.get('returning').column,after.byId.get('returning-next').column],[4,5]);
  assert.equal(after.byId.get('returning').parent.node.id,'s12');
  for(const old of before.entries) assert.equal(after.byId.get(old.node.id).row,old.row);
});

test('featuring and deleting a legacy sketch update only its star references and reconnect survivors',()=>{
  const raw=original(),normal=structuredClone(raw.nodes.variant.files);
  setFeatured(raw,'week','three',true);
  setFeatured(raw,'week','three',true);
  assert.deepEqual(read(raw).chapters[0].heroes.map(h=>h.source),['variant','three']);
  setFeatured(raw,'week','three',false);
  assert.deepEqual(read(raw).chapters[0].heroes.map(h=>h.source),['variant']);
  deleteSketch(raw,'week','two');
  assert.equal(map(raw).byId.get('variant').parent.node.id,'one');
  assert.deepEqual(raw.nodes.variant.files,normal);
  deleteSketch(raw,'week','variant');
  assert.equal(raw.nodes.star,undefined);
  assert.deepEqual(read(raw).chapters[0].heroes,[]);
});
