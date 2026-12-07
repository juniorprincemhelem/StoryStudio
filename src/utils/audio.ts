export function detectAudioPauses(buffer: AudioBuffer, samples: Float32Array) {
  const windowSize=Math.max(1,Math.floor(buffer.sampleRate*0.12))
  const energy:{start:number;end:number;quiet:boolean}[]=[]
  for(let offset=0;offset<samples.length;offset+=windowSize){
    const end=Math.min(samples.length,offset+windowSize)
    let sum=0
    for(let j=offset;j<end;j+=3) sum+=samples[j]*samples[j]
    const rms=Math.sqrt(sum/Math.max(1,Math.ceil((end-offset)/3)))
    energy.push({start:offset/buffer.sampleRate,end:end/buffer.sampleRate,quiet:rms<0.009})
  }
  const detected:{start:number;end:number;duration:number}[]=[]
  let pauseStart:number|null=null
  energy.forEach((frame,index)=>{
    if(frame.quiet && pauseStart===null) pauseStart=frame.start
    if((!frame.quiet || index===energy.length-1) && pauseStart!==null){
      const pauseEnd=frame.quiet && index===energy.length-1 ? frame.end : frame.start
      if(pauseEnd-pauseStart>=0.36 && pauseStart>0.15 && pauseEnd<buffer.duration-0.15) detected.push({start:Number(pauseStart.toFixed(2)),end:Number(pauseEnd.toFixed(2)),duration:Number((pauseEnd-pauseStart).toFixed(2))})
      pauseStart=null
    }
  })
  return detected
}
