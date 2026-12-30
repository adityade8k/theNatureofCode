import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {coverId,projectNotebook} from '../src/notebook/archive.js';
import {readSketchDetails} from '../src/notebook/details.js';
import {textStyle,layoutCover} from '../src/notebook/typography.js';
import {layoutProcessMap} from '../src/notebook/process-map.js';

function fixture(){
  return {roots:['week'],nodes:{
    week:{id:'week',kind:'root',title:'Week 1: Randomness',children:['step']},
    step:{id:'step',kind:'normal',title:'',description:'An early test',children:[]}
  }};
}
test('a fallback title cannot pass as an authored title, and both fields must have content',()=>{
  const book=projectNotebook(fixture(),{textBoxes:[]},{images:[]});
  const step=book.chapters[0].nodes[0];
  assert.equal(step.title,'Untitled sketch');
  assert.equal(readSketchDetails(step.savedTitle,step.description).missing,'title');
  assert.equal(readSketchDetails('  ','\n').missing,'title');
  assert.equal(readSketchDetails('Walker',' \t \n ').missing,'description');
  assert.deepEqual(readSketchDetails('  Walker ',' A test. '),{title:'Walker',description:'A test.',missing:null});
});
test('title page settings and annotations do not change the sketch tree or absorb legacy notes',()=>{
  const raw=fixture();
  raw.notebook={title:'Studio',description:'Experiments',byline:'Me',styles:{title:{textWidth:680,style:{bold:true}}}};
  const before=structuredClone(raw);
  const notes={textBoxes:[{id:'one',chapterId:coverId,text:'Above Week 1'},{id:'two',text:'Legacy',x:32,y:0}]};
  const images={images:[{id:'photo',chapterId:coverId,src:'/canvas-images/photo.png'}]};
  const book=projectNotebook(raw,notes,images);
  assert.equal(book.title,'Studio');
  assert.equal(book.byline,'Me');
  assert.equal(book.cover.styles.title.textWidth,680);
  assert.deepEqual(book.cover.items.map(i=>i.id),['one','photo']);
  assert.deepEqual(book.chapters[0].items.map(i=>i.id),['two']);
  assert.equal(book.chapters.length,1);
  assert.deepEqual(raw,before);
});
test('text defaults, bounded sizes and finite font choices survive a round trip',()=>{
  assert.equal(textStyle({},'title').size,null);
  assert.equal(textStyle({size:8,font:'unknown'},'title').font,'script');
  assert.equal(textStyle({size:8},'title').size,32);
  assert.equal(textStyle({size:300},'title').size,200);
  const style={bold:true,italic:true,underline:true,font:'mono',size:18};
  assert.deepEqual(textStyle(style),style);
});
test('the cover height follows the lowest item as it moves, reflows or is removed',()=>{
  const byline={width:200,height:60,source:{field:'byline'}};
  const intro={width:320,height:90,source:{field:'description'}};
  const image={width:160,height:75,source:{positions:{wide:{x:995,y:450}}}};
  const all=[byline,intro,image];
  assert.equal(layoutCover(all,1000,false),525);
  assert.equal(image.x,840);
  assert.equal(intro.y,0);
  image.source.positions.wide.y=100;
  assert.equal(layoutCover(all,1000,false),175);
  assert.equal(layoutCover(all.slice(0,2),1000,false),90);
  byline.width=360;
  assert.equal(layoutCover(all.slice(0,2),1000,false),168);
  assert.equal(layoutCover(all,370,true),261);
});
test('featured captions clear the first thumbnail on desktop and compact layouts',()=>{
  for(const vertical of [false,true]){
    const map=layoutProcessMap({nodes:[{id:'step'}],heroes:[{source:'step'}]},vertical);
    const first=map.group.items.get('step');
    assert.ok(first.y>=32);
    assert.equal(map.group.y+first.y,map.grid.top);
    assert.ok(map.group.y+map.group.height<map.entries[0].y);
  }
});
test('editor and viewer use the same toolbar without a second chapter selector',async()=>{
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
  assert.equal((html.match(/id="index-button"/g)||[]).length,1);
  assert.doesNotMatch(html,/tool-rail|target-chapter|mode-switch/);
  assert.match(html,/id="sketch-details"/);
  assert.match(html,/id="details-description" required/);
  const {icons}=await import('../src/notebook/icons.js');
  for(const [,name] of html.matchAll(/data-icon="(\w+)"/g))assert.ok(icons[name],name);
});
