// Navigation uses the ring's survey frame. Points are pairs of east / north metres.
export const distance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
export const heading=(a,b)=>Math.atan2(b[0]-a[0],b[1]-a[1]);
export const turn=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
export const isWalkable=elevation=>elevation>=-9000;
export const canStep=(from,to)=>isWalkable(from)&&isWalkable(to)&&Math.abs(to-from)<=250;
const STEPS=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]];

function frontier(){
  const data=[];
  return {
    get length(){return data.length},
    push(entry){
      let i=data.length;
      while(i>0){
        const parent=(i-1)>>1;
        if(data[parent].priority<=entry.priority)break;
        data[i]=data[parent];i=parent;
      }
      data[i]=entry;
    },
    take(){
      const first=data[0],last=data.pop();
      if(!data.length)return first;
      let i=0;
      while(2*i+1<data.length){
        let child=2*i+1;
        if(child+1<data.length&&data[child+1].priority<data[child].priority)child++;
        if(data[child].priority>=last.priority)break;
        data[i]=data[child];i=child;
      }
      data[i]=last;
      return first;
    }
  };
}

export function navigatorFor(grid,path,{width=1200,height:rows=1000,minE=260,maxN=180,cell=.25}={}){
  if (grid.length!==width*rows) throw new Error('歩行範囲のデータが一致しません');
  const index=(e,n)=>{
    const x=Math.round((e-minE)/cell),y=Math.round((maxN-n)/cell);
    return x<0||y<0||x>=width||y>=rows ? -1:y*width+x;
  };
  const point=i=>[minE+(i%width)*cell,maxN-Math.floor(i/width)*cell];
  const height=(e,n)=> (grid[index(e,n)]??-32768)/1000;
  function clear(a,b){
    const start=index(...a),end=index(...b);
    if(!isWalkable(grid[start])||!isWalkable(grid[end]))return false;
    if(start===end)return true;
    const ex=(a[0]-minE)/cell+.5, ny=(maxN-a[1])/cell+.5;
    const dx=(b[0]-a[0])/cell, dy=(a[1]-b[1])/cell;
    const stepX=Math.sign(dx),stepY=Math.sign(dy);
    let x=start%width,y=Math.floor(start/width);
    const targetX=end%width,targetY=Math.floor(end/width);
    const deltaX=1/Math.abs(dx),deltaY=1/Math.abs(dy);
    let nextX=stepX===0?Infinity:(x+(stepX>0?1:0)-ex)/dx;
    let nextY=stepY===0?Infinity:(y+(stepY>0?1:0)-ny)/dy;
    let last=grid[start];
    // Visit every cell the segment enters. Longer planned paths and short
    // frame-by-frame movements then agree at the corners of obstacles.
    while(x!==targetX||y!==targetY){
      const tx=x===targetX?Infinity:nextX,ty=y===targetY?Infinity:nextY;
      if(Math.abs(tx-ty)<1e-9){
        const horizontal=grid[y*width+x+stepX],vertical=grid[(y+stepY)*width+x];
        if(!canStep(last,horizontal)||!canStep(last,vertical))return false;
        x+=stepX;y+=stepY;nextX+=deltaX;nextY+=deltaY;
      }else if(tx<ty){
        x+=stepX;nextX+=deltaX;
      }else{
        y+=stepY;nextY+=deltaY;
      }
      const value=grid[y*width+x];
      if(!canStep(last,value))return false;
      last=value;
    }
    return true;
  }
  const metres=[0];
  for(let i=1;i<path.length;i++)metres.push(metres[i-1]+distance(path[i-1],path[i]));
  function project(p){
    let best=Infinity,found={q:path[0],i:0,d:distance(p,path[0]),along:0};
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i],dx=b[0]-a[0],dy=b[1]-a[1];
      const length=dx*dx+dy*dy;
      if(length<1e-12)continue;
      const k=Math.min(1,Math.max(0,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length));
      const q=[a[0]+dx*k,a[1]+dy*k],d=distance(q,p);
      if(d<best){best=d;found={q,i,d,along:metres[i-1]+k*(metres[i]-metres[i-1])};}
    }
    return found;
  }
  function join(start,goal){
    if(clear(start,goal)) return [goal];
    const src=index(...start),dst=index(...goal);
    if(!isWalkable(grid[src])||!isWalkable(grid[dst]))return [];
    const targetX=dst%width,targetY=Math.floor(dst/width);
    const queue=frontier(),reached=new Map();
    const root={index:src,cost:0,priority:0,previous:null};
    reached.set(src,root);queue.push(root);
    let end;
    while(queue.length){
      const current=queue.take(),a=current.index;
      if(reached.get(a)!==current)continue;
      if(a===dst){end=current;break}
      current.closed=true;
      const x=a%width,y=Math.floor(a/width),from=grid[a];
      for(const [dx,dy] of STEPS){
        const nx=x+dx,ny=y+dy;
        if(nx<0||nx>=width||ny<0||ny>=rows)continue;
        const b=ny*width+nx;
        if(!canStep(from,grid[b]))continue;
        const diagonal=dx&&dy;
        if(diagonal&&(!canStep(from,grid[a+dx])||!canStep(from,grid[a+dy*width])))continue;
        const cost=current.cost+(diagonal?14:10);
        const known=reached.get(b);
        if(known&&(known.closed||known.cost<=cost))continue;
        const next={index:b,cost,priority:cost+16.8*Math.hypot(targetX-nx,targetY-ny),previous:current};
        reached.set(b,next);queue.push(next);
      }
    }
    if(!end)return [];
    const way=[goal];
    for(let current=end;current;current=current.previous)way.push(point(current.index));
    way.reverse();
    const reduced=[];
    let base=start;
    for(let i=0;i<way.length;){
      let j=i;
      while(j+1<way.length&&j-i<128&&clear(base,way[j+1]))j++;
      const next=way[j];
      if(distance(base,next)>1e-7)reduced.push(next);
      base=next;i=j+1;
    }
    return reduced;
  }
  function route(p){
    const near=project(p);
    const connections=[near.q,...path.slice(Math.max(1,near.i))];
    const result=[];
    let last=p;
    for(const next of connections){
      if(distance(last,next)<1e-7)continue;
      const section=join(last,next);
      if(!section.length)return [];
      result.push(...section);
      last=next;
    }
    return result;
  }
  return {height,route,project,clear,join,metres};
}
