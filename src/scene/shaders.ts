// Ported from the White Orchard prototype (docs/3d-map-research.md).
// Dense city meshes have more vertices than visible fragments. Project their shadows per pixel.
const SHADOW_POSITION = `vec3 shadowPosition(vec3 point){
 float lift=point.z-shadowDepth.x;
 return vec3((point.xy-shadowFrame.xy+point.z*vec2(.93,.58))*shadowFrame.z+.5,.5-lift*shadowDepth.y);
}`;

export const VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 pos;
layout(location=1) in vec3 col;
layout(location=2) in vec4 instance;
layout(location=3) in float seed;
layout(location=4) in vec4 card;
layout(location=5) in mat3 basis;
layout(location=8) in vec3 offset;
layout(location=9) in float cut;
uniform vec4 shadowFrame;
uniform vec2 shadowDepth;
uniform vec2 treeSize;
uniform float orbitRadius;
uniform vec3 eye,R,U,F;
uniform vec2 lens;
uniform vec4 world;
uniform sampler2D colour;
out vec3 p;
${SHADOW_POSITION}
#ifdef STRUCTURE
flat out float material;
out vec2 stUV;
#elif defined(FOREST)
out vec3 st;
out vec3 shade;
flat out vec3 albedo;
out vec3 canopyNormal;
flat out float coverage;
#else
flat out float material;
out vec3 st;
out vec3 shade;
uniform highp int mode;
uniform bool bake;
out vec3 albedo,canopyNormal;
flat out float coverage;
out float level;
#endif
void main(){
#ifdef STRUCTURE
 p=offset+basis*(pos*.01);
 stUV=col.xy*.0009765625;
 material=col.z;
 vec3 q=p-eye;
 float d=dot(q,F);
 // A fixed near plane loses metres of depth precision between the shore and sea at region scale.
 float nearPlane=max(.5,orbitRadius*.004);
 gl_Position=vec4(dot(q,R)*lens.x,dot(q,U)*lens.y,d*1.000025-2.*nearPlane,d);
#elif defined(FOREST)
 if(orbitRadius<49.){
   vec3 centre=instance.xyz+vec3(0.,0.,.6*instance.w)-eye;
   float along=dot(centre,F);
   vec3 perp=centre-along*F;
   float r=1.45+.39*instance.w;
   if(along>0.&&along<orbitRadius-1.&&dot(perp,perp)<r*r){gl_Position=vec4(2.,2.,2.,1.);return;}
 }
 // Give each crown its own width and tint while keeping the same root and turn at every distance.
 float turn=fract(13.371*seed);
 float width=.82+.35*fract(seed*43.51);
 float tone=fract(seed*29.17);
 albedo=mix(vec3(.845,.93,.968),vec3(1.235,1.10,.835),tone);
 if(tone>.955)albedo*=vec3(1.36,.96,.53);
 coverage=cut;
 st=col;
 float a=turn*6.2831853;
 float sa=sin(a),ca=cos(a);
 p=pos;
 p.xy=mat2(ca,sa,-sa,ca)*p.xy;
 canopyNormal=normalize(vec3(p.xy,(p.z-treeSize.x*.45)*.6+.2));
 p+=(-card.x*U-card.y*R+card.z*F)*1.22;
 p.xy*=1.18*width;
 p*=instance.w/treeSize.x;
 p+=instance.xyz;
 vec3 q=p-eye;
 float d=dot(q,F);
 shade=shadowPosition(p);
 // A fixed near plane loses metres of depth precision between the shore and sea at region scale.
 float nearPlane=max(.5,orbitRadius*.004);
 gl_Position=vec4(dot(q,R)*lens.x,dot(q,U)*lens.y,d*1.000025-2.*nearPlane,d);
#else
 if(mode==7){
   vec2 corner=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
   gl_Position=vec4(corner*2.-1.,0.,1.);
   return;
 }
 coverage=1.;
 p=pos;
 canopyNormal=mode==0?card.xyz:vec3(0.);
 level=mode==0||mode==3?seed:0.;
 material=0.;
 albedo=vec3(0.);
 st=col;
 if(mode==0)st.z=card.w;
 if(mode==6){
   vec2 corner=vec2(gl_VertexID%2,gl_VertexID/2);
   float id=floor(seed), r=fract(seed);
   if(bake){
     coverage=1.-smoothstep(28.,63.,length(instance.xy-eye.xy));
   }else{
     bool fine=instance.w<0.;
     float reach=length(instance.xy-(eye+F*orbitRadius).xy);
     float d=length(instance.xyz-eye);
     coverage=fine?(1.-smoothstep(22.,36.,reach))*(1.-smoothstep(44.,78.,orbitRadius))*(1.-smoothstep(38.,73.,d))
                  :(1.-smoothstep(50.,84.,reach))*(1.-smoothstep(99.,165.,orbitRadius))*(1.-smoothstep(71.,153.,d));
   }
   if(coverage<.01){gl_Position=vec4(2.,2.,2.,1.);return;}
   float h=abs(instance.w);
   float w=h*(id<5.?1.48:id<7.?1.28:.92)*(.79+.42*fract(r*29.11));
   float side=corner.x-.5;
   float angle=(fract(r*13.7)-.5)*2.35;
   float sa=sin(angle),ca=cos(angle);
   vec3 axis=vec3(ca*R.xy+sa*vec2(-R.y,R.x),0.);
   p=instance.xyz+axis*side*w+vec3(0.,0.,h*(corner.y-.13))+vec3(U.xy,0.)*(corner.y-.25)*h*.76;
   // Only the dense lower part of a clump casts a shadow at this resolution.
   if(bake)p.z-=h*.30;
   vec2 uv=vec2(r>.5?corner.x:1.-corner.x,1.-corner.y);
   st=vec3((vec2(mod(id,4.),floor(id*.25))+mix(vec2(.035),vec2(.965),uv))*.25,corner.y);
   if(!bake){
     vec2 uvLand=vec2(p.x-world.x,world.y+world.z-p.y)/world.z;
     vec3 ground=textureLod(colour,uvLand,0.).rgb;
     albedo=mix(vec3(.92,1.,.9),vec3(1.31,1.17,1.03),r);
     vec3 tint=ground*vec3(2.9,2.15,3.8);
     if(id>=6.&&id<10.)tint=vec3(min(tint.r,1.12*tint.g),tint.g,min(tint.b,.94*tint.g));
     albedo*=mix(vec3(1.),tint,.53);
   }
 }else if(mode==1||mode==9||mode==10){
   p=offset+basis*(pos*.01);
   st=vec3(col.xy*.0009765625,0.);
   material=col.z;
 }else if(mode==2||mode==4||mode==5){
   bool capture=mode==5;
   // Give each crown its own width and tint while keeping the same root and turn at every distance.
   float turn=capture?(float(gl_InstanceID)+.5)/8.:fract(13.371*seed);
   float width=capture?1.:.82+.35*fract(seed*43.51);
   float tone=fract(seed*29.17);
   albedo=mix(vec3(.845,.93,.968),vec3(1.235,1.10,.835),tone);
   if(tone>.955)albedo*=vec3(1.36,.96,.53);
   coverage=cut;
   if(mode==4){
     vec2 corner=vec2(gl_VertexID%2,gl_VertexID/2);
     vec2 local=(corner-.5)*treeSize.y;
     p=instance.xyz+instance.w*(vec3(0.,0.,.5)+R*(local.x*width)+U*local.y);
     st=vec3((corner.x+floor(8.*turn))/8.,corner.y,1.);
   }else{
     if(!bake&&!capture&&orbitRadius<49.){
       vec3 centre=instance.xyz+vec3(0.,0.,.6*instance.w)-eye;
       float along=dot(centre,F);
       vec3 perp=centre-along*F;
       float r=1.45+.39*instance.w;
       if(along>0.&&along<orbitRadius-1.&&dot(perp,perp)<r*r){gl_Position=vec4(2.,2.,2.,1.);return;}
     }
     float a=turn*6.2831853;
     float sa=sin(a),ca=cos(a);
     p.xy=mat2(ca,sa,-sa,ca)*p.xy;
     canopyNormal=normalize(vec3(p.xy,(p.z-treeSize.x*.45)*.6+.2));
     p+=(-card.x*U-card.y*R+card.z*F)*1.22;
     p.xy*=1.18*width;
     if(capture){
       p=p/treeSize.x-vec3(0.,0.,.5);
       vec3 projected=vec3(dot(p,R),dot(p,U),dot(p,F))*2./treeSize.y;
       projected.x=projected.x/8.+2.*turn-1.;
       gl_Position=vec4(projected,1.);
       return;
     }
     p*=instance.w/treeSize.x;
     p+=instance.xyz;
   }
 }
 shade=shadowPosition(p);
 if(bake){gl_Position=vec4(shade*2.-1.,1.);return;}
 vec3 q=p-eye;
 float d=dot(q,F);
 // A fixed near plane loses metres of depth precision between the shore and sea at region scale.
 float nearPlane=max(.5,orbitRadius*.004);
 gl_Position=vec4(dot(q,R)*lens.x,dot(q,U)*lens.y,d*1.000025-2.*nearPlane,d);
#endif
}`;
const NOISE = `float hash(vec2 p){vec3 p3=fract(p.xyx*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}`;
// Roll off only the highlights in extended sRGB. A common gain preserves the hue of bright lamps.
const HIGHLIGHTS = `uniform bool hdr;
vec3 highlight(vec3 c,float light){
 if(!hdr)return c;
 float peak=max(c.r,max(c.g,c.b));
 if(peak<=.56)return c;
 float boost=1.+light*smoothstep(.56,.98,peak);
 float hot=peak*boost-.96;
 if(hot<=0.)return c*boost;
 return c*(boost-hot*hot/((.58+hot)*peak));
}`;
const SKYLINE = `uniform vec3 climate;
const vec3 SUN_GLOW=vec3(-.83191712,-.51883003,.19679760);
vec3 skyline(float z){
 vec3 haze=mix(vec3(.91,.88,.785),vec3(.78,.84,.875),climate.y);
 return mix(haze,vec3(.46,.635,.71),smoothstep(.0,.28,-z));
}
vec3 backdropColour(vec3 sky,float amount){
 return mix(vec3(.095,.116,.11),sky,smoothstep(.0,.68,amount));
}
vec4 vapour(vec2 q){
 return textureLod(variation,q/256.,0.)-.5;
}
const mat2 windTurn=mat2(.8,.6,-.6,.8);
float cover(vec2 q){
 vec4 breeze=vapour(q*.44);
 return .5+.61*vapour(q+breeze.xy*.83).r+.31*breeze.z+.19*climate.y;
}
float cloudMass(vec2 q){
 vec4 a=vapour(windTurn*q*2.57);
 vec4 b=vapour(q*6.15+.46*a.xy);
 return cover(q)+.31*a.y+.18*b.z+.094*vapour(windTurn*q*14.3+b.zw*.58).g;
}
float cloudMassAbove(vec2 q,float cut){
 float m=cover(q);
 // Remaining octaves are bounded by (.31+.18+.094)*.5 = .292.
 if(m<=cut-.293)return cut;
 vec4 a=vapour(windTurn*q*2.57);
 m+=.31*a.y;
 if(m<=cut-.138)return cut;
 vec4 b=vapour(q*6.15+.46*a.xy);
 m+=.18*b.z;
 if(m<=cut-.048)return cut;
 return m+.094*vapour(windTurn*q*14.3+b.zw*.58).g;
}
// Blend slices of the same noise field so variation never stretches down a vertical face.
vec4 strata(vec3 q){
 vec2 stepUV=vec2(83.,47.);
 vec2 uv=q.xy+floor(q.z)*stepUV;
 return mix(textureLod(variation,uv/256.,0.),textureLod(variation,(uv+stepUV)/256.,0.),smoothstep(0.,1.,fract(q.z)))-.5;
}
vec3 skyColour(vec3 ray){
 if(ray.z<=0.)return skyline(ray.z);
 float rise=ray.z;
 float glow=max(0.,dot(ray,SUN_GLOW));
 float g2=glow*glow,g4=g2*g2;
 vec3 horizonHaze=mix(vec3(.91,.88,.785),vec3(.78,.84,.875),climate.y);
 vec3 blue=mix(vec3(.235,.505,.738),vec3(.47,.605,.70),climate.y);
 blue=mix(blue,vec3(.91,.82,.69),.64*(g4*g2*glow));
 vec3 sky=mix(horizonHaze,blue,1.-exp(-13.*rise));
 // A high veil behind the darker bank catches the sun at the horizon.
 vec2 q=ray.xy/(rise+.20)*2.47+eye.xy*.00073;
 float v0=vapour(q*vec2(1.7,5.1)).w;
 if(v0>-.106){
   float veil=smoothstep(.06,.43,v0+.33*vapour(q*9.).z);
   sky+=vec3(.095,.087,.062)*veil;
 }
 // Distant cumulus builds vertically near the horizon, below the sheet overhead.
 float puffShift=.15*climate.y-.04-smoothstep(.018,.153,rise)*.54;
 float puffCut=-.104-puffShift;
 if(puffCut<.543){
   vec3 bank=vec3(ray.xy*9.+eye.xy*.00071,rise*13.+4.43);
   vec4 cell=strata(bank);
   float p1=.55*cell.r;
   if(p1>puffCut-.268){
     vec4 fold=strata(bank*2.43+cell.xyz*.7);
     float p2=p1+.29*fold.g;
     if(p2>puffCut-.123){
       vec4 billow=strata(bank*6.4+fold.xyz);
       float p3=p2+.16*billow.z;
       if(p3>puffCut-.043){
         float density=p3+.084*strata(bank*17.+billow.xyz).y+puffShift;
         if(density>-.104){
           vec3 rim=mix(vec3(1.,.983,.949),vec3(.615,.672,.757),smoothstep(-.07,.29,density-.15*fold.r));
           sky=mix(sky,rim,.78*smoothstep(-.104,.033,density));
         }
       }
     }
   }
 }
 float cloud=0.;
 vec3 colour=sky;
 float cloudRise=smoothstep(.03,.115,rise);
 if(cloudRise>0.){
   float mass=cloudMassAbove(q,.565);
   if(mass>.565){
     float light=cloudMass(q-vec2(.091,.057));
     float edge=clamp(.56+1.7*(mass-light)-.7*(mass-.72),.0,1.);
     cloud=smoothstep(.565,.745,mass)*cloudRise;
     vec3 shade=mix(vec3(.53,.59,.67),vec3(1.,.975,.91),edge);
     shade+=vec3(.17,.124,.071)*smoothstep(.73,.97,glow);
     colour=mix(sky,shade,.96*cloud);
   }
 }
 float air=smoothstep(.0,.057,rise);
 return mix(horizonHaze,highlight(colour,(g4*g4)*(.21+.41*cloud)),air);
}`;

export const SKY_VERTEX = `#version 300 es
uniform vec3 R,U,F;
uniform vec2 lens;
out vec3 direction;
void main(){
 vec2 ndc=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
 direction=F+R*(ndc.x/lens.x)+U*(ndc.y/lens.y);
 gl_Position=vec4(ndc,1.,1.);
}`;
export const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec3 direction;
uniform sampler2D variation;
uniform vec3 eye;
uniform float horizon;
out vec4 frag;
${HIGHLIGHTS}
${SKYLINE}
void main(){
 frag=vec4(backdropColour(skyColour(normalize(direction)),horizon),1.);
}`;

export const ROOM_VERTEX = `#version 300 es
precision highp float;
layout(location=0) in vec3 pos;
layout(location=3) in float kind;
layout(location=4) in vec4 limits;
uniform vec3 eye,R,U,F;
uniform vec2 lens;
uniform int mode;
out vec3 p;
out vec2 shape;
out vec3 ink;
flat out float material;
void main(){
 bool model=mode==1||mode==4;
 ink=limits.xyz;
 if(model)ink.y=kind==4.?0.:limits.w;
 if(model&&kind==4.)ink.x=limits.w;
 p=pos;
 shape=model?limits.xy*vec2(7.9375,12.7):vec2(kind,limits.w);
 material=model?kind:0.;
 vec3 q=pos-eye;
 float d=dot(q,F);
 gl_Position=vec4(dot(q,R)*lens.x,dot(q,U)*lens.y,d*1.000025-.35,d);
}`;

const PATCHES = `// Neighbouring triangles share patch offsets and blend to zero at the opposite edge.
struct Patches{vec3 weight; vec4 a; vec4 b; vec4 c;};
vec4 site(vec2 cell){
 vec4 h=texelFetch(variation,ivec2(cell)&255,0);
 return vec4(h.xy,sign(h.zw-.5));
}
Patches patches(vec2 q){
 vec2 skew=vec2(q.x-.57735*q.y,1.1547*q.y)*1.65;
 vec2 cell=floor(skew), f=fract(skew);
 float side=f.x+f.y>1.?-1.:1.;
 if(side<0.){cell+=1.;f=1.-f;}
 vec3 w=vec3(1.-f.x-f.y,f);
 w*=w;
 return Patches(w/dot(w,vec3(1.)),site(cell),site(cell+vec2(side,0.)),site(cell+vec2(0.,side)));
}
// Use the continuous coordinates for mip selection so random offsets never form blurry seams.
vec3 terrainSample(Patches s,vec2 q,float layer,vec2 dx,vec2 dy){
 return s.weight.x*textureGrad(surfaces,vec3(q*s.a.zw+s.a.xy,layer),dx*s.a.zw,dy*s.a.zw).rgb
       +s.weight.y*textureGrad(surfaces,vec3(q*s.b.zw+s.b.xy,layer),dx*s.b.zw,dy*s.b.zw).rgb
       +s.weight.z*textureGrad(surfaces,vec3(q*s.c.zw+s.c.xy,layer),dx*s.c.zw,dy*s.c.zw).rgb;
}
vec3 groundSample(Patches s,vec2 q,float layer){
 return terrainSample(s,q,layer,dFdx(q)*.74,dFdy(q)*.74);
}
vec3 surfaceAt(vec2 q,float layer){
 return groundSample(patches(q),q,layer);
}
`;

export const ROOM_FRAGMENT = `#version 300 es
precision highp float;
in vec3 p;
in vec2 shape;
in vec3 ink;
flat in float material;
uniform highp sampler2DArray surfaces;
uniform sampler2D variation;
${PATCHES}
uniform highp int mode;
uniform float reveal;
out vec4 frag;
${HIGHLIGHTS}
${NOISE}
void main(){
 gl_FragDepth=gl_FragCoord.z;
 if(mode==3&&shape.y>.5){
   if(gl_FrontFacing)discard;
   vec3 N=normalize(cross(dFdx(p),dFdy(p)));
   float chips=noise(p.xy*.8+vec2(.1,p.z*.42));
   float s=clamp(shape.x+.11*(chips-.5),0.,1.);
   vec2 uv=vec2(abs(N.x)>abs(N.y)?p.y:p.x,p.z+chips*.32);
   vec3 strata=surfaceAt(uv*.135,4.);
   float light=.49+.36*s+.11*dot(N,vec3(-.6,.39,0.));
   vec3 cut=strata*mix(vec3(.70,.73,.78),vec3(.94,.81,.63),s)*light;
   frag=vec4(cut,reveal*(.75+.15*chips)*(1.-smoothstep(.49,1.,s)));
   return;
 }
 if(mode!=1&&mode!=4){
   if(shape.x>0.)discard;
   vec3 oak=surfaceAt(p.xy*.24,7.)*vec3(.93,.75,.54);
   frag=vec4(mode==0?ink:oak,reveal*(1.-smoothstep(-.48,0.,shape.x)));
   return;
 }
 vec3 N=normalize(cross(dFdx(p),dFdy(p)));
 vec3 W=abs(N);
 float grain=noise(p.xy*.84);
 float edge=shape.x+.38*(grain-.5);
 if(material==4.&&abs(ink.x)>.46+.09*grain)discard;
 bool bedFace=material==1.||material==4.;
 if(edge>(mode==4&&bedFace?.45:2.2)||shape.y>3.65||shape.y< -10.)discard;
 // Prioritise walkable faces only where they project behind a wall, including on a turn.
 bool ground=N.z>(bedFace?.50:.72)&&shape.x<.2;
 if(mode==4)ground=bedFace?edge<-.78&&N.z>.25:material>0.&&ground;
 ground=ground||ink.y>.5;
 gl_FragDepth=.5*gl_FragCoord.z+(ground?0.:.5);
 vec2 wall=vec2(W.x>W.y?p.y:p.x,p.z);
 vec3 stone=mix(surfaceAt(p.xz*.16,4.),surfaceAt(p.yz*.16,4.),smoothstep(-.28,.28,W.x-W.y));
 vec3 dirt=surfaceAt(p.xy*.17,2.);
 vec3 bed=surfaceAt(p.xy*.134,8.);
 vec3 path=mix(dirt,bed,.43)*vec3(1.23,1.16,1.1);
 vec3 base=mix(stone*vec3(.89,.97,1.06),path,smoothstep(.39,.84,W.z));
 if(material==2.)base=surfaceAt(mix(wall,p.xy,W.z)*.24,7.)*vec3(1.12,.83,.58);
 if(material==3.)base=mix(stone,bed,W.z)*vec3(1.05,1.06,1.02);
 float ao=(.72+.28*smoothstep(-.6,2.4,-edge))*(1.-.36*ink.z);
 float lamp=smoothstep(.27,.87,noise(p.xy*.076+11.)*.65+noise(p.xy*.19)*.35);
 float sun=max(0.,dot(N,normalize(vec3(-.6,.39,.85))));
 vec3 light=vec3(.53,.60,.67)*(.84+.56*sun)+vec3(1.1,.61,.24)*lamp*(.49+.91*sun);
 if(mode==4&&bedFace){
   float rim=smoothstep(-.95,.45,edge);
   base=mix(base,stone*.72,rim);
   light*=1.-.4*rim;
 }
 if(mode==4&&material==0.){
    float diffuse=.4+.6*sun;
    base=stone*vec3(.92,.94,.985);
    light=vec3(.50,.56,.63)*(.9+.38*diffuse)+vec3(.71,.44,.24)*lamp*(.52+.5*diffuse);
 }
 vec3 c=base*light*(.97+.17*grain)*ao;
 frag=vec4(highlight(c,lamp*.32),reveal);
}`;

export const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 p;
#ifdef STRUCTURE
in vec2 stUV;
#define st vec3(stUV,0.)
flat in float material;
const highp int mode=1;
const bool bake=false;
const bool multisampled=MULTISAMPLED;
const vec3 albedo=vec3(0.),canopyNormal=vec3(0.);
const float coverage=1.,level=0.;
#else
in vec3 shade,st;
#ifdef FOREST
flat in vec3 albedo;
in vec3 canopyNormal;
const float material=0.,level=0.;
const highp int mode=2;
const bool bake=false;
#else
flat in float material;
uniform highp int mode;
uniform bool bake;
in vec3 albedo,canopyNormal;
in float level;
#endif
uniform bool multisampled;
flat in float coverage;
#endif
uniform vec4 world;
uniform vec4 shadowFrame;
uniform vec2 shadowDepth;
uniform vec3 roofTint;
uniform vec2 roofUnderlay;
uniform sampler2D leafTex;
uniform highp sampler2DArray roofs,facades,props;
uniform sampler2D road,land,colour,river,atmosphere,variation,waves;
uniform bool localAir,alpine;
uniform highp sampler2DArray surfaces;
uniform sampler2DShadow shadowMap;
uniform vec3 eye;
uniform float fogStart,horizon;
uniform float waterTime;
uniform bool waterOnly;
uniform highp sampler2D backdrop,waterMask;
uniform vec4 passage;
uniform vec2 opening;
// Follow the sightline from the eye to the floor. Resolve the ground once, so overlapping
// walls and foliage fade together without sorting the individual surfaces.
vec3 uncover(vec3 colour){
 if(opening.y<=0.||p.z<opening.x-2.)return colour;
 float t=clamp((eye.z-p.z)/max(.1,eye.z-opening.x),0.,1.);
 vec2 away=abs(p.xy-mix(eye.xy,passage.xy,t))-t*passage.zw;
 float margin=clamp(min(passage.z,passage.w)*.62,6.,23.);
 float gap=length(max(away,vec2(0.)));
 float cut=1.-smoothstep(.22*margin,margin,gap);
 cut*=smoothstep(-2.,.1,p.z-opening.x);
 if(cut<=0.)return colour;
 vec3 ground=texelFetch(backdrop,ivec2(gl_FragCoord.xy),0).rgb;
 return mix(colour,ground,.94*cut*opening.y);
}
out vec4 frag;
${HIGHLIGHTS}
${NOISE}
vec4 wavesAt(vec2 q){
 return texture(waves,q/128.)-.5;
}
vec4 bands(vec2 metres){
 return texture(variation,metres/256.)-.5;
}
${SHADOW_POSITION}
${PATCHES}
float visibility(float bias){
#ifdef STRUCTURE
 vec3 shade=shadowPosition(p);
#endif
 vec3 uv=shade-vec3(0.,0.,(.012+shadowFrame.w*bias)*shadowDepth.y);
 if(any(lessThan(uv.xy,vec2(0.)))||any(greaterThan(uv.xy,vec2(1.))))return 1.;
 vec2 d=vec2(.69)/vec2(textureSize(shadowMap,0));
 float lit=(texture(shadowMap,uv+vec3(d,0.))+texture(shadowMap,uv-vec3(d,0.))+
 texture(shadowMap,uv+vec3(-d.x,d.y,0.))+texture(shadowMap,uv+vec3(d.x,-d.y,0.)))*.25;
 vec2 edge=abs(uv.xy-.5);
 return mix(lit,1.,smoothstep(.42,.5,max(edge.x,edge.y)));
}
// Deepen midtones and shade by luminance, which keeps hue, shaded texture and bright snow.
vec3 clarity(vec3 c){
 float l=dot(c,vec3(.27,.61,.12));
 return max(vec3(0.),mix(vec3(l),c,1.07))*mix(.81,1.03,smoothstep(.03,.52,l));
}
${SKYLINE}

// Intersect the sightline with the cloud base. High ridges emerge through the lower bank.
vec3 cloudLight(vec3 c){
 float base=climate.x;
 float under=smoothstep(0.,.34*base,base-p.z);
 if(under<=0.)return c;
 vec2 q=(p.xy-vec2(.93,.58)*(base-p.z))*.0036;
 float shade=smoothstep(.52,.92,cover(q))*under;
 c*=1.-vec3(.155,.125,.075)*shade;
 float above=smoothstep(0.,base*.68,eye.z-base);
 if(above<=0.)return c;
 vec3 sight=eye-p;
 vec2 at=p.xy+sight.xy*((base-p.z)/sight.z);
 vec2 bank=at*.0036;
 float density=cloudMass(bank)+.063*vapour(bank*37.).z;
 float wisp=smoothstep(.665,.961,density)*above*under;
 float edge=clamp(.63+1.8*(density-cover(bank-vec2(.13,.08))),.0,1.);
 vec3 colour=mix(vec3(.65,.73,.83),vec3(1.,.986,.944),edge);
 return mix(c,colour,climate.z*wisp);
}
vec3 haze(vec3 c,float dist){
 c=cloudLight(c);
 // At a low camera angle, separate the ranges with cool air and mist below the summits.
 if(alpine&&horizon>.3){
   float range=length(p.xy-eye.xy);
   float lowView=smoothstep(.3,.95,horizon);
   float depth=lowView*smoothstep(70.,890.,range);
   float valley=1.-smoothstep(.14,.64,p.z/climate.x);
   vec3 air=mix(vec3(.54,.72,.83),vec3(.70,.82,.88),valley);
   float mist=valley*smoothstep(.06,.23,p.z/climate.x);
   float high=smoothstep(.12,.38,p.z/climate.x);
   if(mode==1){
     // Match distant, neutral outcrops to the slate without bleaching painted structures.
     float chroma=max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b));
     float stone=high*lowView*smoothstep(60.,270.,range)*(1.-smoothstep(.09,.21,chroma));
     c=mix(c,vec3(dot(c,vec3(.28,.58,.14)))*vec3(.83,.95,1.05),stone*.86);
   }
   c=mix(c,air,depth*(.29+.23*mist+.15*high)*mix(.25,1.,smoothstep(0.,34.,p.z)));
 }
 float air=smoothstep(fogStart,fogStart*3.6,dist);
 vec2 edge=abs((p.xy-world.xy)/world.z-.5);
 vec2 border=smoothstep(vec2(mode==3?.38:.45),vec2(.5),edge);
 float limit=(1.-(1.-border.x)*(1.-border.y))*smoothstep(.62,.92,dist/fogStart);
 float farAir=smoothstep(1.08,5.6,dist/fogStart);
 float fade=mix(.25*air,farAir,smoothstep(.49,1.,horizon));
 if(fade+limit<=0.)return c;
 vec3 ray=(p-eye)/max(dist,.01);
 vec3 sky=skyColour(ray);
 // Meet the background even during the transition from overhead to a low viewing angle.
 return mix(mix(c,sky,fade),backdropColour(sky,horizon),limit);
}
// Project local weather onto the landscape. Raised crowns and towers emerge above the mist.
vec3 weather(vec3 c,vec4 area,float dist){
 float low=area.r*(1.-smoothstep(2.,23.,p.z));
 float damp=area.b*(1.-smoothstep(.4,10.,p.z));
 float cloud=area.a;
 float warm=area.g*(1.-low);
 c*=mix(vec3(1.),vec3(.85,.89,.88),low);
 if(mode==2||mode==4)c*=mix(vec3(1.),vec3(1.,.87,.72),area.b);
 c=mix(c,vec3(dot(c,vec3(.27,.61,.12))),.24*low+.1*damp);
 float veil=.32+.68*smoothstep(8.,150.,dist);
 if(low+cloud>.005){
   vec2 airAt=p.xy+vec2(.74,-.38)*p.z;
   float drift=.5+.65*vapour(airAt*vec2(.035,.074)).w+.35*vapour(airAt*.013).y;
   float mist=low*(.105+.31*drift)+cloud*(.075+.30*drift);
   vec3 air=mix(vec3(.64,.70,.64),vec3(.71,.785,.83),cloud/(cloud+low));
   // Sample the sun inside the bank. Trees and masonry interrupt the light through the mist.
   vec3 towards=(eye-p)/max(.01,dist);
   vec3 beam=shadowPosition(p+towards*min(.4*dist,4.8+4.*drift));
   float fade=1.-smoothstep(.40,.48,max(abs(beam.x-.5),abs(beam.y-.5)));
   if(fade>0.){
     float lit=textureLod(shadowMap,beam,0.);
     float glare=max(0.,dot(towards,vec3(.627,.391,-.674)));
     vec3 scattered=air*mix(vec3(.76,.82,.89),vec3(1.05,1.03,.98),lit);
     air=mix(air,scattered+vec3(.35,.236,.088)*lit*glare*glare,fade);
   }
   c=mix(c,air,veil*min(.49,mist));
 }
 c=mix(c,vec3(.97,.81,.57),.082*warm*smoothstep(35.,240.,dist));
 return c;
}
void main(){
 if(mode==7){frag=texelFetch(backdrop,ivec2(gl_FragCoord.xy),0);return;}
 if(mode==8){frag=vec4(1.,0.,0.,1.);return;}
 if(mode==10){frag=vec4(0.,1.,0.,1.);return;}
 bool pool=mode==9;
 float wet=1.;
 if((mode==3||pool)&&waterOnly){
   vec2 mask=texelFetch(waterMask,ivec2(gl_FragCoord.xy),0).rg;
   wet=pool?mask.g:mask.r;
   if(wet==0.)discard;
 }
 if(mode==6){
   vec4 sprig=texture(surfaces,vec3(st.xy,9.),-.65);
   float alpha=smoothstep(.085,.72,sprig.a)*coverage;
   if(alpha<(bake?.61:multisampled?.06:.44))discard;
   if(bake){frag=vec4(1.);return;}
   float light=visibility(.60);
   vec3 c=sprig.rgb*albedo*(.66+.57*st.z)*mix(vec3(.47,.51,.58),vec3(1.),light);
   c=clarity(c);
   if(localAir)c=weather(c,texture(atmosphere,vec2(p.x-world.x,world.y+world.z-p.y)/world.z),length(eye-p));
   frag=vec4(uncover(cloudLight(c)),multisampled?alpha:1.);
   return;
 }
 vec4 foliage=vec4(1.);
 if(mode==2||mode==4||mode==5){
   if(st.z>.5){
     foliage=texture(leafTex,st.xy,mode==5?.75:0.);
     if(foliage.a<(mode==4?.32:.175))discard;
     if(mode==2&&!bake&&length(eye-p)<2.)discard;
   }
   if(mode==5){
     vec3 base=st.z<.5?texture(surfaces,vec3(st.xy,7.)).rgb*vec3(1.13,1.,.84):foliage.rgb*1.15;
     float light=.27+.73*max(0.,dot(normalize(canopyNormal+vec3(0.,0.,.7)),normalize(vec3(-.93,-.58,1.))));
     frag=vec4(base*(vec3(.60,.68,.78)+vec3(.56,.49,.35)*light),1.);
     return;
   }
   // Adjacent levels keep complementary pixels without sorting translucent leaves.
   if(!bake&&coverage<1.){
     float pixel=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))));
     if(coverage>=0.?pixel>=coverage:pixel< -coverage)discard;
   }
 }
 vec4 face=vec4(1.);
 float opacity=1.;
 if(mode==1){
 float id=mod(material,16384.);
 float sheet=floor(id/4096.);
 vec3 at=vec3(st.xy,mod(id,4096.));
 face=sheet<.5?texture(roofs,at,-.5):sheet>1.5?texture(props,at):texture(facades,at);
 if(material>16383.5){
   if(multisampled&&!bake)opacity=smoothstep(.11,.75,face.a);
   else if(face.a<.43)discard;
 }
 if(sheet<.5&&face.a<.5&&roofUnderlay.y>0.)face=texture(roofs,vec3(at.x,roofUnderlay.x+fract(at.y)*roofUnderlay.y,at.z));
 }
 if(bake){frag=vec4(1.);return;}
 vec3 n=normalize(cross(dFdx(p),dFdy(p)));
 if(mode==0)n=normalize(canopyNormal);
 float dist=length(eye-p);
 vec2 uv=vec2(p.x-world.x,world.y+world.z-p.y)/world.z;
 vec4 area=localAir?texture(atmosphere,uv):vec4(0.);
 float shore=mode==3?p.z:max(level,0.);
 float bog=area.b*(1.-smoothstep(.38,1.5,p.z-shore));
 if(mode==3||pool){
 float grid=float(textureSize(river,0).x);
 float depth=pool?.83:texture(river,(vec2(uv.x,1.-uv.y)*(grid-1.)+.5)/grid).r*15.-5.;
 vec2 s=pool?p.xy*2.1:p.xy;
 // Cross currents bend wave fronts. The projected pixel footprint filters each band independently.
 float t=waterTime*(1.-.67*bog);
 const mat2 windAxis=mat2(.84,.54,-.54,.84), crossAxis=mat2(.92,-.392,.392,.92);
 vec2 axis=windAxis*s;
 vec4 wind=bands(axis*vec2(.005,.011));
 vec4 current=bands(axis*.024+wind.xy);
 vec2 q=axis+wind.zw*20.+current.xy*6.8;
 vec4 swell=wavesAt(q*.61+vec2(.06,-.74)*t);
 vec2 crossWind=crossAxis*q+wind.xy*18.;
 vec4 chop=wavesAt(crossWind*2.7+swell.xy*2.5-vec2(.16,1.64)*t);
 vec4 small=wavesAt(q*10.3+chop.xy*2.5-vec2(.32,3.5)*t);
 vec4 fleck=wavesAt(crossWind*39.5+small.zw*2.15-vec2(-.63,8.6)*t);
 float d=.5+current.z;
 float footprint=length(fwidth(s));
 float near=1.-smoothstep(.17,1.25,footprint);
 float wide=smoothstep(.42,2.3,footprint);
 float gust=smoothstep(-.32,.33,wind.x+.55*current.w+.34*swell.z);
 vec2 along=transpose(windAxis)*((.48+.32*wide)*swell.xy+.86*small.xy);
 vec2 across=transpose(crossAxis*windAxis)*((.78+.23*wide)*chop.xy+fleck.xy);
 vec2 slope=(along+across)*(.77+.68*gust);
 float crest=.38*chop.z+.43*swell.z+.41*small.z+.46*fleck.z,cap=small.a+fleck.a;
 float wave=.5+.36*crest;
 float ripple=.5+.36*cap;
 vec3 N=normalize(vec3(-slope*.41,1.));
 vec3 V=normalize(eye-p);
 float grazing=1.-clamp(dot(N,V),0.,1.);
 float fresnel=grazing*grazing*grazing;
 float light=visibility(.32);
 vec3 reflected=reflect(-V,N);
 float sunFacing=clamp(dot(reflected,SUN_GLOW),0.,1.);
 float glint=pow(sunFacing,mix(285.,88.,wide))*(1.-.55*wide);
 float basin=smoothstep(.25,5.5,depth);
 vec3 water=mix(vec3(.165,.445,.407),vec3(.056,.232,.285),basin);
 water+=vec3(.04,.08,.072)*(wind.b+.42*current.z)*(1.-.48*wide);
 water*=(.66+.34*light)*(1.+.21*crest+.075*wind.a);
 if(pool){
   water=mix(vec3(.12,.28,.29),vec3(.18,.42,.405),d)*(.76+.24*light);
   water+=vec3(.74,.88,1.)*(.038+near*(.035*crest+.025*cap)+.115*smoothstep(.53,.92,ripple));
 }
 vec3 sky=mix(skyline(.0),mix(vec3(.30,.565,.79),vec3(.47,.605,.70),climate.y),smoothstep(.0,.55,reflected.z));
 sky+=vec3(.23,.17,.105)*pow(sunFacing,10.);
 water=mix(water,sky,.052+.85*fresnel);
 water+=light*(vec3(1.,.97,.88)*(.37*glint+.57*glint*glint)
                +vec3(.58,.82,1.)*((.09+.22*gust)*max(0.,crest)+.012*d));
 float shoal=chop.z+.6*small.z;
 float lap=near*small.w;
 depth=max(0.,depth+.16*shoal+.13*lap+.03*crest);
 float foam=smoothstep(.03,.09,depth)*(1.-smoothstep(.09,.21,depth))*smoothstep(-.05,.3,lap+.35*crest);
 water+=vec3(.30,.31,.27)*foam;
 float alpha=smoothstep(.0,.15,depth)*clamp(.14+.71*(1.-exp(-depth*.67))+.15*basin+.30*fresnel+.21*glint+foam*.25,.14,1.);
 if(pool){
   alpha=.68+.15*fresnel;
   // Streaks move downhill on steep river faces and break up the ends of waterfall strips.
   float drop=1.-smoothstep(.42,.91,abs(n.z));
   if(drop>.01){
     float spray=noise(vec2((p.x+p.y)*3.7,p.z*.83+waterTime*1.4));
     water=mix(water,vec3(.69,.84,.855),drop*(.18+.64*spray));
     alpha*=1.-drop*(.8-.69*spray);
   }
 }
 if(bog>.001){
   vec3 reflection=mix(vec3(.15,.215,.16),vec3(.47,.55,.51),.13+.62*fresnel+.16*wave);
   reflection*=.67+.33*light;
   reflection+=vec3(.10,.12,.14)*(.17+.54*ripple+.8*smoothstep(.78,1.1,ripple));
   reflection+=light*(.16*glint+.044*near*(crest+cap));
   reflection=mix(reflection,vec3(.19,.24,.12),.58*smoothstep(.61,.82,d+.5*shoal)*(1.-smoothstep(.1,.6,depth)));
   water=mix(water,reflection,bog);
   alpha=mix(alpha,(.61+.15*fresnel)*smoothstep(.0,.16,depth),bog);
 }
 if(localAir)water=weather(water,area,dist);
 if(hdr){
   // Only facets aligned with the sun get HDR headroom. A white crest alone reads as foam.
   float sparkle=.82*glint*glint*glint*glint;
   water+=vec3(1.,.985,.935)*sparkle*light*(1.-.84*bog);
   water=highlight(water,.2*fresnel);
 }
 frag=vec4(haze(water,dist),alpha*wet);
 return;
 }
 float shadow=visibility(mode==0?.29:mode==1?.52:1.05);
 if(mode==2&&dot(canopyNormal,canopyNormal)>.01){
 n=normalize(mix(n,canopyNormal,.67));
 }
 float sun=max(0.,dot(n,normalize(vec3(-.93,-.58,1.))));
 vec3 c=albedo;
 if(mode==0){
 vec4 habitat=texture(land,uv,-.45);
 float a=habitat.r;
 float spread=smoothstep(.036,.24,length(fwidth(p.xy)));
 vec4 broad=bands(p.xy*.028);
 vec4 tuft=bands(mat2(.15,.09,-.09,.15)*p.xy+broad.rg);
 vec4 blade=bands(p.xy*1.37+tuft.xy);
 float grain=.5+tuft.b*.65+blade.a*.35;
 float tint=.5+.68*broad.b+.32*tuft.a;
 float k=clamp(.44*a+.73*tint-.09,0.,1.);
 vec2 drift=broad.xy*2.6+tuft.xy*.44+blade.rg*.15;
 vec2 local=uv+vec2(1.,-1.)*drift/max(world.z,6400.);
 float path=texture(road,mix(uv,local,.32),-.52).r*51.;
 vec3 field=texture(colour,local,-.58).rgb;
 // Recover painted boundaries with a wider sample, limiting halos on bright banks and snow.
 float texels=length(fwidth(local)*vec2(textureSize(colour,0)));
 vec3 surround=textureLod(colour,local,log2(max(3.6,texels))).rgb;
 field+=clamp((field-surround)*.65,vec3(-.047),vec3(.047));
 float rise=p.z-level;
 float snow=smoothstep(.54,.76,min(field.r,min(field.g,field.b)))*smoothstep(-.055,.015,field.b-field.r);
 // The painted map glows along the water; hold that light down so the bank keeps its texture.
 float glow=dot(field,vec3(.27,.61,.12));
 float sand=smoothstep(.02,.12,field.r-field.g);
 field*=mix(1.,min(1.,(mix(.30,.40,sand)+.25*glow)/max(glow,.01)),(1.-snow)*(1.-smoothstep(1.5,6.,rise)));
 // Two rotated projections keep grass clumps and soil from lining up across adjacent fields.
 vec2 ground=p.xy+drift;
 Patches tile=patches(ground*.089);
 vec2 slant=mat2(.61,.79,-.79,.61)*p.xy;
 vec3 grass=groundSample(tile,ground*.101,0.);
 vec3 dirt=groundSample(tile,ground.yx*.127,2.);
 vec3 track=groundSample(tile,ground*.081,1.);
 float lush=smoothstep(-.036,.024,field.g-field.r)*smoothstep(.028,.096,field.g-field.b);
 float bare=smoothstep(.014,.13,field.r-field.g);
 vec3 turf=groundSample(tile,slant*.032+broad.zw*.18,0.);
 float meadow=clamp(habitat.g+lush*.58,0.,1.);
 float dry=habitat.b*smoothstep(.19,.65,rise)*(1.-snow);
 grass=mix(vec3(dot(grass,vec3(.35,.5,.15))),grass,lush);
 vec3 detail=mix(grass*2.55,dirt*2.03,bare);
 // Break up the fine repeat with larger, oblique clumps on fallow ground too.
 detail*=1.+(turf.r-.38)*(.55-.45*meadow);
 float flecks=(turf.g-.393)*1.22+.38*tuft.r+.46*blade.b;
 field*=mix(vec3(1.),vec3(.876,.982,.81),meadow);
 // Retain broken straw and tussocks between the near grass blades and the painted overview.
 float straw=smoothstep(-.23,.34,tuft.g*.55+broad.r*.43+blade.r*.24+flecks);
 vec3 stems=mix(vec3(.28,.315,.159),vec3(.61,.566,.324),straw);
 field=mix(field,stems,dry*(.16+.29*straw)*(.56+.44*spread)*(1.-.78*bare));
 field*=mix(vec3(1.),vec3(.84,.80,.70),habitat.a);
 c=field*(.62+.51*k)*clamp(1.+(detail-1.)*(.91+.24*spread),.36,1.85);
 c*=vec3(1.07,1.1,1.1)*(1.+(.295+.266*meadow)*flecks);
 c=mix(c,field*(.745+.055*grain+.10*tint),snow);
 // Snow scatters light into the shade along folded slopes.
 float scatter=snow*(.64+.25*smoothstep(.02,.26,1.-n.z));
 shadow=mix(shadow,1.,scatter);
 sun=mix(sun,.68,scatter*.45);
 float cutaway=smoothstep(.02,.65,st.z);
 vec3 dx=dFdx(p),dy=dFdy(p);
 vec3 cliff=vec3(0.);
 if(n.z<.99||cutaway>0.){
   vec4 fault=strata(p*.011);
   vec4 seam=strata(p*.054+fault.xyz);
   vec4 grit=strata(p*.32+seam.xyz);
   vec3 stone=p+fault.xyz*13.+seam.xyz*2.4;
   float ridge=seam.r+.46*fault.w+.25*grit.a;
   float faceWeight=smoothstep(.13,.51,1.-n.z+ridge*(.11+.16*snow)*smoothstep(.01,.17,1.-n.z));
   vec3 south=terrainSample(patches(stone.xz*.018),stone.xz*.018,4.,dx.xz*.018,dy.xz*.018);
   vec3 west=terrainSample(patches(stone.yz*.021),stone.yz*.021,4.,dx.yz*.021,dy.yz*.021);
   vec3 top=terrainSample(patches(stone.xy*.048),stone.xy*.048,4.,dx.xy*.048,dy.xy*.048);
   vec3 weight=n*n+.045;
   weight/=dot(weight,vec3(1.));
   cliff=(south*weight.y+west*weight.x+top*weight.z)*(1.01+.42*fault.y+.29*ridge+.20*grit.z);
   c=mix(c,cliff*vec3(1.1,1.04,.93),faceWeight);
   if(alpine&&cutaway==0.){
     // Vertical joints follow the cliff. Snow collects in fissures and on shelves.
     vec2 joint=p.xy+vec2(.12,-.17)*p.z+fault.xy*8.+seam.xy*2.6+grit.xy*.82;
     vec2 seams=vec2(.55,.080)/256.;
     vec2 layer=p.zz+joint.yx*.34+seam.zw*6.;
     vec4 alongX=textureGrad(variation,vec2(joint.x,layer.x)*seams,dx.xz*seams,dy.xz*seams);
     vec4 alongY=textureGrad(variation,vec2(joint.y,layer.y)*seams,dx.yz*seams,dy.yz*seams);
     vec4 fold=mix(alongX,alongY,smoothstep(.12,.88,weight.x/(weight.x+weight.y)))-.5;
     vec2 chipAt=windTurn*joint+fold.rg*.67;
     vec4 chip=textureGrad(variation,chipAt/230.,windTurn*dx.xy/230.,windTurn*dy.xy/230.)-.5;
     float fluting=fold.r+.46*chip.g+.38*grit.b;
     float broken=clamp(.5+fluting,0.,1.);
     float rock=dot(cliff,vec3(.28,.58,.14));
     vec3 slate=mix(cliff,vec3(rock),.65)*vec3(.91,.995,1.055);
     slate*=clamp(1.07+.81*fluting+.36*seam.z,.55,1.52);
     float shelf=n.z+.80*fluting+.18*ridge+.20*chip.r;
     float snowCover=snow*smoothstep(.50,.74,shelf);
     vec3 frost=vec3(.86,.91,.97)*(.94+.1*broken+.12*seam.z);
     float slope=smoothstep(.026,.235,1.-n.z);
     float mass=smoothstep(.04,.23,p.z/climate.x);
     float weightRock=max(snow*slope,slope*mass*faceWeight);
     c=mix(c,mix(slate,frost,snowCover),weightRock);
     sun=clamp(sun+weightRock*(.14*fold.b+.22*chip.a),0.,1.);
   }
 }
 float wear=path+.076*tuft.r+.118*blade.b+.10*(track.r-.5);
 vec3 trail=vec3(.753,.676,.55)*clamp((track-.5)*(1.75+.39*spread)+.97,.55,1.48);
 c=mix(c,trail,smoothstep(.137,.625,wear)*.91);
 vec2 shingle=ground*.135+vec2(grain,tint)*.09;
 vec2 bank=slant*.029+broad.xy*.26;
 vec2 sx=dFdx(shingle),sy=dFdy(shingle),bx=dFdx(bank),by=dFdy(bank);
 if(rise<2.5||bog>.001){
   vec3 bed=terrainSample(tile,shingle,8.,sx,sy);
   // The coarser copy keeps the bank detailed where the pebbles shrink below a pixel.
   vec3 coarse=terrainSample(tile,bank,1.,bx,by);
   float relief=2.*(bed.g-.34)+2.2*(coarse.g-.43);
   vec3 gravel=(bed*vec3(.98,.93,.76)+coarse*vec3(.55,.5,.4))*(.68+.40*grain+.28*(tuft.z+.5));
   if(bog>.001){
     vec3 mud=mix(vec3(.195,.16,.105),vec3(.32,.34,.16),smoothstep(.25,.73,grain*.38+tint*.62));
     mud*=.34+1.4*dirt+.23*grass;
     float moss=smoothstep(.41,.78,.33*noise(p.xy*.79)+.28*noise(p.xy*.23)+.39*grain);
     mud=mix(mud,grass*vec3(.95,1.05,.83),moss*.75);
     mud=mix(mud,track*vec3(1.16,1.06,.82),smoothstep(.08,.7,path)*.92);
     float fleck=noise(p.xy*2.1+grain*1.7);
     float damp=1.-smoothstep(-.24,.14,p.z-level+.21*(grain-.5)+.14*(fleck-.5)+.3*relief);
     mud=mix(mud,vec3(.155,.204,.19)*(.55+2.1*bed),.72*damp);
     mud=mix(mud,grass*vec3(.82,.96,.52),smoothstep(.49,.76,.45*moss+.55*fleck)*(1.-.62*damp));
     mud*=1.+.9*clamp(relief,-.45,.6);
     gravel=mix(gravel,mud,bog);
     c=mix(c,mud*(.83+.36*grain),bog*(1.-smoothstep(.05,.59,p.z-level))*.72);
     c=mix(c,track*vec3(1.12,1.06,.9),bog*smoothstep(.09,.7,path)*.72);
   }
   float bankEdge=rise+.4*(grain-.5)+.55*relief;
   c=mix(gravel,c,smoothstep(-.05,.62,bankEdge));
   c*=mix(1.,.68+.32*smoothstep(-.05,.34,bankEdge),1.-snow);
 }
 c*=1.+(.20-.17*snow)*(grain-.5);
 c=mix(c,cliff*.09,cutaway);
 }else if(mode==1){
 c=face.rgb*vec3(1.38,1.31,1.21);
 // Age roofs and masonry in world space without shifting windows, tiles or trim.
 vec2 tile=p.xy+vec2(.57,-.41)*p.z;
 vec4 wash=bands(tile*.067)+.46*bands(tile*.49);
 if(mod(material,16384.)<4095.5)c*=roofTint*(1.+wash.z*vec3(.26,.21,.13)+wash.x*vec3(-.1,.055,.08));
 else c*=1.+wash.g*vec3(.132,.121,.105);
 }else if(mode==4){
 c=foliage.rgb/foliage.a*albedo;
 sun=.65;
 c/=vec3(.60,.68,.78)+vec3(.56,.49,.35)*sun;
 }else{
 if(st.z<.5)c=texture(surfaces,vec3(st.xy,7.)).rgb*vec3(1.13,1.,.84);
 else {
 c=foliage.rgb*albedo*1.15;
 sun=.27+.73*max(0.,dot(normalize(canopyNormal+vec3(0.,0.,.7)),normalize(vec3(-.93,-.58,1.))));

 }
 }
 c*=vec3(.60,.68,.78)+vec3(.56,.49,.35)*sun*shadow;
 c*=.67+.33*shadow;
 c=clarity(c);
 if(localAir)c=weather(c,area,dist);
 c=haze(highlight(c,.18*sun*shadow),dist);
 frag=vec4(mode==0?c:uncover(c),opacity);
}`;

// Specialise the busiest draws so the compiler drops unrelated branches and discards.
export const forestSource = (source: string): string => source.replace("\n", "\n#define FOREST\n");

export const structureSource = (source: string, multisampled: boolean): string =>
  source.replace("\n", `\n#define STRUCTURE\n#define MULTISAMPLED ${multisampled}\n`);
