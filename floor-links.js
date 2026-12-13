import {canStep} from './navigation.js';

const landingOffset=.45;

export function floorLinks(floors, portals){
  const links=portals.flatMap(portal=>{
    const {center,fromLevel,toLevel,halfWidth}=portal;
    const [u,v]=portal.forward;
    const length=Math.hypot(u,v);
    const directed=(from,to,e,n)=>({
      from,to,center,halfWidth,
      before:[center[0]-e*landingOffset,center[1]-n*landingOffset],
      after:[center[0]+e*landingOffset,center[1]+n*landingOffset],
      along:(x,y)=>(x-center[0])*e+(y-center[1])*n,
      across:(x,y)=>(x-center[0])*n-(y-center[1])*e,
    });
    return [directed(fromLevel,toLevel,u/length,v/length),directed(toLevel,fromLevel,-u/length,-v/length)];
  });
  const edges=new Map(Object.keys(floors).map(id=>[id,links.filter(link=>link.from===id)]));
  const heightMm=(id,p)=>Math.round(floors[id].nav.height(...p)*1000);

  function move(level,a,b,toLevel){
    const current=floors[level].nav;
    // Guided routes change level only at the named doorway on that leg.
    for(const link of edges.get(level)){
      if(toLevel!==undefined&&toLevel!==link.to)continue;
      const start=link.along(...a),end=link.along(...b);
      if(start>1e-7||end<=1e-7)continue;
      const t=-start/(end-start);
      const seam=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
      if(Math.abs(link.across(...seam))>link.halfWidth)continue;
      if(current.clear(a,seam)&&canStep(heightMm(level,seam),heightMm(link.to,seam))&&
          floors[link.to].nav.clear(seam,b))return link.to;
      return null;
    }
    return current.clear(a,b)?level:null;
  }

  function opening(level,e,n,nextE,nextN){
    return edges.get(level).some(link=>{
      const before=link.along(e,n),after=link.along(nextE,nextN);
      return after>before&&after>-.13&&after<1.8&&
        Math.abs(link.across(nextE,nextN))<link.halfWidth+.14&&
        canStep(heightMm(level,[e,n]),heightMm(link.to,[nextE,nextN]));
    });
  }

  return {move,opening,between:(from,to)=>edges.get(from).find(link=>link.to===to)};
}
