const desktopGrid = {left:24, top:43, pitchX:176, pitchY:208, width:144, height:192, thumb:96, featuredThumb:144};
const compactGrid = {left:36, top:43, pitchX:160, pitchY:96, width:148, height:80, thumb:48, featuredThumb:66};
const arrowStem = 10; // Straight approach in canvas units, longer than the open arrowhead.
const foldColumns=8;
const leftTurnRail=2, rightTurnGap=36;

function featuredGroup(featured, grid, compact) {
  if(!featured.size)return null;
  const cols=compact?Math.min(2,featured.size):Math.min(5,featured.size<=3?featured.size:Math.ceil(featured.size/2));
  const rows=Math.ceil(featured.size/cols),header=34;
  const items=new Map();
  [...featured].forEach((id,i)=>items.set(id,{x:i%cols*grid.pitchX,y:header+Math.floor(i/cols)*grid.pitchY}));
  return {
    x:grid.left,y:grid.top-header,cols,rows,items,thumb:grid.featuredThumb,header,
    cellW:grid.width,cellH:grid.height,gapX:grid.pitchX-grid.width,gapY:grid.pitchY-grid.height,
    width:(cols-1)*grid.pitchX+grid.width,height:header+(rows-1)*grid.pitchY+grid.height
  };
}

// Give overlapping forks separate tracks between two columns. Later forks
// take the widest free gap so an existing connector keeps its position.
function forkRail(tracks,column,fromRow,toRow){
  const grid=desktopGrid,left=grid.left+column*grid.pitchX;
  const inGutter=tracks[column] ??= [];
  const occupied=inGutter.filter(track=>track.to>=fromRow && track.from<=toRow).map(track=>track.x);
  if(column===foldColumns-1)occupied.push(left+grid.thumb+rightTurnGap);
  const stops=[left+grid.thumb+16,...occupied,left+grid.pitchX-16].sort((a,b)=>a-b);
  let widest=0,x=0;
  for(let i=1;i<stops.length;i++){
    const gap=stops[i]-stops[i-1];
    if(gap>widest){widest=gap;x=(stops[i-1]+stops[i])/2}
  }
  inGutter.push({from:fromRow,to:toRow,x});
  return x;
}

// Roots and forks each start a thread on a fresh row. A fork starts left to
// right with room for its first continuation, even on a returning parent row.
function placeThreads(roots,firstRow){
  const pending=roots.slice().reverse(),tracks=[];
  let row=firstRow;
  while(pending.length){
    const start=pending.pop(),parent=start.parent;
    let column=0,direction=1;
    if(parent){
      const nextColumn=parent.column+1;
      column=nextColumn<foldColumns-1 ? nextColumn : 0;
      start.forkRailX=forkRail(tracks,parent.column,parent.row,row);
    }
    for(let entry=start;entry;entry=entry.next){
      entry.row=row;entry.column=column;
      for(const child of entry.children)if(child!==entry.next)pending.push(child);
      if(entry.next){
        if(column+direction<0 || column+direction>=foldColumns){row++;direction=-direction}
        else column+=direction;
      }
    }
    row++;
    // Author edits append nodes. A later fork, even on an earlier sketch,
    // goes after the forks already on the canvas.
    pending.sort((a,b)=>b.sourceOrder-a.sourceOrder);
  }
}

export function layoutProcessMap(chapter, vertical=false) {
  const entries=chapter.nodes.map((node,sourceOrder)=>({node,sourceOrder,children:[],parent:null,rank:Infinity,rail:0}));
  const byId=new Map(entries.map(entry=>[entry.node.id,entry]));
  const featured=new Set(chapter.heroes.map(h=>h.source).filter(id=>byId.has(id)));
  const roots=[],seen=new Set(),order=[];
  chapter.heroes.forEach((h,i)=>{
    const entry=byId.get(h.source);if(entry)entry.rank=Math.min(entry.rank,i);
  });
  for(const entry of entries){
    const parent=byId.get(entry.node.from);
    if(parent && parent!==entry)parent.children.push(entry);else roots.push(entry);
  }
  function visit(entry,parent){
    seen.add(entry);entry.parent=parent;
    entry.children=entry.children.filter(child=>!seen.has(child));
    for(const child of entry.children){
      visit(child,entry);entry.rank=Math.min(entry.rank,child.rank);
    }
    entry.children.sort((a,b)=>Number(!!a.node.startsThread)-Number(!!b.node.startsThread) ||
      Number(b.node.kind==='continue')-Number(a.node.kind==='continue') ||
      a.rank-b.rank || (a.node.y??Infinity)-(b.node.y??Infinity) || (a.node.x??Infinity)-(b.node.x??Infinity));
    // Older notebooks used "branch" for the first sketch in an imported column,
    // including single successors. Keep that successor when an author adds a fork.
    entry.next=entry.children.find(child=>!child.node.startsThread);
  }
  for(const root of roots)visit(root,null);
  // Keep imported disconnected cycles visible without repeating their nodes.
  for(const entry of entries)if(!seen.has(entry)){roots.push(entry);visit(entry,null)}
  function collect(entry,rail){
    order.push(entry);entry.rail=rail;
    for(const child of entry.children)collect(child,rail+(entry.children.length>1?1:0));
  }
  for(const root of roots)collect(root,0);

  const grid=vertical?compactGrid:desktopGrid,group=featuredGroup(featured,grid,vertical);
  const firstRow=group?.rows||0;
  if(!vertical)placeThreads(roots,firstRow);
  const maxRail=Math.max(1,...order.map(e=>e.rail));
  const nearestRail=grid.left-5-arrowStem-6;
  let columns=Math.max(group?.cols||0,vertical?2:4);
  for(const [i,entry] of order.entries()){
    if(vertical){
      entry.column=0;entry.row=firstRow+i;
      entry.railX=3+(nearestRail-3)*entry.rail/maxRail;
    }
    entry.x=grid.left+entry.column*grid.pitchX;entry.y=grid.top+entry.row*grid.pitchY;
    entry.featured=featured.has(entry.node.id);
    entry.thumb=grid.thumb;
    entry.width=vertical?grid.pitchX+grid.width:112;
    entry.height=entry.thumb+(vertical?8:48);
    columns=Math.max(columns,entry.column+1);
  }
  const width=grid.left+(columns-1)*grid.pitchX+grid.width+20;
  const height=Math.max(grid.top+grid.pitchY*(vertical?3:2), ...order.map(e=>e.y+e.height),group?group.y+group.height:0)+16;
  return {entries:order,byId,featured,grid,group,columns,width,height,vertical};
}

export function removeSketch(chapter,entry){
  const {node,parent,children}=entry;
  for(const child of children){
    child.node.from=parent?.node.id ?? null;
    child.node.kind=parent?'branch':'root';
    if(!parent)delete child.node.startsThread;
    else if(node.startsThread)child.node.startsThread=true;
  }
  if(parent && children.length){
    // Keep the same visible trunk when the surviving branches move up a step.
    const nextMain=parent.next===entry?entry.next:parent.next;
    if(nextMain)nextMain.node.kind='continue';
  }
  chapter.nodes=chapter.nodes.filter(sketch=>sketch.id!==node.id);
  chapter.heroes=chapter.heroes.filter(hero=>hero.source!==node.id);
}

// A chapter anchor belongs with the featured work. A sketch anchor follows
// the original tile, even when there is also a featured copy of that sketch.
export function annotationWidth(map,source) {
  const {grid,vertical}=map;
  if(!vertical && map.byId.has(source.anchorId))return grid.pitchX+grid.thumb+8;
  if(vertical && source.type==='image' && !source.anchorId)return grid.width;
  return grid.pitchX+grid.width;
}

export function layoutProcessItems(map, items) {
  if(!items.length)return;
  const profile=map.vertical?'compact':'wide',automatic=[],fixed=[];
  for(const item of items){
    const pin=item.source.positions?.[profile];
    if(!pin){automatic.push(item);continue}
    item.x=pin.x;item.y=pin.y;fixed.push(item);
    // A manual move shouldn't collapse the space under the user's pointer.
    if(pin.keepSpace && (map.vertical || item.source.anchorId))automatic.push({...item});
  }
  if(!map.entries.length){
    let y=map.grid.top+map.grid.pitchY;
    for(const item of automatic){
      item.x=map.grid.left;item.y=y;
      y+=Math.ceil((item.height+12)/map.grid.pitchY)*map.grid.pitchY;
    }
  }else if(automatic.length){
    const opening=[],body=[];
    for(const item of automatic){
      const {anchorId,chapterId}=item.source;
      (anchorId && anchorId===chapterId ? opening : body).push(item);
    }
    const intro=placeOpening(map,opening);
    if(map.vertical)placeAutomaticItems(map,body,fixed);
    else{
      const placed=placeTileNotes(map,body,intro);
      const remaining=body.filter(item=>!placed.has(item));
      if(remaining.length)placeAutomaticItems(map,remaining,[...fixed,...opening,...placed]);
    }
    map.height=Math.max(map.height,...map.entries.map(e=>e.y+e.height+16));
  }
  for(const item of items){
    map.width=Math.max(map.width,item.x+item.width+16);
    map.height=Math.max(map.height,item.y+item.height+16);
  }
}

function placeOpening(map,items){
  const {grid,group,vertical}=map;
  let x=grid.left+(vertical?0:(group?.cols||0)*grid.pitchX);
  let y=vertical?map.entries[0].y:grid.top;
  const blocks=group?[group]:[];
  for(const item of items){
    if(x+item.width>map.width-16){
      x=grid.left;y=Math.max(y,...blocks.map(b=>b.y+b.height+24));
    }
    item.x=x;item.y=y;blocks.push(item);
    x+=item.width+grid.pitchX-grid.width;
  }
  const offset=Math.max(0,...items.map(item=>item.y+item.height+32-map.entries[0].y));
  for(const entry of map.entries)entry.y+=offset;
  return blocks;
}

// Reserve the space between adjacent sketch rows using measured text heights.
// Try the two grid alignments below the tile first. At a fork, the clear
// space is sometimes above the tile instead. Keep branch lines out of notes.
function placeTileNotes(map,items,opening){
  const {left,pitchX,pitchY}=map.grid;
  const rows=new Map(),rails=[],placed=new Set();
  for(const entry of map.entries){
    if(!rows.has(entry.row))rows.set(entry.row,[]);
    rows.get(entry.row).push(entry);
    if(!entry.parent || entry.parent.row===entry.row)continue;
    const link=desktopConnector(entry.parent,entry);
    rails.push({from:entry.parent.row,to:entry.row,x:link.rail??link.points[1][0],cross:!!link.points});
  }
  const overlaps=(a,b)=>a.x<b.x+b.width+24 && b.x<a.x+a.width+24;
  let previous=opening,nextY=map.entries[0].y;
  for(const [row,entries] of [...rows].sort(([a],[b])=>a-b)){
    const above=[],below=[];
    for(const entry of entries.sort((a,b)=>b.column-a.column)){
      for(const item of items){
        if(item.source.anchorId!==entry.node.id)continue;
        for(const band of [below,above]){
          const gap=band===below?row:row-1;
          const x=[entry.x,entry.x-pitchX].find(x=>x>=left && x+item.width<=map.width-16 &&
            !band.some(other=>overlaps({x,width:item.width},other)) &&
            !rails.some(r=>r.from<=gap && gap<r.to && r.x>x-12 && r.x<x+item.width+12));
          if(x===undefined)continue;
          item.x=x;item.anchor=entry;band.push(item);placed.add(item);break;
        }
      }
    }
    // Some long forks cross back to column zero 32px above this row.
    const clearance=rails.some(r=>r.cross && r.to===row)?56:22;
    let y=nextY;
    for(const item of above){
      const top=Math.max(map.grid.top,...previous.filter(p=>overlaps(p,item)).map(p=>p.y+p.height+40));
      y=Math.max(y,top+item.height+clearance);
    }
    for(const item of above)item.y=y-clearance-item.height;
    for(const entry of entries)entry.y=y;
    for(const item of below)item.y=y+entries[0].height+14;
    nextY=Math.max(y+pitchY,...below.map(item=>item.y+item.height+60));
    previous=[...entries,...below];
  }
  return placed;
}

function placeAutomaticItems(map,items,fixed){
  const near=new Map();
  const imported=map.entries.filter(entry=>Number.isFinite(entry.node.x)&&Number.isFinite(entry.node.y));
  for(const item of items){
    let neighbors=[];
    const anchor=map.byId.get(item.source.anchorId);
    if(anchor)neighbors.push({entry:anchor,dx:0,dy:0,distance:0});
    else if(Number.isFinite(item.source.x) && Number.isFinite(item.source.y)){
      const x=item.source.x+item.source.width/2,y=item.source.y+item.source.height/2;
      neighbors=imported.map(entry=>{
        const dx=x-entry.node.x-45,dy=y-entry.node.y-45;
        return {entry,dx,dy,distance:Math.hypot(dx,dy)};
      }).sort((a,b)=>a.distance-b.distance).slice(0,3);
    }
    if(!neighbors.length){
      const index=Math.round((item.source.readingFraction??0)*(map.entries.length-1));
      neighbors.push({entry:map.entries[index],dx:0,dy:0,distance:0});
    }
    near.set(item,neighbors);
  }
  if(map.vertical){
    const following=new Map();
    for(const item of items){
      const entry=near.get(item)[0].entry;
      if(!following.has(entry))following.set(entry,[]);
      following.get(entry).push(item);
    }
    let offset=0;
    for(const entry of map.entries){
      entry.y+=offset;
      let y=entry.y+entry.height+12;
      for(const item of following.get(entry)||[]){
        item.x=map.grid.left;item.y=y;
        y+=item.height+30;
      }
      offset+=Math.max(0,y-entry.y-map.grid.pitchY);
    }
    return;
  }

  const occupied=[...map.entries,...fixed];
  if(map.group)occupied.push(map.group);
  const reserve=(x1,y1,x2,y2)=>occupied.push({
    x:Math.min(x1,x2)-2,y:Math.min(y1,y2)-2,width:Math.abs(x2-x1)+4,height:Math.abs(y2-y1)+4
  });
  for(const entry of map.entries){
    if(!entry.parent)continue;
    const connector=desktopConnector(entry.parent,entry);
    if(connector.points){
      for(let i=1;i<connector.points.length;i++)reserve(...connector.points[i-1],...connector.points[i]);
      continue;
    }
    const {x1,y1,x2,y2,rail}=connector;
    if(entry.row===entry.parent.row){reserve(x1,y1,x2,y2);continue}
    const {exitY,entryY}=railTurns(x1,y1,x2,y2,rail);
    reserve(x1,y1,rail,exitY);reserve(rail,exitY,rail,entryY);reserve(rail,entryY,x2,y2);
  }
  const originalHeight=map.height;
  for(const item of items){
    let aimX=0,aimY=0,total=0;
    for(const {entry,dx,dy,distance} of near.get(item)){
      const weight=1/(40+distance)**2;
      aimX+=(entry.x+entry.width/2+Math.max(-150,Math.min(150,dx)))*weight;
      aimY+=(entry.y+entry.thumb/2+Math.max(-150,Math.min(150,dy)))*weight;
      total+=weight;
    }
    aimX=aimX/total-item.width/2;aimY=aimY/total-item.height/2;
    let best=Infinity;
    // The extra row beyond the lower edge is always available if the tree
    // is dense. Prefer the open space closest to the original neighborhood.
    const {left,top,pitchX,pitchY}=map.grid;
    for(let y=top;y<=map.height+pitchY;y+=pitchY){
      for(let x=left;x+item.width<=map.width-8;x+=pitchX){
        const cost=(x-aimX)**2+(y-aimY)**2+.42*Math.max(0,y+item.height-originalHeight)**2;
        if(cost>=best)continue;
        if(occupied.some(r=>x<r.x+r.width+12 && x+item.width+12>r.x &&
          y<r.y+r.height+12 && y+item.height+12>r.y))continue;
        item.x=x;item.y=y;best=cost;
      }
    }
    if(!Number.isFinite(best)){item.x=left;item.y=top+Math.ceil((map.height+12-top)/pitchY)*pitchY}
    occupied.push(item);
    map.width=Math.max(map.width,item.x+item.width+16);
    map.height=Math.max(map.height,item.y+item.height+16);
  }
}

// This dotted guide is only drawn for the preview being traced. Solid arrows
// remain reserved for actual parent-child relationships.
export function previewGuide(map, id) {
  const group = map.group, item = group?.items.get(id);
  if (!item) return '';
  const entry = map.byId.get(id);
  const cellX = group.x+item.x, cellY = group.y+item.y;
  const startY = cellY+group.thumb/2;
  const gapY = cellY+group.cellH+group.gapY/2;
  // Give the preview guide its own landing above the incoming branch arrow.
  const endY = entry.y+entry.thumb/4;
  const x1=map.vertical?cellX-3:cellX+group.thumb+3, x2=entry.x-6;
  const exit=map.vertical?cellX-group.gapX/2:cellX+group.cellW+group.gapX/2;
  const arrival=map.vertical?2:entry.x-group.gapX/2;
  if(exit===arrival || (map.vertical && item.x===0))return railCurve(x1,startY,x2,endY,arrival);
  return roundedGuide([[x1,startY],[exit,startY],[exit,gapY],[arrival,gapY],[arrival,endY],[x2,endY]]);
}

function roundedGuide(points,endStem=0){
  let d='M '+points[0].join(' ');
  for(let i=1;i<points.length-1;i++){
    const [px,py]=points[i-1],[x,y]=points[i],[nx,ny]=points[i+1];
    const outgoing=Math.abs(nx-x)+Math.abs(ny-y);
    let r=Math.min(18,(Math.abs(x-px)+Math.abs(y-py))/2,outgoing/2);
    if(i===points.length-2)r=Math.min(r,Math.max(0,outgoing-endStem));
    d+=' L '+(x-Math.sign(x-px)*r)+' '+(y-Math.sign(y-py)*r)+
      ' Q '+x+' '+y+' '+(x+Math.sign(nx-x)*r)+' '+(y+Math.sign(ny-y)*r);
  }
  return d+' L '+points.at(-1).join(' ');
}

export function smoothLink(x1,y1,x2,y2,vertical=false){
  const start='M '+x1+' '+y1;
  if(y1===y2)return start+' H '+x2;
  if(x1===x2)return start+' V '+y2;
  const midX=(x1+x2)/2,midY=(y1+y2)/2;
  return start+(vertical?' C '+x1+' '+midY+' '+x2+' '+midY:' C '+midX+' '+y1+' '+midX+' '+y2)+' '+x2+' '+y2;
}

// Keep each turn inside its gutter and finish the bend before the chevron.
function railTurns(x1,y1,x2,y2,rail){
  const limit=Math.min(28,Math.abs(y2-y1)/2),direction=Math.sign(y2-y1);
  const exitRadius=Math.min(limit,Math.abs(rail-x1));
  const entryRadius=Math.min(limit,Math.max(0,Math.abs(x2-rail)-arrowStem));
  return {
    exitX:rail-Math.sign(rail-x1)*exitRadius, exitY:y1+direction*exitRadius,
    entryX:rail+Math.sign(x2-rail)*entryRadius, entryY:y2-direction*entryRadius
  };
}
function railCurve(x1,y1,x2,y2,rail){
  if(y1===y2)return smoothLink(x1,y1,x2,y2);
  const {exitX,exitY,entryX,entryY}=railTurns(x1,y1,x2,y2,rail);
  return 'M '+x1+' '+y1+' H '+exitX+' Q '+rail+' '+y1+' '+rail+' '+exitY+
    ' V '+entryY+' Q '+rail+' '+y2+' '+entryX+' '+y2+' H '+x2;
}

function desktopConnector(parent, child){
  const fork=child.forkRailX!==undefined;
  const y1=parent.y+parent.thumb*(fork ? 0.72 : 0.5), y2=child.y+child.thumb/2;
  if(fork && child.column===0){
    // Cross between rows so the new thread can enter from the left margin.
    const rail=child.forkRailX,crossY=child.y-(desktopGrid.pitchY-child.height)/2;
    return {points:[[parent.x+parent.thumb+4,y1],[rail,y1],[rail,crossY],
      [leftTurnRail,crossY],[leftTurnRail,y2],[child.x-5,y2]]};
  }
  if(parent.column===child.column){
    const left=parent.column===0;
    return {x1:left?parent.x-4:parent.x+parent.thumb+4,y1,x2:left?child.x-5:child.x+child.thumb+5,y2,
      rail:left?leftTurnRail:parent.x+parent.thumb+rightTurnGap};
  }
  const right=child.column>parent.column;
  const x1=right?parent.x+parent.thumb+4:parent.x-4;
  const x2=right?child.x-5:child.x+child.thumb+5;
  const rail=child.forkRailX??(Math.min(parent.x,child.x)+desktopGrid.width+4);
  return {x1,y1,x2,y2,rail};
}

export function processWire(parent,child,vertical){
  if(vertical){
    if(child.y===parent.y+compactGrid.pitchY){
      return smoothLink(parent.x+parent.thumb/2,parent.y+parent.thumb+3,child.x+child.thumb/2,child.y-5,true);
    }
    return railCurve(parent.x-4,parent.y+parent.thumb/2,child.x-5,child.y+child.thumb/2,parent.railX);
  }
  const connector=desktopConnector(parent,child);
  if(connector.points)return roundedGuide(connector.points,arrowStem);
  const {x1,y1,x2,y2,rail}=connector;
  return parent.row===child.row?smoothLink(x1,y1,x2,y2):railCurve(x1,y1,x2,y2,rail);
}
