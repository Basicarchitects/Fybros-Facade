import fitz,sys,json,math
K=0.03528
d=fitz.open(sys.argv[1]); out=sys.argv[2]
PLANS=[('Stilt',1,1),('L01',2,0),('L02',2,1),('L03',3,0),('L04',3,1),('Terrace',4,0)]
SCHED={'FD1':1.2,'FD2':1.5,'D2':0.9,'SD1':1.365,'SD2':0.95,'SD3':0.72,'LD1':0.9}
res={}
for name,pi,half in PLANS:
  p=d[pi]; inh=lambda x:(x>800)==(half==1)
  W=p.get_text('words')
  xc=[ (w[0]+w[2])/2 for w in W if w[4]=='C' and w[1]<60 and inh(w[0])]; xc=min(xc)
  y1=[ (w[1]+w[3])/2 for w in W if w[4]=='1' and inh(w[0]) and (w[0]<140 or 800<w[0]<900)][0]
  ox,oy=xc-6.38,y1-9.85
  M=lambda x,y:(17.839+(x-ox)*K, -54.008+(y-oy)*K)
  segs=[]
  for g in p.get_drawings():
    if g['type']!='s' or abs((g.get('width') or 0)-0.85)>0.02: continue
    r=g['rect']
    if not inh(r.x0) or r.x1>1480: continue
    for it in g['items']:
      if it[0]=='l': segs.append((it[1],it[2]))
      elif it[0]=='qu':
        q=it[1]; pts=[q.ul,q.ur,q.lr,q.ll]; segs+= [(pts[i],pts[(i+1)%4]) for i in range(4)]
      elif it[0]=='re':
        q=it[1]; pts=[q.tl,q.tr,q.br,q.bl]; segs+= [(pts[i],pts[(i+1)%4]) for i in range(4)]
  H=[];V=[]
  for a,b in segs:
    if abs(a.y-b.y)<0.2 and abs(a.x-b.x)>0.5: H.append((a.y,min(a.x,b.x),max(a.x,b.x)))
    elif abs(a.x-b.x)<0.2 and abs(a.y-b.y)>0.5: V.append((a.x,min(a.y,b.y),max(a.y,b.y)))
  def pair(L):
    walls=[]
    L=sorted(L)
    for i,(c1,a1,b1) in enumerate(L):
      for c2,a2,b2 in L:
        dc=c2-c1
        if not (2.6<dc<9.5): continue
        lo,hi=max(a1,a2),min(b1,b2)
        if hi-lo<1.0: continue
        # no other line strictly between covering the overlap
        if any(c1+0.3<c<c2-0.3 and a<=lo+0.5 and b>=hi-0.5 for c,a,b in L): continue
        walls.append((c1,c2,lo,hi))
    # dedupe/merge: same c1,c2 overlapping
    walls.sort(); m=[]
    for w in walls:
      if m and abs(m[-1][0]-w[0])<0.3 and abs(m[-1][1]-w[1])<0.3 and w[2]<=m[-1][3]+0.3: m[-1]=(m[-1][0],m[-1][1],m[-1][2],max(m[-1][3],w[3]))
      else: m.append(w)
    return m
  wh=pair(H); wv=pair(V)
  rects=[(x0,x1,y0,y1) for (y0,y1,x0,x1) in wh]+[(x0,x1,y0,y1) for (x0,x1,y0,y1) in wv]
  tags=[(w[4],(w[0]+w[2])/2,(w[1]+w[3])/2) for w in W if w[4] in SCHED and inh(w[0])]
  # door: find gap between two collinear wall rects (same thickness band), width ~ sched
  doors=[]
  for t,tx,ty in tags:
    wd=SCHED[t]/K; best=None
    for o,ws in (('h',wh),('v',wv)):
      for i,a in enumerate(ws):
        for b in ws:
          if abs(a[0]-b[0])>1.0 or abs(a[1]-b[1])>1.0: continue
          g0,g1=a[3],b[2]
          if g1<=g0: continue
          gl=g1-g0
          if abs(gl-wd)>max(0.25*wd,3): continue
          cc=(a[0]+a[1])/2; mid=(g0+g1)/2
          px,py=(mid,cc) if o=='h' else (cc,mid)
          dist=math.hypot(px-tx,py-ty)
          if dist<60 and (best is None or dist<best[0]): best=(dist,o,g0,g1,min(a[0],b[0]),max(a[1],b[1]))
    if best: doors.append((t,)+best[1:])
    else: doors.append((t,'?',tx,ty,0,0))
  # overlay
  allx=[r[0] for r in rects]+[r[1] for r in rects]; ally=[r[2] for r in rects]+[r[3] for r in rects]
  clip=fitz.Rect(min(allx)-15,min(ally)-15,max(allx)+15,max(ally)+15)
  sh=p.new_shape()
  for x0,x1,y0,y1 in rects: sh.draw_rect(fitz.Rect(x0,y0,x1,y1))
  sh.finish(color=None,fill=(0,0.5,1),fill_opacity=0.45)
  for t,o,g0,g1,c0,c1 in doors:
    if o=='?': sh.draw_circle(fitz.Point(g0,g1),6); continue
    sh.draw_rect(fitz.Rect(g0,c0,g1,c1) if o=='h' else fitz.Rect(c0,g0,c1,g1))
  sh.finish(color=None,fill=(1,0.6,0),fill_opacity=0.8)
  sh.commit()
  p.get_pixmap(dpi=150,clip=clip).save(f'{out}/ov_{name}.png')
  # model coords
  R=[]
  for x0,x1,y0,y1 in rects:
    a=M(x0,y0); b=M(x1,y1); R.append([round(a[0],3),round(b[0],3),round(a[1],3),round(b[1],3)])
  D=[]
  for t,o,g0,g1,c0,c1 in doors:
    if o=='?': print(name,'UNMATCHED',t,M(g0,g1)); continue
    if o=='h': a=M(g0,c0); b=M(g1,c1)
    else: a=M(c0,g0); b=M(c1,g1)
    D.append({'tag':t,'x0':round(a[0],3),'x1':round(b[0],3),'z0':round(a[1],3),'z1':round(b[1],3)})
  res[name]={'walls':R,'doors':D}
  print(name,len(R),'walls',len(D),'doors',sorted(x['tag'] for x in D))
json.dump(res,open(f'{out}/interiors.json','w'))
