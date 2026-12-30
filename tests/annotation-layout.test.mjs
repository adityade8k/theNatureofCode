import test from 'node:test';
import assert from 'node:assert/strict';
import { annotationWidth, layoutProcessItems, layoutProcessMap, processWire } from '../src/notebook/process-map.js';

function chapter(vertical=false) {
  const nodes=Array.from({length:10},(_,i)=>({id:'step'+i,from:i?'step'+(i-1):null}));
  nodes.push({id:'fork',from:'step0',startsThread:true});
  return layoutProcessMap({nodes,heroes:[{source:'step0'},{source:'step7'}]},vertical);
}
function item(map,anchorId,height=144,fields={}) {
  const source={chapterId:'week',anchorId,type:'note',...fields};
  return {source,width:annotationWidth(map,source),height};
}
function checkSpacing(map,items) {
  for(const a of items){
    assert.ok(a.x>=0 && a.y>=0 && a.x+a.width<=map.width && a.y+a.height<=map.height);
    for(const b of [map.group,...map.entries,...items]){
      if(a===b)continue;
      assert.ok(a.x+a.width+8<=b.x || b.x+b.width+8<=a.x ||
        a.y+a.height+8<=b.y || b.y+b.height+8<=a.y,'Overlapping '+a.source.anchorId);
    }
  }
}

test('introductions and a reference photo stay together before the first tile on both layouts',()=>{
  for(const compact of [false,true]){
    const map=chapter(compact);
    const items=[item(map,'week'),item(map,'week',220),item(map,'week',249,{type:'image'})];
    layoutProcessItems(map,items);
    checkSpacing(map,items);
    assert.ok(items.every(i=>i.y+i.height<map.entries[0].y));
    if(compact)assert.ok(items[2].y>items[1].y && items[1].y>items[0].y);
    else assert.ok(items.every(i=>i.y===map.grid.top));
  }
});
test('notes stay with the original step on either side of forks, including tall paragraphs',()=>{
  const map=chapter();
  const first=item(map,'step0',260),last=item(map,'step7',312),next=item(map,'step8');
  const items=[first,last,next];
  layoutProcessItems(map,items);
  checkSpacing(map,items);
  assert.ok(first.y+first.height<map.byId.get('step0').y); // fork rail below
  assert.ok(last.y>map.byId.get('step7').y);
  for(const i of items){
    const step=map.byId.get(i.source.anchorId);
    assert.equal(i.anchor,step);
    assert.ok(i.x<=step.x && i.x+i.width>=step.x+step.thumb);
    assert.ok(Math.min(Math.abs(step.y-i.y-i.height),Math.abs(i.y-step.y-step.height))<=24);
  }
});
test('compact notes sit directly after their step and push the next sketch and its wire clear',()=>{
  const map=chapter(true),step=map.byId.get('step2'),next=step.next;
  const text=item(map,step.node.id,207),image=item(map,step.node.id,249,{type:'image'});
  layoutProcessItems(map,[text,image]);
  checkSpacing(map,[text,image]);
  assert.ok(step.y<text.y && text.y<image.y && image.y+image.height<next.y);
  assert.match(processWire(step,next,true),/ Q /);
});
test('dragging overrides just one layout and does not shift later rows',()=>{
  for(const compact of [false,true]){
    const before=chapter(compact),after=chapter(compact);
    layoutProcessItems(before,[item(before,'step3')]);
    const moved=item(after,'step3',144,{positions:{[compact?'compact':'wide']:{x:50,y:2900,keepSpace:true}}});
    layoutProcessItems(after,[moved]);
    assert.deepEqual([moved.x,moved.y],[50,2900]);
    assert.deepEqual(before.entries.map(e=>e.y),after.entries.map(e=>e.y));
  }
});
test('orphaned and old annotations still get space on the map',()=>{
  for(const compact of [false,true]){
    const map=chapter(compact);
    const items=[item(map,'step2'),item(map,'removed'),item(map,undefined)];
    layoutProcessItems(map,items);
    checkSpacing(map,items);
  }
});
