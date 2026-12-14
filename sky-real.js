import {sunDirection} from './sunlight.js';

// Dynamic atmospheric sky dome with rich sunset scattering, volumetric drifting clouds,
// twilight gradient, starry night sky, glowing moon, and firework cloud illumination.
export function realisticSky(T, scene) {
  const size = 256, texels = new Uint8Array(size * size * 2);
  let state = 684531;
  for (let i = 0; i < texels.length; i += 2) {
    state ^= state << 13; state ^= state >>> 17; state ^= state << 5;
    texels[i] = state >>> 24;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
    texels[2 * (x + y * size) + 1] = texels[2 * (((x + 37) & 255) + ((y + 103) & 255) * size)];
  const field = new T.DataTexture(texels, size, size, T.RGFormat);
  field.wrapS = field.wrapT = T.RepeatWrapping;
  field.minFilter = field.magFilter = T.LinearFilter;
  field.generateMipmaps = false;
  field.needsUpdate = true;

  const uniforms = {
    field: {value: field},
    sun: {value: sunDirection.clone()},
    moon: {value: new T.Vector3(0.42, 0.44, 0.79).normalize()},
    skyTop: {value: new T.Color(0.052, 0.245, 0.655)},
    skyMid: {value: new T.Color(0.32, 0.56, 0.83)},
    skyHoriz: {value: new T.Color(0.72, 0.83, 0.90)},
    sunGlow: {value: new T.Color(1.4, 1.18, 0.86)},
    cloudLit: {value: new T.Color(1.06, 1.03, 0.97)},
    cloudShade: {value: new T.Color(0.46, 0.56, 0.68)},
    sunsetMix: {value: 0.0},
    twilightMix: {value: 0.0},
    nightMix: {value: 0.0},
    starMix: {value: 0.0},
    uTime: {value: 0.0},
    uFlashPos: {value: [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()]},
    uFlashCol: {value: [new T.Vector3(), new T.Vector3(), new T.Vector3(), new T.Vector3()]},
    uOutputLinear: {value: 0.0},
  };

  const material = new T.ShaderMaterial({
    uniforms,
    side: T.BackSide,
    depthWrite: false,
    depthTest: true,
    toneMapped: false,
    vertexShader: `
      varying vec3 ray;
      void main(){
        ray=position;
        vec4 clip=projectionMatrix*modelViewMatrix*vec4(position,1.);
        gl_Position=clip.xyww;
      }`,
    fragmentShader: `
      uniform sampler2D field;
      uniform vec3 sun,moon;
      uniform vec3 skyTop,skyMid,skyHoriz,sunGlow,cloudLit,cloudShade;
      uniform float sunsetMix,twilightMix,nightMix,starMix,uTime,uOutputLinear;
      uniform vec3 uFlashPos[4];
      uniform vec3 uFlashCol[4];
      varying vec3 ray;

      float hash31(vec3 p){
        p=fract(p*0.1031);
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }

      float volume(vec3 p){
        vec3 c=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        vec2 uv=c.xy+f.xy+c.z*vec2(37.,103.)+.5;
        vec2 z=texture2D(field,uv/256.).rg;
        return mix(z.x,z.y,f.z);
      }
      vec3 octave(vec3 p){
        return mat3(.00,.80,.60,-.80,.36,-.48,-.60,-.48,.64)*p*2.08+vec3(4.7,3.3,8.1);
      }

      vec3 stars(vec3 d){
        if(starMix<0.01||d.y<0.01)return vec3(0.);
        vec3 s=d*145.;
        vec3 cell=floor(s),f=fract(s)-.5;
        float r=hash31(cell);
        vec3 col=vec3(0.);
        if(r>0.972){
          vec3 jitter=(vec3(hash31(cell+1.7),hash31(cell+4.3),hash31(cell+9.1))-.5)*.62;
          float dist=length(f-jitter);
          float twinkle=.65+.35*sin(uTime*(1.6+r*5.5)+r*60.);
          float bright=smoothstep(.16,.01,dist)*smoothstep(.972,.9995,r)*twinkle;
          vec3 tint=mix(vec3(.78,.86,1.15),vec3(1.18,.94,.72),fract(r*37.7));
          col+=tint*bright*2.2;
        }
        // Subtle second sparser layer of brighter stars
        vec3 s2=d*72.;
        vec3 c2=floor(s2),f2=fract(s2)-.5;
        float r2=hash31(c2+19.3);
        if(r2>0.988){
          vec3 j2=(vec3(hash31(c2+3.1),hash31(c2+7.7),hash31(c2+13.9))-.5)*.55;
          float dist2=length(f2-j2);
          float tw2=.72+.28*sin(uTime*(1.1+r2*4.2)+r2*43.);
          float b2=smoothstep(.15,.012,dist2)*smoothstep(.988,.9998,r2)*tw2;
          vec3 tint2=mix(vec3(.75,.88,1.25),vec3(1.25,.92,.65),fract(r2*51.3));
          col+=tint2*b2*3.4;
        }
        // Soft Milky Way glow band across upper sky
        float band=exp(-pow(dot(d,normalize(vec3(.42,.38,-.82)))*4.2,2.));
        float dust=volume(d*4.8+vec3(2.1,1.3,5.4));
        col+=vec3(.028,.038,.075)*band*smoothstep(.35,.78,dust)*smoothstep(.05,.45,d.y);
        return col*starMix*smoothstep(.02,.24,d.y);
      }

      void main(){
        vec3 d=normalize(ray);
        float h=max(0.,d.y);
        float mu=max(0.,dot(d,sun));
        float muRaw=dot(d,sun);

        // Rich multi-stop atmospheric gradient (deep zenith -> mid -> fiery horizon)
        float lowBand=1.-exp(-h*4.8);
        float highBand=1.-exp(-h*1.85);
        vec3 sky=mix(skyHoriz,skyMid,smoothstep(0.,0.36,lowBand));
        sky=mix(sky,skyTop,smoothstep(0.18,0.92,highBand));

        // Concentrated directional sunset/twilight horizon band toward the setting sun
        vec2 dH=normalize(d.xz+vec2(1e-5));
        vec2 sH=normalize(sun.xz+vec2(1e-5));
        float towardSun=max(0.,dot(dH,sH));
        float horizGlow=exp(-h*8.5)*pow(towardSun,2.2);
        float crimsonBand=exp(-h*14.0)*pow(towardSun,1.4);
        sky+=sunGlow*horizGlow*(0.42*sunsetMix+0.34*twilightMix);
        sky+=vec3(1.35,0.22,0.06)*crimsonBand*(0.52*sunsetMix+0.26*twilightMix);
        // Subtle purple anti-twilight belt on the opposite horizon
        float oppositeGlow=exp(-h*6.5)*pow(max(0.,-dot(dH,sH)),1.8);
        sky+=vec3(0.28,0.09,0.26)*oppositeGlow*(0.45*sunsetMix+0.32*twilightMix);

        // Sun halo & fiery HDR sun disc (blooms softly at sunset)
        float sunVis=smoothstep(-0.045,0.025,sun.y)*smoothstep(-0.02,0.008,d.y);
        float halo=(0.24*pow(mu,12.)+0.42*pow(mu,90.)+1.35*pow(mu,520.))*mix(1.,1.95,sunsetMix);
        float disc=smoothstep(.99962,.99993,muRaw)*mix(3.2,5.6,sunsetMix);
        sky+=sunGlow*(halo+disc)*sunVis*(1.-nightMix*.92);

        // Night moon & soft lunar halo
        float moonDot=max(0.,dot(d,moon));
        float moonVis=starMix*smoothstep(0.0,0.04,d.y);
        float moonHalo=0.09*pow(moonDot,18.)+0.28*pow(moonDot,180.);
        float moonDisc=smoothstep(0.99972,0.99990,moonDot)*2.4;
        sky+=vec3(0.76,0.85,1.05)*(moonHalo+moonDisc)*moonVis;

        // Stars behind clouds
        sky+=stars(d);

        // Volumetric drifting cloud deck
        float horizon=smoothstep(.014,.16,h);
        vec3 drift=vec3(uTime*.011,0.,-uTime*.007);
        vec3 p=d*(6.6/(.77+.65*h))+vec3(17.4,5.8,2.7)+drift;
        p.y*=1.55;
        vec3 wind=vec3(.51,.36,-.41)*(volume(p*1.62+7.8)-.5);
        p+=wind;
        vec3 q=octave(p),r=octave(q),s=octave(r),t=octave(s);
        float base=volume(p),mid=volume(q);
        float detail=.125*volume(r)+.073*volume(s)+.042*volume(t)+.025*volume(octave(t));
        float density=.47*base+.265*mid+detail;
        // Slightly fewer clouds at deep night so stars & fireworks shine clearly
        float thresh=mix(0.526,0.575,nightMix);
        float alpha=smoothstep(thresh,thresh+.118,density)*horizon;

        vec3 cloudSunDir=normalize(vec3(sun.x,max(sun.y,0.06),sun.z));
        float shade=.63*volume(p+cloudSunDir*.28)+.37*volume(q+octave(cloudSunDir*.28)-octave(vec3(0.)));
        float lit=clamp(.54+2.5*(density-shade)+.22*mu,.0,1.);
        vec3 cloud=mix(cloudShade,cloudLit,lit);
        // Fiery golden-orange rim-lighting along cloud edges at sunset/twilight
        float silverEdge=pow(mu,6.)*smoothstep(thresh+.14,thresh,density)*(sunsetMix*1.35+twilightMix*.55);
        cloud+=sunGlow*silverEdge*0.75;
        // Subtle firework light bounce on night cloud undersides
        vec3 fwCloud=vec3(0.);
        for(int i=0;i<4;i++){
          vec3 fc=uFlashCol[i];
          if(fc.x+fc.y+fc.z>0.001){
            vec3 fd=normalize(uFlashPos[i]);
            float align=pow(max(0.,dot(d,fd)),4.5);
            fwCloud+=fc*align*0.32;
          }
        }
        cloud+=fwCloud*(0.35+0.65*(1.-lit));
        cloud=mix(sky,cloud,.56+.42*highBand);

        vec3 col=mix(sky,cloud,alpha);
        // Below horizon smoothly darken into horizon/water fog color for planar reflections
        if(d.y<0.){
          col=mix(skyHoriz,skyHoriz*.25,smoothstep(0.,-0.18,d.y));
        }

        if(uOutputLinear>0.5){
          gl_FragColor=vec4(col,1.);
        }else{
          // Smooth filmic tone mapping + sRGB for crisp native hardware-MSAA mobile rendering
          vec3 x=max(col,vec3(0.))*1.12;
          vec3 mapped=(x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14);
          gl_FragColor=vec4(clamp(mapped,0.,1.),1.);
          #include <colorspace_fragment>
        }
      }`
  });

  const mesh = new T.Mesh(new T.SphereGeometry(900, 32, 16), material);
  mesh.name = '昼夕夜の空と雲';
  mesh.frustumCulled = false;
  mesh.renderOrder = 900;
  scene.add(mesh);

  mesh.applyAtmosphere = (atm, time, flashes, outputLinear) => {
    uniforms.sun.value.copy(atm.sunDir);
    uniforms.moon.value.copy(atm.moonDir);
    uniforms.skyTop.value.copy(atm.skyTop);
    uniforms.skyMid.value.copy(atm.skyMid);
    uniforms.skyHoriz.value.copy(atm.skyHoriz);
    uniforms.sunGlow.value.copy(atm.sunGlow);
    uniforms.cloudLit.value.copy(atm.cloudLit);
    uniforms.cloudShade.value.copy(atm.cloudShade);
    uniforms.sunsetMix.value = atm.sunsetMix;
    uniforms.twilightMix.value = atm.twilightMix;
    uniforms.nightMix.value = atm.nightMix;
    uniforms.starMix.value = atm.starMix;
    uniforms.uTime.value = time;
    uniforms.uOutputLinear.value = outputLinear ? 1.0 : 0.0;
    if (flashes) {
      for (let i = 0; i < 4; i++) {
        const f = flashes[i];
        if (f && f.intensity > 0.001) {
          uniforms.uFlashPos.value[i].copy(f.pos);
          uniforms.uFlashCol.value[i].copy(f.color).multiplyScalar(f.intensity);
        } else {
          uniforms.uFlashCol.value[i].set(0, 0, 0);
        }
      }
    }
  };

  return mesh;
}
