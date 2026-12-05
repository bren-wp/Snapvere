// Snapvere by Brendigo
// Distinct photographic blur; never a secure redaction primitive.
const MAX_PIXELS = 1024 * 1024;

/** Two separable sliding-window passes, in premultiplied alpha space.
 * Work is linear in sampled pixels, regardless of filter radius.
 */
export function blurPixels(data: Uint8ClampedArray, width: number, height: number,
  radiusX: number, radiusY: number): void {
  if (![width,height,radiusX,radiusY].every(Number.isSafeInteger) ||
      width < 1 || height < 1 || width*height > MAX_PIXELS ||
      data.length !== width*height*4 || radiusX < 1 || radiusY < 1 ||
      radiusX > 112 || radiusY > 112) throw new Error("Invalid blur geometry");
  const horizontal = new Float32Array(data.length);
  for (let y=0;y<height;y++) {
    for(let channel=0;channel<4;channel++) {
      const sample=(x:number)=>{
        const i=(y*width+x)*4;
        return channel===3 ? data[i+3] : data[i+channel]*data[i+3]/255;
      };
      let sum=0;
      for(let x=0;x<=Math.min(width-1,radiusX);x++) sum+=sample(x);
      for(let x=0;x<width;x++) {
        horizontal[(y*width+x)*4+channel]=sum/(Math.min(width-1,x+radiusX)-Math.max(0,x-radiusX)+1);
        if(x-radiusX>=0) sum-=sample(x-radiusX);
        if(x+radiusX+1<width) sum+=sample(x+radiusX+1);
      }
    }
  }
  for(let x=0;x<width;x++) {
    const sums=[0,0,0,0];
    const add=(y:number,sign:number)=>{
      const i=(y*width+x)*4;
      for(let c=0;c<4;c++) sums[c]+=sign*horizontal[i+c];
    };
    for(let y=0;y<=Math.min(height-1,radiusY);y++) add(y,1);
    for(let y=0;y<height;y++) {
      const i=(y*width+x)*4;
      const count=Math.min(height-1,y+radiusY)-Math.max(0,y-radiusY)+1;
      const alpha=Math.max(0,sums[3]);
      data[i+3]=alpha/count;
      for(let c=0;c<3;c++) data[i+c]=data[i+3] && alpha>0 ? sums[c]*255/alpha : 0;
      if(y-radiusY>=0) add(y-radiusY,-1);
      if(y+radiusY+1<height) add(y+radiusY+1,1);
    }
  }
}

/** Sample the already composited region. Large areas downsample into a
 * bounded temporary raster; no unsupported Canvas filter API is required.
 */
export function paintSoftBlur(ctx: CanvasRenderingContext2D,
  area: {x:number;y:number;width:number;height:number}, size: number): void {
  const {x,y,width,height}=area;
  if (![x,y,width,height].every(Number.isSafeInteger) || width<1 || height<1 ||
      x<0 || y<0 || x+width>ctx.canvas.width || y+height>ctx.canvas.height ||
      !Number.isFinite(size) || size<1 || size>112) throw new Error("Invalid blur area");
  const scale=Math.min(1,2048/width,2048/height,Math.sqrt(MAX_PIXELS/(width*height)));
  const w=Math.max(1,Math.floor(width*scale)), h=Math.max(1,Math.floor(height*scale));
  const buffer=document.createElement("canvas");
  buffer.width=w; buffer.height=h;
  try {
    const painter=buffer.getContext("2d",{willReadFrequently:true});
    if(!painter) throw new Error("Blur canvas unavailable");
    painter.imageSmoothingEnabled=true;
    painter.drawImage(ctx.canvas,x,y,width,height,0,0,w,h);
    const pixels=painter.getImageData(0,0,w,h);
    blurPixels(pixels.data,w,h,Math.max(1,Math.round(size*w/width)),Math.max(1,Math.round(size*h/height)));
    painter.putImageData(pixels,0,0);
    // Replace, rather than overlay, to preserve filtered alpha.
    ctx.globalAlpha=1;
    ctx.globalCompositeOperation="source-over";
    ctx.imageSmoothingEnabled=true;
    ctx.clearRect(x,y,width,height);
    ctx.drawImage(buffer,0,0,w,h,x,y,width,height);
  } finally { buffer.width=0; buffer.height=0; }
}
