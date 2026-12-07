export function getPacing(count:number,index:number,title:string,note:string) {
  const words=`${title} ${note}`.toLowerCase()
  const reveal=/reveal|discover|truth|secret|realiz|shock|turning point|climax|answer/.test(words)
  const action=/fight|run|chase|crash|fall|attack|escape|rush|action/.test(words)
  const opening=/begin|introduc|establish|setting|arriv|before|opening/.test(words)
  const patterns:Record<number,number[]>={1:[1],2:[1.18,0.82],3:[1.12,0.78,1.10],4:[1.12,0.82,0.82,1.08]}
  const weights=patterns[Math.min(count,4)] || Array.from({length:count},(_,i)=>i===0||i===count-1?1.12:0.88)
  let weight=weights[index] ?? 1
  if(reveal && index===count-1) weight*=1.18
  if(action) weight*=index===0?0.92:1.08
  if(opening && index===0) weight*=1.16
  const total=weights.reduce((sum,value)=>sum+value,0)
  return {weight,share:weight/total}
}
